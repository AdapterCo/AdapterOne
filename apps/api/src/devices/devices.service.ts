import { Inject, Injectable } from '@nestjs/common';
import type {
  AvailabilityWindow, StoreState, DeviceEnrollRequest, DeviceHeartbeatRequest, DeviceMaintenanceRequest, EnrollmentCodeCreateRequest, OperatorCreateRequest,
} from '@adapter/contracts';
import type { PaymentProvider } from '@adapter/payment-adapters';
import { PinPadPending, PrinterPending, ScannerPending } from '@adapter/peripheral-adapters';
import { AuditService } from '../audit/audit.service.js';
import type { DevicePrincipal, TenantAdmin } from '../auth/principal.js';
import { CatalogSigner } from '../catalog/catalog-signer.js';
import type { Config } from '../config.js';
import { enrollmentCode, hmac, randomToken, sha256 } from '../common/crypto.js';
import { AppError, notFound } from '../common/errors.js';
import { acceptsOrders, isOpen, nextOpening } from '../common/opening-hours.js';
import { RateLimiter } from '../common/rate-limit.js';
import { CONFIG, PAYMENT_PROVIDER } from '../common/tokens.js';
import { Db, isUniqueViolation, type Client } from '../db/db.js';

const ENROLL_CODE_MINUTES = 30;
const DEVICE_TOKEN_MINUTES = 15;
const OPERATOR_SESSION_HOURS = 12;
const OPERATOR_MAX_FAILURES = 5;
const OPERATOR_LOCK_MINUTES = 10;

const deviceView = (d: Record<string, any>) => ({
  id: d.id, branchId: d.branch_id, name: d.name, mode: d.mode, platform: d.platform, status: d.status,
  appVersion: d.app_version, lastSeenAt: d.last_seen_at ? (d.last_seen_at as Date).toISOString() : null,
  createdAt: (d.created_at as Date).toISOString(), health: d.health ?? null,
  maintenanceSince: d.maintenance_since ? (d.maintenance_since as Date).toISOString() : null,
  maintenanceReason: (d.maintenance_reason ?? null) as string | null, openOrder: d.open_order as boolean,
});
const OPEN_ORDER_COLUMN = `EXISTS (SELECT 1 FROM orders WHERE orders.tenant_id = devices.tenant_id AND orders.device_id = devices.id
  AND (orders.status IN ('AWAITING_PAYMENT','PAYMENT_PENDING','PAYMENT_UNKNOWN') OR (orders.status = 'PAID' AND orders.acknowledged_at IS NULL))) AS open_order`;

@Injectable()
export class DevicesService {
  constructor(
    private readonly db: Db,
    private readonly audit: AuditService,
    private readonly limiter: RateLimiter,
    private readonly signer: CatalogSigner,
    @Inject(CONFIG) private readonly cfg: Config,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
  ) {}

  // ---------- admin ----------
  async createEnrollmentCode(p: TenantAdmin, b: EnrollmentCodeCreateRequest, cid: string) {
    return this.db.tx({ tenantId: p.tenantId, userId: p.userId }, async c => {
      const branch = (await c.query(`SELECT id FROM branches WHERE id = $1 AND status = 'ACTIVE'`, [b.branchId])).rows[0];
      if (!branch) throw notFound();
      const code = enrollmentCode();
      const row = (await c.query(
        `INSERT INTO device_enrollment_codes(tenant_id, branch_id, name, mode, code_hash, expires_at, created_by)
         VALUES ($1,$2,$3,$4,$5, now() + make_interval(mins => $6), $7) RETURNING id, expires_at`,
        [p.tenantId, b.branchId, b.name, b.mode, sha256(code), ENROLL_CODE_MINUTES, p.userId])).rows[0];
      await this.audit.record(c, p.tenantId, { type: 'USER', id: p.userId }, 'DEVICE_ENROLLMENT_CODE_CREATED', 'device_enrollment_code', row.id, cid, { mode: b.mode, branchId: b.branchId });
      return { id: row.id, code, expiresAt: (row.expires_at as Date).toISOString() };
    });
  }

  async list(p: TenantAdmin, branchId?: string) {
    return this.db.tx({ tenantId: p.tenantId }, async c =>
      (await c.query(`SELECT *, ${OPEN_ORDER_COLUMN} FROM devices WHERE ($1::uuid IS NULL OR branch_id = $1) ORDER BY created_at DESC LIMIT 500`, [branchId ?? null])).rows.map(deviceView));
  }

