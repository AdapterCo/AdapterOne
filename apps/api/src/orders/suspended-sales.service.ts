import { Injectable } from '@nestjs/common';
import type { QuoteRequest, SuspendSaleRequest } from '@adapter/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { DevicePrincipal } from '../auth/principal.js';
import { sha256 } from '../common/crypto.js';
import { AppError, notFound } from '../common/errors.js';
import { Db, isUniqueViolation, type Client } from '../db/db.js';
import { DevicesService } from '../devices/devices.service.js';
import { OPEN_ORDER_SQL, OrdersService } from './orders.service.js';

/** Older suspended sales leave the list and can no longer be resumed (the rows stay for the audit). */
const HOURS = 24;
const MAX_OPEN = 50;
const live = (t = '') => `${t}status = 'SUSPENDED' AND ${t}created_at > now() - interval '${HOURS} hours'`;
const LIVE = live();
const LIVE_S = live('s.');

const view = (r: Record<string, any>) => ({
  id: r.id as string, label: (r.label ?? null) as string | null, summary: r.summary as string, units: r.units as number,
  operatorName: r.operator_name as string, createdAt: (r.created_at as Date).toISOString(),
});

/**
 * POS-008: carts put aside at the counter, shared by the POS devices of a branch. A suspended sale is not an order: it has
 * no price, no reserved stock or coupon and no payment. Everything is computed again when it is resumed.
 */
@Injectable()
export class SuspendedSalesService {
  constructor(private readonly db: Db, private readonly audit: AuditService, private readonly devices: DevicesService, private readonly orders: OrdersService) {}

  /** Signed-in operator with an open shift, on a POS device. */
  private async operator(c: Client, p: DevicePrincipal, token: unknown): Promise<string> {
    if (p.mode !== 'PDV') throw new AppError('FORBIDDEN', 403, 'Only available on POS devices');
    const id = await this.devices.resolveOperator(c, p, token);
    await this.orders.requireOpenShift(c, p, id);
    return id!;
  }

  async list(p: DevicePrincipal, token: unknown) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      await this.operator(c, p, token);
      return (await c.query(
        `SELECT s.*, o.name AS operator_name FROM suspended_sales s
         JOIN operators o ON o.tenant_id = s.tenant_id AND o.id = s.operator_id
         WHERE s.branch_id = $1 AND ${LIVE_S} ORDER BY s.created_at LIMIT ${MAX_OPEN}`, [p.branchId])).rows.map(view);
    });
  }

  async suspend(p: DevicePrincipal, b: SuspendSaleRequest, key: string, token: unknown, cid: string) {
    const fingerprint = sha256(JSON.stringify([b.label ?? null, b.sale]));
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await this.db.tx({ tenantId: p.tenantId }, async c => {
          const operatorId = await this.operator(c, p, token);
          const operatorName = (await c.query('SELECT name FROM operators WHERE id = $1', [operatorId])).rows[0].name;
          const prior = (await c.query('SELECT * FROM suspended_sales WHERE device_id = $1 AND idempotency_key = $2', [p.deviceId, key])).rows[0];
          if (prior) {
            if (!(prior.request_fingerprint as Buffer).equals(fingerprint)) throw new AppError('IDEMPOTENCY_CONFLICT', 409);
            return view({ ...prior, operator_name: operatorName });
          }
          // The cart of an order that exists (above all one with an uncertain payment) must be settled, not put aside.
          if ((await c.query(`SELECT 1 FROM orders WHERE device_id = $1 AND ${OPEN_ORDER_SQL}`, [p.deviceId])).rowCount) {
            throw new AppError('ACTIVE_ORDER_EXISTS', 409);
          }
          if ((await c.query(`SELECT count(*)::int AS n FROM suspended_sales WHERE branch_id = $1 AND ${LIVE}`, [p.branchId])).rows[0].n >= MAX_OPEN) {
            throw new AppError('CONFLICT', 409, 'Too many suspended sales');
          }
          const names = new Map((await c.query(
            `SELECT v.id, CASE WHEN v.name = pr.name THEN pr.name ELSE pr.name || ' (' || v.name || ')' END AS name
             FROM variants v JOIN products pr ON pr.tenant_id = v.tenant_id AND pr.id = v.product_id WHERE v.id = ANY($1::uuid[])`,
            [b.sale.items.map(i => i.variantId)])).rows.map(r => [r.id as string, r.name as string]));
          if (b.sale.items.some(i => !names.has(i.variantId))) throw new AppError('PRODUCT_UNAVAILABLE', 409);
          const summary = b.sale.items.map(i => `${i.quantity}× ${names.get(i.variantId)}`).join(', ');
          const r = (await c.query(
            `INSERT INTO suspended_sales(tenant_id, branch_id, device_id, operator_id, label, sale, summary, units, idempotency_key, request_fingerprint)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
            [p.tenantId, p.branchId, p.deviceId, operatorId, b.label ?? null, JSON.stringify(b.sale),
              summary.length > 300 ? summary.slice(0, 299) + '…' : summary, b.sale.items.reduce((n, i) => n + i.quantity, 0), key, fingerprint])).rows[0];
          await this.audit.record(c, p.tenantId, { type: 'OPERATOR', id: operatorId }, 'SALE_SUSPENDED', 'suspended_sale', r.id, cid);
          return view({ ...r, operator_name: operatorName });
        });
      } catch (e) {
        if (isUniqueViolation(e, 'suspended_sales_key') && attempt === 0) continue; // concurrent duplicate: replay
        throw e;
      }
    }
    throw new AppError('CONFLICT', 409);
  }

  /**
   * Takes the sale out of the list. Exactly one request wins; the winner may repeat it with the same key (lost response)
   * and gets the same cart, anyone else gets a conflict.
   */
  async close(p: DevicePrincipal, id: string, to: 'RESUMED' | 'DISCARDED', key: string, token: unknown, cid: string) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const operatorId = await this.operator(c, p, token);
      const s = (await c.query(`SELECT *, (${LIVE}) AS live FROM suspended_sales WHERE id = $1 AND branch_id = $2 FOR UPDATE`, [id, p.branchId])).rows[0];
      if (!s) throw notFound();
      const result = { id: s.id as string, label: (s.label ?? null) as string | null, sale: s.sale as QuoteRequest };
      if (s.status === to && s.close_key === key && s.closed_by_device_id === p.deviceId) return result;
      if (!s.live) throw new AppError('CONFLICT', 409, 'This sale is no longer suspended');
      if (to === 'RESUMED' && (await c.query(`SELECT 1 FROM orders WHERE device_id = $1 AND ${OPEN_ORDER_SQL}`, [p.deviceId])).rowCount) {
        throw new AppError('ACTIVE_ORDER_EXISTS', 409);
      }
      if (to === 'RESUMED') await this.devices.requireInService(c, p);
      await c.query(
        `UPDATE suspended_sales SET status = $2, closed_at = now(), closed_by_device_id = $3, closed_by_operator_id = $4, close_key = $5 WHERE id = $1`,
        [id, to, p.deviceId, operatorId, key]);
      await this.audit.record(c, p.tenantId, { type: 'OPERATOR', id: operatorId }, to === 'RESUMED' ? 'SALE_RESUMED' : 'SALE_DISCARDED', 'suspended_sale', id, cid);
      return result;
    });
  }
}
