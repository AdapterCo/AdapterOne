import { Injectable } from '@nestjs/common';
import type { DevicePrincipal, TenantAdmin } from '../auth/principal.js';
import { AppError, notFound } from '../common/errors.js';
import { Db } from '../db/db.js';
import { AuditService } from '../audit/audit.service.js';
import { DevicesService } from './devices.service.js';

const view = (r: Record<string, any>) => ({ id: r.id, branchId: r.branch_id, deviceId: r.device_id, operatorId: r.operator_id, status: r.status, openedAt: (r.opened_at as Date).toISOString(), closedAt: r.closed_at ? (r.closed_at as Date).toISOString() : null });

@Injectable()
export class ShiftService {
  constructor(private readonly db: Db, private readonly devices: DevicesService, private readonly audit: AuditService) {}

  async adminList(p: TenantAdmin, branchId?: string) {
    return this.db.tx({ tenantId: p.tenantId }, async c => (await c.query(
      `SELECT s.id, s.branch_id, b.name AS branch_name, s.device_id, d.name AS device_name,
              s.operator_id, o.name AS operator_name, s.status, s.opened_at, s.closed_at
       FROM operator_shifts s
       JOIN branches b ON b.tenant_id = s.tenant_id AND b.id = s.branch_id
       JOIN devices d ON d.tenant_id = s.tenant_id AND d.id = s.device_id
       JOIN operators o ON o.tenant_id = s.tenant_id AND o.id = s.operator_id
       WHERE s.tenant_id = $1 AND ($2::uuid IS NULL OR s.branch_id = $2)
       ORDER BY s.opened_at DESC LIMIT 200`, [p.tenantId, branchId ?? null])).rows.map(r => ({
      id: r.id, branchId: r.branch_id, branchName: r.branch_name, deviceId: r.device_id, deviceName: r.device_name,
      operatorId: r.operator_id, operatorName: r.operator_name, status: r.status,
      openedAt: (r.opened_at as Date).toISOString(), closedAt: r.closed_at ? (r.closed_at as Date).toISOString() : null,
    })));
  }

  async current(p: DevicePrincipal, operatorToken: unknown) {
    if (p.mode !== 'PDV') throw new AppError('FORBIDDEN', 403, 'Shifts are only available on POS devices');
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const operatorId = await this.devices.resolveOperator(c, p, operatorToken);
      const row = (await c.query(`SELECT * FROM operator_shifts WHERE tenant_id = $1 AND device_id = $2 AND operator_id = $3 AND status = 'OPEN'`, [p.tenantId, p.deviceId, operatorId])).rows[0];
      return row ? view(row) : null;
    });
  }

  async open(p: DevicePrincipal, operatorToken: unknown, cid: string) {
    if (p.mode !== 'PDV') throw new AppError('FORBIDDEN', 403, 'Shifts are only available on POS devices');
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const operatorId = await this.devices.resolveOperator(c, p, operatorToken);
      const existing = (await c.query(`SELECT * FROM operator_shifts WHERE tenant_id = $1 AND device_id = $2 AND status = 'OPEN' FOR UPDATE`, [p.tenantId, p.deviceId])).rows[0];
      if (existing) {
        if (existing.operator_id !== operatorId) throw new AppError('CONFLICT', 409, 'Another operator has an open shift on this device');
        return view(existing);
      }
      const row = (await c.query(`INSERT INTO operator_shifts(tenant_id, branch_id, device_id, operator_id, status) VALUES ($1,$2,$3,$4,'OPEN') RETURNING *`, [p.tenantId, p.branchId, p.deviceId, operatorId])).rows[0];
      await this.audit.record(c, p.tenantId, { type: 'OPERATOR', id: operatorId }, 'SHIFT_OPENED', 'operator_shift', row.id, cid);
      return view(row);
    });
  }

  async close(p: DevicePrincipal, operatorToken: unknown, cid: string) {
    if (p.mode !== 'PDV') throw new AppError('FORBIDDEN', 403, 'Shifts are only available on POS devices');
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const operatorId = await this.devices.resolveOperator(c, p, operatorToken);
      // Lock the shift first: sales/payments take FOR SHARE on it, so a payment that is starting
      // concurrently either commits its PENDING order before this check or sees the shift CLOSED.
      const shift = (await c.query(`SELECT id FROM operator_shifts WHERE tenant_id = $1 AND device_id = $2 AND operator_id = $3 AND status = 'OPEN' FOR UPDATE`, [p.tenantId, p.deviceId, operatorId])).rows[0];
      if (!shift) throw notFound();
      const uncertain = (await c.query(
        `SELECT 1 FROM orders
         WHERE tenant_id = $1 AND device_id = $2
           AND status IN ('PAYMENT_PENDING', 'PAYMENT_UNKNOWN')
         LIMIT 1`,
        [p.tenantId, p.deviceId],
      )).rowCount;
      if (uncertain) throw new AppError('PAYMENT_BLOCKED', 409, 'Reconcile pending payments before closing the shift');
      const row = (await c.query(`UPDATE operator_shifts SET status = 'CLOSED', closed_at = now() WHERE tenant_id = $1 AND device_id = $2 AND operator_id = $3 AND status = 'OPEN' RETURNING *`, [p.tenantId, p.deviceId, operatorId])).rows[0];
      if (!row) throw notFound();
      await this.audit.record(c, p.tenantId, { type: 'OPERATOR', id: operatorId }, 'SHIFT_CLOSED', 'operator_shift', row.id, cid);
      return view(row);
    });
  }
}