  async revoke(p: TenantAdmin, deviceId: string, cid: string) {
    return this.db.tx({ tenantId: p.tenantId, userId: p.userId }, async c => {
      const d = (await c.query(`UPDATE devices SET status = 'REVOKED', revoked_at = COALESCE(revoked_at, now()) WHERE id = $1 RETURNING *, ${OPEN_ORDER_COLUMN}`, [deviceId])).rows[0];
      if (!d) throw notFound();
      await c.query('UPDATE device_credentials SET revoked_at = COALESCE(revoked_at, now()) WHERE device_id = $1', [deviceId]);
      await c.query('UPDATE device_tokens SET revoked_at = COALESCE(revoked_at, now()) WHERE device_id = $1', [deviceId]);
      await c.query('UPDATE operator_sessions SET revoked_at = COALESCE(revoked_at, now()) WHERE device_id = $1', [deviceId]);
      await this.audit.record(c, p.tenantId, { type: 'USER', id: p.userId }, 'DEVICE_REVOKED', 'device', deviceId, cid);
      return deviceView(d);
    });
  }

  /**
   * DEV-008: blocks new sales on a device, or allows them again. Repeating a request changes nothing: the first reason and
   * time stay, and only a real change is audited. An order that already exists is never interrupted.
   */
  async setMaintenance(p: TenantAdmin, deviceId: string, on: boolean, b: DeviceMaintenanceRequest, cid: string) {
    return this.db.tx({ tenantId: p.tenantId, userId: p.userId }, async c => {
      const d = (await c.query('SELECT status, maintenance_since FROM devices WHERE id = $1 FOR UPDATE', [deviceId])).rows[0];
      if (!d) throw notFound();
      if (d.status !== 'ACTIVE') throw new AppError('CONFLICT', 409, 'Device is revoked');
      if ((d.maintenance_since !== null) !== on) {
        await c.query('UPDATE devices SET maintenance_since = CASE WHEN $2 THEN now() END, maintenance_reason = $3 WHERE id = $1',
          [deviceId, on, on ? b.reason ?? null : null]);
        await this.audit.record(c, p.tenantId, { type: 'USER', id: p.userId }, on ? 'DEVICE_MAINTENANCE_STARTED' : 'DEVICE_MAINTENANCE_ENDED',
          'device', deviceId, cid, on && b.reason ? { reason: b.reason } : {});
      }
      return deviceView((await c.query(`SELECT *, ${OPEN_ORDER_COLUMN} FROM devices WHERE id = $1`, [deviceId])).rows[0]);
    });
  }

  /** MORG-002: opening hours of the device's branch and its local weekday and minute now. */
  private async storeHours(c: Client, branchId: string) {
    const t = (await c.query(
      `SELECT extract(dow FROM t)::int AS weekday, (extract(hour FROM t) * 60 + extract(minute FROM t))::int AS minute
       FROM (SELECT now() AT TIME ZONE timezone AS t FROM branches WHERE id = $1) x`, [branchId])).rows[0] as { weekday: number; minute: number };
    const hours = (await c.query(
      'SELECT weekday, start_minute AS "startMinute", end_minute AS "endMinute" FROM branch_hours WHERE branch_id = $1', [branchId])).rows as AvailabilityWindow[];
    return { hours, ...t };
  }

  private async storeState(c: Client, branchId: string): Promise<StoreState> {
    const { hours, weekday, minute } = await this.storeHours(c, branchId);
    const open = isOpen(hours, weekday, minute);
    return { open, nextOpening: open ? null : nextOpening(hours, weekday, minute) };
  }

  /**
   * Called where a sale begins, never where an existing order is paid, cancelled or finished.
   * DEV-008: maintenance stops any device. MORG-002: opening hours stop only kiosks; at the POS an operator decides.
   */
  async requireInService(c: Client, p: DevicePrincipal) {
    if ((await c.query('SELECT 1 FROM devices WHERE id = $1 AND maintenance_since IS NOT NULL', [p.deviceId])).rowCount) {
      throw new AppError('DEVICE_MAINTENANCE', 409, 'This device is under maintenance');
    }
    if (p.mode === 'KIOSK') {
      const { hours, weekday, minute } = await this.storeHours(c, p.branchId);
      if (!acceptsOrders(hours, weekday, minute)) throw new AppError('STORE_CLOSED', 409, 'The store is closed');
    }
  }

