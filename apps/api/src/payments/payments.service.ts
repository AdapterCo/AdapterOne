import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PaymentIntentRequest } from '@adapter/contracts';
import {
  canTransition, isBlocking, orderStatusFor, sanitizeResult,
  type AttemptStatus, type PaymentProvider, type ProviderResult,
} from '@adapter/payment-adapters';
import { AuditService, type Actor } from '../audit/audit.service.js';
import type { DevicePrincipal, TenantAdmin } from '../auth/principal.js';
import { sha256 } from '../common/crypto.js';
import { AppError, notFound } from '../common/errors.js';
import { PAYMENT_PROVIDER } from '../common/tokens.js';
import { Db, isUniqueViolation, type Client } from '../db/db.js';
import { DevicesService } from '../devices/devices.service.js';
import { OrdersService, paymentView } from '../orders/orders.service.js';

const PROVIDER_TIMEOUT_MS = 90_000;
const STALE_PENDING_SECONDS = 120;

/**
 * Payment orchestrator.
 * 1. Persist the attempt (PENDING) and lock the order in its own commit BEFORE calling the provider.
 * 2. Call the provider outside any DB transaction.
 * 3. Apply the sanitized result in a second commit; confirmation, stock consumption and the
 *    ORDER_PAID outbox event share that commit.
 * Any exception or timeout becomes UNKNOWN; UNKNOWN blocks new charges until the provider
 * (query/reconciliation) gives a conclusive answer. Nothing here can mark a payment paid by hand.
 */
@Injectable()
export class PaymentsService {
  private readonly log = new Logger('Payments');
  constructor(
    private readonly db: Db,
    private readonly audit: AuditService,
    private readonly orders: OrdersService,
    private readonly devices: DevicesService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
  ) {}

  async startIntent(p: DevicePrincipal, orderId: string, body: PaymentIntentRequest, key: string, operatorToken: unknown, cid: string, retry = true): Promise<ReturnType<typeof paymentView>> {
    const caps = this.provider.capabilities();
    if (body.simulation && !caps.simulated) throw new AppError('VALIDATION_FAILED', 400, 'Simulation is disabled on this server');
    if (caps.kind !== 'SERVER' || !caps.methods.includes(body.method)) throw new AppError('PAYMENT_METHOD_UNAVAILABLE', 409);
    const fingerprint = sha256(JSON.stringify({ method: body.method, scenario: body.simulation?.scenario ?? null }));

    let staged: { existing: Record<string, any> } | { paymentId: string; amountMinor: number; actor: Actor };
    try {
      staged = await this.db.tx({ tenantId: p.tenantId }, async c => {
        const operatorId = await this.devices.resolveOperator(c, p, operatorToken);
        if (p.mode === 'PDV') {
          const openShift = (await c.query(
            `SELECT 1 FROM operator_shifts
             WHERE tenant_id = $1 AND device_id = $2 AND operator_id = $3 AND status = 'OPEN' FOR SHARE`,
            [p.tenantId, p.deviceId, operatorId],
          )).rowCount;
          if (!openShift) throw new AppError('SHIFT_REQUIRED', 409, 'Open a shift before starting payment');
        }
        const actor: Actor = operatorId ? { type: 'OPERATOR', id: operatorId } : { type: 'DEVICE', id: p.deviceId };
        const o = (await c.query('SELECT * FROM orders WHERE id = $1 AND device_id = $2 FOR UPDATE', [orderId, p.deviceId])).rows[0];
        if (!o) throw notFound();
        const existing = (await c.query('SELECT * FROM payments WHERE order_id = $1 AND idempotency_key = $2', [orderId, key])).rows[0];
        if (existing) {
          if (!(existing.request_fingerprint as Buffer).equals(fingerprint)) throw new AppError('IDEMPOTENCY_CONFLICT', 409);
          return { existing };
        }
        if (o.status !== 'AWAITING_PAYMENT') throw new AppError('PAYMENT_BLOCKED', 409);
        const pay = (await c.query(
          `INSERT INTO payments(tenant_id, order_id, device_id, provider, method, amount_minor, status, idempotency_key, request_fingerprint, simulated)
           VALUES ($1,$2,$3,$4,$5,$6,'PENDING',$7,$8,$9) RETURNING id`,
          [p.tenantId, orderId, p.deviceId, caps.providerId, body.method, o.total_minor, key, fingerprint, caps.simulated])).rows[0];
        await c.query(`INSERT INTO payment_events(tenant_id, payment_id, from_status, to_status, source) VALUES ($1,$2,NULL,'PENDING','ORCHESTRATOR')`, [p.tenantId, pay.id]);
        await c.query(`UPDATE orders SET status = 'PAYMENT_PENDING', updated_at = now(), version = version + 1 WHERE id = $1`, [orderId]);
        await this.audit.record(c, p.tenantId, actor, 'PAYMENT_STARTED', 'payment', pay.id, cid, { method: body.method, amountMinor: o.total_minor });
        return { paymentId: pay.id as string, amountMinor: o.total_minor as number, actor };
      });
    } catch (e) {
      // Double-click race: the other request already created the attempt for this key.
      if (retry && isUniqueViolation(e, 'payments_tenant_id_order_id_idempotency_key_key')) return this.startIntent(p, orderId, body, key, operatorToken, cid, false);
      if (isUniqueViolation(e, 'payments_one_uncertain_per_order')) throw new AppError('PAYMENT_BLOCKED', 409);
      throw e;
    }
    if ('existing' in staged) return paymentView(staged.existing);

    let result: ProviderResult;
    try {
      const raw = await withTimeout(this.provider.start({
        paymentId: staged.paymentId, orderId, tenantId: p.tenantId, deviceId: p.deviceId, providerAccountRef: null,
        amountMinor: staged.amountMinor, currency: 'BRL', method: body.method, idempotencyKey: key,
        expiresAt: new Date(Date.now() + PROVIDER_TIMEOUT_MS), simulationScenario: body.simulation?.scenario,
      }), PROVIDER_TIMEOUT_MS);
      result = sanitizeResult(raw);
    } catch {
      // Network failure, timeout or adapter crash: the outcome is unknown, never "declined".
      result = { status: 'UNKNOWN', providerReference: null, resultCode: 'PROVIDER_NO_ANSWER' };
    }
    return this.apply(p.tenantId, staged.paymentId, result, 'PROVIDER_START', staged.actor, cid);
  }

