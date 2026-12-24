import { Injectable } from '@nestjs/common';
import type { CouponCreateRequest } from '@adapter/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { DevicePrincipal, TenantAdmin } from '../auth/principal.js';
import { AppError, notFound } from '../common/errors.js';
import { RateLimiter } from '../common/rate-limit.js';
import { Db, isUniqueViolation, type Client } from '../db/db.js';

/**
 * Why a code was refused. INACTIVE and unknown codes share NOT_FOUND so a disabled code is not disclosed.
 * ZERO_TOTAL: the API has no zero-value checkout yet, so a coupon may never cover the whole order.
 */
export type CouponRefusal =
  | 'NOT_FOUND' | 'NOT_STARTED' | 'EXPIRED' | 'CHANNEL' | 'BRANCH' | 'MIN_SUBTOTAL' | 'EXHAUSTED' | 'ZERO_TOTAL' | 'NO_DISCOUNT';

export interface CouponDiscount { couponId: string; code: string; description: string; discountMinor: number }

const refuse = (reason: CouponRefusal) => new AppError('COUPON_INVALID', 422, reason);

/** Discount in whole centavos, rounded down (never more than the configured rate). Pure; exported for tests. */
export function computeDiscount(
  c: { kind: string; percent_bp: number | null; amount_minor: number | null; max_discount_minor: number | null },
  subtotalMinor: number,
): number {
  let d = c.kind === 'PERCENT' ? Math.floor((subtotalMinor * (c.percent_bp as number)) / 10_000) : (c.amount_minor as number);
  if (c.max_discount_minor !== null) d = Math.min(d, c.max_discount_minor);
  return d;
}

const view = (r: Record<string, any>) => ({
  id: r.id, code: r.code, description: r.description, kind: r.kind, percentBp: r.percent_bp, amountMinor: r.amount_minor,
  maxDiscountMinor: r.max_discount_minor, minSubtotalMinor: r.min_subtotal_minor, channels: r.channels, branchId: r.branch_id,
  startsAt: r.starts_at ? (r.starts_at as Date).toISOString() : null, endsAt: r.ends_at ? (r.ends_at as Date).toISOString() : null,
  maxUses: r.max_uses, usesCount: r.uses_count, active: r.active, createdAt: (r.created_at as Date).toISOString(),
});

@Injectable()
export class CouponsService {
  constructor(private readonly db: Db, private readonly audit: AuditService, private readonly limiter: RateLimiter) {}

  /**
   * Validates a code for this device and subtotal and returns the discount. With `lock`, the coupon row is held
   * FOR UPDATE so the use limit can be reserved in the same transaction (see reserve()).
   */
  async evaluate(c: Client, p: DevicePrincipal, code: string, subtotalMinor: number, lock: boolean): Promise<CouponDiscount> {
    this.limiter.hit(`coupon:device:${p.deviceId}`, 30, 60_000);
    const r = (await c.query(
      `SELECT *, (starts_at IS NOT NULL AND starts_at > now()) AS not_started, (ends_at IS NOT NULL AND ends_at <= now()) AS expired
       FROM coupons WHERE code = $1 AND active${lock ? ' FOR UPDATE' : ''}`, [code])).rows[0];
    if (!r) throw refuse('NOT_FOUND');
    if (r.not_started) throw refuse('NOT_STARTED');
    if (r.expired) throw refuse('EXPIRED');
    if (!(r.channels as string[]).includes(p.mode)) throw refuse('CHANNEL');
    if (r.branch_id && r.branch_id !== p.branchId) throw refuse('BRANCH');
    if (subtotalMinor < r.min_subtotal_minor) throw refuse('MIN_SUBTOTAL');
    if (r.max_uses !== null && r.uses_count >= r.max_uses) throw refuse('EXHAUSTED');
    const discount = computeDiscount(r, subtotalMinor);
    if (discount < 1) throw refuse('NO_DISCOUNT');
    if (discount >= subtotalMinor) throw refuse('ZERO_TOTAL');
    return { couponId: r.id, code: r.code, description: r.description, discountMinor: discount };
  }