  async createOperator(p: TenantAdmin, b: OperatorCreateRequest, cid: string) {
    return this.db.tx({ tenantId: p.tenantId, userId: p.userId }, async c => {
      if (b.branchId && !(await c.query('SELECT 1 FROM branches WHERE id = $1', [b.branchId])).rowCount) throw notFound();
      try {
        const row = (await c.query(
          `INSERT INTO operators(tenant_id, branch_id, name, code_lookup) VALUES ($1,$2,$3,$4) RETURNING id`,
          [p.tenantId, b.branchId, b.name, this.operatorLookup(p.tenantId, b.accessCode)])).rows[0];
        await this.audit.record(c, p.tenantId, { type: 'USER', id: p.userId }, 'OPERATOR_CREATED', 'operator', row.id, cid, { name: b.name });
        return { id: row.id as string, name: b.name, branchId: b.branchId };
      } catch (e) {
        if (isUniqueViolation(e)) throw new AppError('CONFLICT', 409, 'Access code already in use');
        throw e;
      }
    });
  }

  /** STAFF-003: operators with branch, status, live sessions and any open shift. Never returns access codes. */
  async listOperators(p: TenantAdmin, branchId?: string) {
    return this.db.tx({ tenantId: p.tenantId }, async c => (await c.query(
      `SELECT o.id, o.name, o.branch_id, b.name AS branch_name, o.status, o.created_at,
              (SELECT count(*)::int FROM operator_sessions s
                WHERE s.tenant_id = o.tenant_id AND s.operator_id = o.id AND s.revoked_at IS NULL AND s.expires_at > now()) AS active_sessions,
              (SELECT sh.id FROM operator_shifts sh
                WHERE sh.tenant_id = o.tenant_id AND sh.operator_id = o.id AND sh.status = 'OPEN' LIMIT 1) AS open_shift_id
       FROM operators o LEFT JOIN branches b ON b.tenant_id = o.tenant_id AND b.id = o.branch_id
       WHERE o.tenant_id = $1 AND ($2::uuid IS NULL OR o.branch_id = $2 OR o.branch_id IS NULL) ORDER BY o.name`, [p.tenantId, branchId ?? null])).rows.map(r => ({
      id: r.id as string, name: r.name as string, branchId: (r.branch_id as string | null) ?? null, branchName: (r.branch_name as string | null) ?? null,
      status: r.status as string, createdAt: (r.created_at as Date).toISOString(),
      activeSessions: r.active_sessions as number, openShiftId: (r.open_shift_id as string | null) ?? null,
    })));
  }

  /**
   * STAFF-003: block/unblock an operator. Blocking revokes every live session at once; resolveOperator
   * also rejects non-ACTIVE operators, so an in-flight token stops working on its next request.
   * An open shift is left OPEN (it may hold financial pending items) for a manager to close.
   */
  async setOperatorStatus(p: TenantAdmin, operatorId: string, status: 'ACTIVE' | 'DISABLED', cid: string) {
    return this.db.tx({ tenantId: p.tenantId, userId: p.userId }, async c => {
      const row = (await c.query(`UPDATE operators SET status = $2 WHERE tenant_id = $3 AND id = $1 RETURNING id, name, status`, [operatorId, status, p.tenantId])).rows[0];
      if (!row) throw notFound();
      let revoked = 0;
      if (status === 'DISABLED') {
        revoked = (await c.query(
          `UPDATE operator_sessions SET revoked_at = now() WHERE tenant_id = $1 AND operator_id = $2 AND revoked_at IS NULL`,
          [p.tenantId, operatorId])).rowCount ?? 0;
      }
      await this.audit.record(c, p.tenantId, { type: 'USER', id: p.userId }, status === 'DISABLED' ? 'OPERATOR_DISABLED' : 'OPERATOR_ENABLED', 'operator', operatorId, cid, { revokedSessions: revoked });
      return { id: row.id as string, name: row.name as string, status: row.status as string, revokedSessions: revoked };
    });
  }