  /** Applies a provider answer under row locks. Final states never regress; conflicts open incidents. */
  async apply(tenantId: string, paymentId: string, result: ProviderResult, source: string, actor: Actor, cid: string | null) {
    return this.db.tx({ tenantId }, async c => {
      const pay = (await c.query('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [paymentId])).rows[0];
      if (!pay) throw notFound();
      const o = (await c.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [pay.order_id])).rows[0];
      const from = pay.status as AttemptStatus;
      const to = result.status;
      if (from === to && !result.providerReference) return paymentView(pay);
      if (!canTransition(from, to)) {
        await this.incident(c, tenantId, 'PAYMENT_STATE_CONFLICT', pay, { from, to, source, resultCode: result.resultCode });
        return paymentView(pay);
      }
      const updated = (await c.query(
        `UPDATE payments SET status = $2, provider_reference = COALESCE($3, provider_reference), result_code = COALESCE($4, result_code),
           receipt = COALESCE($5, receipt), updated_at = now(), version = version + 1 WHERE id = $1 RETURNING *`,
        [paymentId, to, result.providerReference, result.resultCode, result.receipt ?? null])).rows[0];
      if (from !== to) {
        await c.query(`INSERT INTO payment_events(tenant_id, payment_id, from_status, to_status, source, result_code) VALUES ($1,$2,$3,$4,$5,$6)`,
          [tenantId, paymentId, from, to, source, result.resultCode]);
        await this.audit.record(c, tenantId, actor, `PAYMENT_${to}`, 'payment', paymentId, cid, { from, to, resultCode: result.resultCode });
      }
      // PAY-016: a conclusive answer ends the doubt that opened the incident.
      if (!isBlocking(to)) {
        const closed = (await c.query(
          `UPDATE incidents SET status = 'RESOLVED', resolved_at = now()
           WHERE payment_id = $1 AND kind = 'PAYMENT_UNKNOWN' AND status = 'OPEN' RETURNING id`, [paymentId])).rows;
        for (const i of closed) await this.audit.record(c, tenantId, actor, 'INCIDENT_RESOLVED', 'incident', i.id, cid, { kind: 'PAYMENT_UNKNOWN', status: to });
      }
      const orderOpen = ['AWAITING_PAYMENT', 'PAYMENT_PENDING', 'PAYMENT_UNKNOWN'].includes(o.status);
      if (to === 'CONFIRMED' && from !== 'CONFIRMED') {
        if (!orderOpen) {
          // Money captured for an order that is no longer payable: requires a human refund decision.
          await this.incident(c, tenantId, 'LATE_PAYMENT_ON_CLOSED_ORDER', pay, { status: o.status });
        } else {
          await this.orders.consumeReservation(c, o);
          await c.query(`UPDATE orders SET status = 'PAID', updated_at = now(), version = version + 1 WHERE id = $1`, [o.id]);
          await c.query(`INSERT INTO outbox(tenant_id, aggregate_type, aggregate_id, event_type, payload) VALUES ($1,'order',$2,'ORDER_PAID',$3)`,
            [tenantId, o.id, { orderId: o.id, paymentId, amountMinor: pay.amount_minor }]);
        }
      } else if (to !== 'CONFIRMED' && orderOpen && o.status !== 'AWAITING_PAYMENT') {
        await c.query(`UPDATE orders SET status = $2, updated_at = now(), version = version + 1 WHERE id = $1`, [o.id, orderStatusFor(to)]);
      }
      if (to === 'UNKNOWN' && from !== 'UNKNOWN') {
        await this.incident(c, tenantId, 'PAYMENT_UNKNOWN', pay, { source, resultCode: result.resultCode });
      }
      return paymentView(updated);
    });
  }

  private async incident(c: Client, tenantId: string, kind: string, pay: Record<string, any>, detail: Record<string, unknown>) {
    await c.query(`INSERT INTO incidents(tenant_id, kind, payment_id, order_id, detail) VALUES ($1,$2,$3,$4,$5)`,
      [tenantId, kind, pay.id, pay.order_id, detail]);
    this.log.warn(`incident ${kind} payment=${pay.id}`);
  }

  /** Supervisor action: ask the provider. It can only apply what the provider reports. */
  async query(p: TenantAdmin, paymentId: string, cid: string) {
    const pay = await this.db.tx({ tenantId: p.tenantId }, async c => (await c.query('SELECT * FROM payments WHERE id = $1', [paymentId])).rows[0]);
    if (!pay) throw notFound();
    if (!isBlocking(pay.status)) return paymentView(pay);
    return this.resolveWithProvider(p.tenantId, pay, 'ADMIN_QUERY', { type: 'USER', id: p.userId }, cid);
  }

  private async resolveWithProvider(tenantId: string, pay: Record<string, any>, source: string, actor: Actor, cid: string | null) {
    let result: ProviderResult;
    try {
      result = sanitizeResult(await withTimeout(this.provider.query(pay.id, pay.provider_reference), 30_000));
    } catch {
      result = { status: 'UNKNOWN', providerReference: null, resultCode: 'QUERY_NO_ANSWER' };
    }
    if (result.status === 'PENDING' && pay.status === 'UNKNOWN') return paymentView(pay);
    return this.apply(tenantId, pay.id, result, source, actor, cid);
  }

  /**
   * Crash recovery: attempts left PENDING (process died between commit and provider answer)
   * are queried; without a conclusive answer they become UNKNOWN, which blocks new charges.
   */
  async recoverStale(seconds = STALE_PENDING_SECONDS) {
    const stale = await this.db.tx({}, async c => (await c.query('SELECT tenant_id, payment_id FROM stale_payments(make_interval(secs => $1), 100)', [seconds])).rows);
    for (const s of stale) {
      const pay = await this.db.tx({ tenantId: s.tenant_id }, async c => (await c.query('SELECT * FROM payments WHERE id = $1', [s.payment_id])).rows[0]);
      if (pay && ['CREATED', 'PENDING'].includes(pay.status)) {
        await this.resolveWithProvider(s.tenant_id, pay, 'RECOVERY', { type: 'SYSTEM', id: null }, null);
      }
    }
    return stale.length;
  }

  async incidents(p: TenantAdmin, branchId?: string) {
    return this.db.tx({ tenantId: p.tenantId }, async c => (await c.query(
      `SELECT i.*, u.name AS resolved_by_name, o.service_number, o.branch_id, o.business_date::text AS business_date, p.amount_minor, p.status AS payment_status
       FROM incidents i
       LEFT JOIN users u ON u.id = i.resolved_by
       LEFT JOIN payments p ON p.tenant_id = i.tenant_id AND p.id = i.payment_id
       LEFT JOIN orders o ON o.tenant_id = i.tenant_id AND o.id = i.order_id
       WHERE ($1::uuid IS NULL OR o.branch_id = $1)
       ORDER BY (i.status = 'OPEN') DESC, i.created_at DESC LIMIT 200`, [branchId ?? null])).rows.map(x => ({
      id: x.id, kind: x.kind, paymentId: x.payment_id, orderId: x.order_id, status: x.status, createdAt: (x.created_at as Date).toISOString(),
      branchId: x.branch_id, serviceNumber: x.service_number, businessDate: x.business_date, amountMinor: x.amount_minor, paymentStatus: x.payment_status,
      resolvedAt: (x.resolved_at as Date | null)?.toISOString() ?? null, resolvedBy: x.resolved_by_name, note: x.resolution_note,
    })));
  }

  /** PAY-016: records the human decision. It never touches the payment or the order, and is refused while the payment is uncertain. */
  async resolveIncident(p: TenantAdmin, id: string, note: string, cid: string) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      // Payment first, the same lock order as apply().
      const ref = (await c.query('SELECT payment_id FROM incidents WHERE id = $1', [id])).rows[0];
      if (!ref) throw notFound();
      const pay = ref.payment_id && (await c.query('SELECT status FROM payments WHERE id = $1 FOR UPDATE', [ref.payment_id])).rows[0];
      if (pay && isBlocking(pay.status)) throw new AppError('PAYMENT_BLOCKED', 409);
      const i = (await c.query(
        `UPDATE incidents SET status = 'RESOLVED', resolved_at = now(), resolved_by = $2, resolution_note = $3
         WHERE id = $1 AND status = 'OPEN' RETURNING kind`, [id, p.userId, note])).rows[0];
      if (!i) throw new AppError('VERSION_CONFLICT', 409);
      await this.audit.record(c, p.tenantId, { type: 'USER', id: p.userId }, 'INCIDENT_RESOLVED', 'incident', id, cid, { kind: i.kind });
      return { id, status: 'RESOLVED' as const };
    });
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  return Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error('TIMEOUT')), ms); })]).finally(() => clearTimeout(t));
}