  /** Takes one use for the order. Must run after evaluate(..., lock=true) in the same transaction. */
  async reserve(c: Client, tenantId: string, d: CouponDiscount, orderId: string) {
    const u = await c.query(
      `UPDATE coupons SET uses_count = uses_count + 1, updated_at = now()
       WHERE id = $1 AND (max_uses IS NULL OR uses_count < max_uses)`, [d.couponId]);
    if (!u.rowCount) throw refuse('EXHAUSTED');
    await c.query(
      `INSERT INTO coupon_redemptions(tenant_id, coupon_id, order_id, discount_minor, status) VALUES ($1,$2,$3,$4,'ACTIVE')`,
      [tenantId, d.couponId, orderId, d.discountMinor]);
  }

  /** Returns the use of a cancelled or expired order. Idempotent: a released redemption is left alone. */
  async release(c: Client, orderId: string) {
    const r = (await c.query(
      `UPDATE coupon_redemptions SET status = 'RELEASED', released_at = now()
       WHERE order_id = $1 AND status = 'ACTIVE' RETURNING coupon_id`, [orderId])).rows[0];
    if (r) await c.query('UPDATE coupons SET uses_count = uses_count - 1, updated_at = now() WHERE id = $1', [r.coupon_id]);
  }

  // ---------- admin ----------
  /** A store filter keeps the coupons valid in every store. */
  async list(p: TenantAdmin, branchId?: string) {
    return this.db.tx({ tenantId: p.tenantId }, async c =>
      (await c.query('SELECT * FROM coupons WHERE ($1::uuid IS NULL OR branch_id = $1 OR branch_id IS NULL) ORDER BY active DESC, created_at DESC LIMIT 500', [branchId ?? null])).rows.map(view));
  }

  async create(p: TenantAdmin, b: CouponCreateRequest, cid: string) {
    try {
      return await this.db.tx({ tenantId: p.tenantId }, async c => {
        if (b.branchId && !(await c.query('SELECT 1 FROM branches WHERE id = $1', [b.branchId])).rowCount) throw notFound();
        const r = (await c.query(
          `INSERT INTO coupons(tenant_id, code, description, kind, percent_bp, amount_minor, max_discount_minor, min_subtotal_minor,
             channels, branch_id, starts_at, ends_at, max_uses, created_by_user_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
          [p.tenantId, b.code, b.description, b.kind, b.percentBp ?? null, b.amountMinor ?? null, b.maxDiscountMinor ?? null,
            b.minSubtotalMinor, [...new Set(b.channels)], b.branchId, b.startsAt, b.endsAt, b.maxUses, p.userId])).rows[0];
        await this.audit.record(c, p.tenantId, { type: 'USER', id: p.userId }, 'COUPON_CREATED', 'coupon', r.id, cid,
          { code: r.code, kind: r.kind, percentBp: r.percent_bp, amountMinor: r.amount_minor, maxUses: r.max_uses });
        return view(r);
      });
    } catch (e) {
      if (isUniqueViolation(e, 'coupons_code_key')) throw new AppError('CONFLICT', 409, 'Coupon code already exists');
      throw e;
    }
  }

  /** Disabling stops new uses at once; orders already created keep their snapshot discount. */
  async setActive(p: TenantAdmin, id: string, active: boolean, cid: string) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const r = (await c.query(
        'UPDATE coupons SET active = $2, updated_at = now(), version = version + 1 WHERE id = $1 RETURNING *', [id, active])).rows[0];
      if (!r) throw notFound();
      await this.audit.record(c, p.tenantId, { type: 'USER', id: p.userId }, active ? 'COUPON_ENABLED' : 'COUPON_DISABLED', 'coupon', id, cid, { code: r.code });
      return view(r);
    });
  }
}