  // ---------- device lifecycle ----------
  async enroll(b: DeviceEnrollRequest, ip: string, cid: string) {
    this.limiter.hit(`enroll:ip:${ip}`, 10, 60_000);
    const secret = randomToken(32);
    const token = randomToken(32);
    const out = await this.db.tx({}, async c => {
      const code = (await c.query('SELECT * FROM consume_enrollment_code($1)', [sha256(b.code)])).rows[0];
      if (!code) return null;
      await c.query("SELECT set_config('app.tenant_id', $1, true)", [code.tenant_id]);
      const d = (await c.query(
        `INSERT INTO devices(tenant_id, branch_id, name, mode, platform, app_version) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [code.tenant_id, code.branch_id, code.name, code.mode, b.platform, b.appVersion])).rows[0];
      await c.query('UPDATE device_enrollment_codes SET device_id = $1 WHERE id = $2', [d.id, code.code_id]);
      await c.query('INSERT INTO device_credentials(tenant_id, device_id, secret_hash) VALUES ($1,$2,$3)', [code.tenant_id, d.id, sha256(secret)]);
      const exp = await this.issueToken(c, code.tenant_id, d.id, token);
      await this.audit.record(c, code.tenant_id, { type: 'DEVICE', id: d.id }, 'DEVICE_ENROLLED', 'device', d.id, cid, { mode: code.mode });
      return { deviceId: d.id as string, deviceSecret: secret, token: { accessToken: token, expiresAt: exp } };
    });
    if (!out) throw new AppError('UNAUTHENTICATED', 401, 'Invalid or expired enrollment code');
    return out;
  }

  async token(deviceId: string, deviceSecret: string, ip: string) {
    this.limiter.hit(`devtoken:ip:${ip}`, 60, 60_000);
    const token = randomToken(32);
    const out = await this.db.tx({}, async c => {
      const row = (await c.query('SELECT tenant_id FROM auth_device_credential($1, $2)', [deviceId, sha256(deviceSecret)])).rows[0];
      if (!row) return null;
      await c.query("SELECT set_config('app.tenant_id', $1, true)", [row.tenant_id]);
      return { accessToken: token, expiresAt: await this.issueToken(c, row.tenant_id, deviceId, token) };
    });
    if (!out) throw new AppError('UNAUTHENTICATED', 401);
    return out;
  }

  private async issueToken(c: Client, tenantId: string, deviceId: string, token: string) {
    const r = await c.query(
      `INSERT INTO device_tokens(token_hash, tenant_id, device_id, expires_at) VALUES ($1,$2,$3, now() + make_interval(mins => $4)) RETURNING expires_at`,
      [sha256(token), tenantId, deviceId, DEVICE_TOKEN_MINUTES]);
    return (r.rows[0].expires_at as Date).toISOString();
  }

  async config(p: DevicePrincipal) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const r = (await c.query(
        `SELECT d.mode, d.maintenance_since IS NOT NULL AS maintenance, t.name AS tenant_name, b.name AS branch_name FROM devices d
         JOIN tenants t ON t.id = d.tenant_id JOIN branches b ON b.tenant_id = d.tenant_id AND b.id = d.branch_id
         WHERE d.id = $1`, [p.deviceId])).rows[0];
      const caps = this.provider.capabilities();
      const peripherals = await Promise.all([new PinPadPending(), new PrinterPending(), new ScannerPending()].map(async adapter => {
        const health = await adapter.checkHealth();
        return { kind: adapter.capabilities().kind, status: health.status, detail: health.detail };
      }));
      return {
        deviceId: p.deviceId, tenantName: r.tenant_name, branchName: r.branch_name, mode: r.mode,
        paymentMethods: [...caps.methods], simulation: caps.simulated, catalogPublicKey: this.signer.publicKeyBase64,
        catalogKeyId: this.signer.keyId, maintenance: r.maintenance as boolean, store: await this.storeState(c, p.branchId), serverTime: new Date().toISOString(), peripherals,
      };
    });
  }

  async heartbeat(p: DevicePrincipal, b: DeviceHeartbeatRequest) {
    const { maintenance, store } = await this.db.tx({ tenantId: p.tenantId }, async c => ({ maintenance: (await c.query(
      'UPDATE devices SET last_seen_at = now(), app_version = $2, health = $3 WHERE id = $1 RETURNING maintenance_since IS NOT NULL AS maintenance',
      [p.deviceId, b.appVersion, { pinpad: b.pinpad, printer: b.printer, scanner: b.scanner, connectivity: b.connectivity, pendingLocalEvents: b.pendingLocalEvents }])).rows[0].maintenance as boolean, store: await this.storeState(c, p.branchId) }));
    return { ok: true, serverTime: new Date().toISOString(), maintenance, store };
  }

  // ---------- operators (PDV) ----------
  private operatorLookup(tenantId: string, code: string) {
    return hmac(this.cfg.dataKey, `operator:${tenantId}:${code}`);
  }

  async operatorSignIn(p: DevicePrincipal, accessCode: string, cid: string) {
    if (p.mode !== 'PDV') throw new AppError('FORBIDDEN', 403, 'Operator sign-in is only available on PDV devices');
    this.limiter.hit(`operator:device:${p.deviceId}`, 20, 60_000);
    const result = await this.db.tx({ tenantId: p.tenantId }, async c => {
      const d = (await c.query('SELECT COALESCE(operator_locked_until > now(), false) AS locked FROM devices WHERE id = $1 FOR UPDATE', [p.deviceId])).rows[0];
      if (d.locked) return { error: 'TOO_MANY_ATTEMPTS' as const };
      const op = (await c.query(
        `SELECT id, name FROM operators WHERE code_lookup = $1 AND status = 'ACTIVE' AND (branch_id IS NULL OR branch_id = $2)`,
        [this.operatorLookup(p.tenantId, accessCode), p.branchId])).rows[0];
      if (!op) {
        await c.query(
          `UPDATE devices SET operator_failed_attempts = operator_failed_attempts + 1,
             operator_locked_until = CASE WHEN operator_failed_attempts + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE operator_locked_until END
           WHERE id = $1`, [p.deviceId, OPERATOR_MAX_FAILURES, OPERATOR_LOCK_MINUTES]);
        await this.audit.record(c, p.tenantId, { type: 'DEVICE', id: p.deviceId }, 'OPERATOR_SIGNIN_FAILED', 'device', p.deviceId, cid);
        return { error: 'UNAUTHENTICATED' as const };
      }
      const activeShift = (await c.query(
        `SELECT 1 FROM operator_shifts
         WHERE tenant_id = $1 AND device_id = $2 AND operator_id <> $3 AND status = 'OPEN'
         LIMIT 1`, [p.tenantId, p.deviceId, op.id])).rowCount;
      if (activeShift) throw new AppError('CONFLICT', 409, 'Close the current operator shift before changing operator');
      await c.query('UPDATE devices SET operator_failed_attempts = 0, operator_locked_until = NULL WHERE id = $1', [p.deviceId]);
      await c.query('UPDATE operator_sessions SET revoked_at = now() WHERE device_id = $1 AND revoked_at IS NULL', [p.deviceId]);
      const token = randomToken(32);
      const exp = (await c.query(
        `INSERT INTO operator_sessions(token_hash, tenant_id, device_id, operator_id, expires_at)
         VALUES ($1,$2,$3,$4, now() + make_interval(hours => $5)) RETURNING expires_at`,
        [sha256(token), p.tenantId, p.deviceId, op.id, OPERATOR_SESSION_HOURS])).rows[0].expires_at as Date;
      await this.audit.record(c, p.tenantId, { type: 'OPERATOR', id: op.id }, 'OPERATOR_SIGNED_IN', 'device', p.deviceId, cid);
      return { session: { operatorToken: token, operatorName: op.name as string, expiresAt: exp.toISOString() } };
    });
    if ('error' in result) throw new AppError(result.error!, result.error === 'TOO_MANY_ATTEMPTS' ? 429 : 401);
    return result.session;
  }

  async operatorSignOut(p: DevicePrincipal) {
    await this.db.tx({ tenantId: p.tenantId }, async c => {
      const activeShift = (await c.query(
        `SELECT 1 FROM operator_shifts WHERE tenant_id = $1 AND device_id = $2 AND status = 'OPEN' LIMIT 1`,
        [p.tenantId, p.deviceId],
      )).rowCount;
      if (activeShift) throw new AppError('CONFLICT', 409, 'Close the shift before ending the operator session');
      return c.query('UPDATE operator_sessions SET revoked_at = now() WHERE device_id = $1 AND revoked_at IS NULL', [p.deviceId]);
    });
    return { ok: true };
  }

  /** Resolves the operator for PDV requests. Kiosk devices never have an operator. */
  async resolveOperator(c: Client, p: DevicePrincipal, token: unknown): Promise<string | null> {
    if (p.mode === 'KIOSK') return null;
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,200}$/.test(token)) throw new AppError('OPERATOR_REQUIRED', 401);
    const r = (await c.query(
      `SELECT s.operator_id FROM operator_sessions s JOIN operators o ON o.tenant_id = s.tenant_id AND o.id = s.operator_id
       WHERE s.token_hash = $1 AND s.device_id = $2 AND s.revoked_at IS NULL AND s.expires_at > now() AND o.status = 'ACTIVE'`,
      [sha256(token), p.deviceId])).rows[0];
    if (!r) throw new AppError('OPERATOR_REQUIRED', 401);
    return r.operator_id;
  }
}
