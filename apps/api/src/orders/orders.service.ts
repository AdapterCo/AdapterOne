import { Injectable } from '@nestjs/common';
import type { AdminOrdersQuery, OperatorSalesQuery, QuoteRequest } from '@adapter/contracts';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { applyDuePriceChanges } from '../catalog/price-changes.js';
import type { DevicePrincipal, TenantAdmin } from '../auth/principal.js';
import { sha256 } from '../common/crypto.js';
import { AppError, notFound } from '../common/errors.js';
import { Db, isUniqueViolation, type Client } from '../db/db.js';
import { CouponsService, type CouponDiscount } from '../coupons/coupons.service.js';
import { DevicesService } from '../devices/devices.service.js';

export const OPEN_ORDER_SQL = `(status IN ('AWAITING_PAYMENT','PAYMENT_PENDING','PAYMENT_UNKNOWN') OR (status = 'PAID' AND acknowledged_at IS NULL))`;
const MAX_TOTAL_MINOR = 100_000_000;
const MAX_LINE_QTY = 99;
const RESERVATION_MINUTES = 15;
const SALES_HISTORY_DAYS = 30;
const SALES_PAGE = 100;

interface PricedLine {
  variantId: string; sku: string; name: string; quantity: number; unitPriceMinor: number; subtotalMinor: number; note: string | null;
  /** PRICE-002: set only when a promotion lowered the price. */
  regularUnitPriceMinor: number | null; promotionId: string | null;
  /** KSEL-004: chosen options (snapshot) and their sum per unit, already included in unitPriceMinor. */
  modifiers: ModifierSnapshot[]; modifiersMinor: number;
  /** PRICE-003: discount on this line (out of subtotalMinor) and the tier percent; 0/null when none. */
  quantityDiscountMinor: number; quantityDiscountPercentBp: number | null;
  /** PRICE-006: free units of this line, their value (out of subtotalMinor) and the offer; 0/0/null when none. */
  multibuyFreeUnits: number; multibuyDiscountMinor: number; multibuyOfferId: string | null;
  /** KSEL-006: component variants consumed per unit (combos), and whether the line's own variant holds stock. Internal. */
  components: string[]; stockTracked: boolean;
}
type GroupOptions = Map<string, { name: string; price: number; component: string | null }>;
interface ModifierSnapshot { id: string; group: string; name: string; priceMinor: number }
/** `note` is present only when the customer wrote one, so lines without notes keep the original fingerprint format. */
interface NormalLine { variantId: string; quantity: number; note?: string; modifierIds?: string[] }

export const paymentView = (x: Record<string, any>) => ({
  id: x.id, orderId: x.order_id, method: x.method, status: x.status, amountMinor: x.amount_minor, provider: x.provider,
  providerReference: x.provider_reference, resultCode: x.result_code, simulated: x.simulated,
  createdAt: (x.created_at as Date).toISOString(), updatedAt: (x.updated_at as Date).toISOString(),
});

const ADMIN_PAGE = 50;
const TIMELINE_KEYS = new Set(['from', 'to', 'method', 'amountMinor', 'reason', 'resultCode', 'kind', 'status']);

@Injectable()
export class OrdersService {
  constructor(
    private readonly db: Db, private readonly audit: AuditService, private readonly devices: DevicesService,
    private readonly coupons: CouponsService,
  ) {}

  /** Subtotal from the price list, minus the coupon discount computed here (never by the client). */
  private withCoupon(q: Awaited<ReturnType<OrdersService['price']>>, d: CouponDiscount | null) {
    const discountMinor = d?.discountMinor ?? 0;
    return {
      items: q.items, subtotalMinor: q.totalMinor, discountMinor,
      coupon: d ? { code: d.code, description: d.description, discountMinor } : null,
      totalMinor: q.totalMinor - discountMinor, currency: q.currency, catalogVersion: q.catalogVersion,
    };
  }

  /**
   * Merge lines with the same variant AND the same note (KSEL-005: "1 sem cebola" + "1 normal" stay apart),
   * sorted by variant then note (deterministic fingerprint and lock order).
   */
  private normalize(req: QuoteRequest): NormalLine[] {
    const m = new Map<string, NormalLine>();
    for (const l of req.items) {
      // KSEL-004: the same item with different options is a different line; option order does not matter.
      const mods = [...(l.modifierIds ?? [])].sort();
      if (new Set(mods).size !== mods.length) throw new AppError('VALIDATION_FAILED', 400, 'An option was chosen twice');
      const k = `${l.variantId}\u0000${l.note ?? ''}\u0000${mods.join(',')}`;
      const prev = m.get(k);
      if (prev) prev.quantity += l.quantity;
      else m.set(k, { variantId: l.variantId, quantity: l.quantity, ...(l.note ? { note: l.note } : {}), ...(mods.length ? { modifierIds: mods } : {}) });
    }
    const lines = [...m.values()];
    for (const l of lines) if (l.quantity > MAX_LINE_QTY) throw new AppError('VALIDATION_FAILED', 400, `Quantity per item must be <= ${MAX_LINE_QTY}`);
    return lines.sort((a, b) => a.variantId.localeCompare(b.variantId) || (a.note ?? '').localeCompare(b.note ?? '')
      || (a.modifierIds ?? []).join(',').localeCompare((b.modifierIds ?? []).join(',')));
  }

  /** Authoritative pricing from the branch price list. Client-supplied prices do not exist in the contract. */
  /**
   * Server-authoritative price and availability. CAT-011: the product must be sold on the device's channel and,
   * when it has time windows, the branch's local time (now, in the branch timezone) must fall inside one of them.
   */
  private async price(c: Client, branchId: string, mode: 'KIOSK' | 'PDV', lines: NormalLine[]) {
    // PRICE-002: a scheduled regular-price change that is due is applied before pricing, in this transaction.
    await applyDuePriceChanges(c, this.audit, branchId);
    const rows = (await c.query(
      `SELECT v.id, v.sku, v.name AS vname, pr.id AS product_id, pr.name AS pname, pr.kind, bp.amount_minor, promo.id AS promotion_id, promo.amount_minor AS promo_minor
       FROM variants v
       JOIN products pr ON pr.tenant_id = v.tenant_id AND pr.id = v.product_id AND pr.active
       JOIN categories cat ON cat.tenant_id = pr.tenant_id AND cat.id = pr.category_id AND cat.active
       JOIN branch_prices bp ON bp.tenant_id = v.tenant_id AND bp.variant_id = v.id AND bp.branch_id = $1
       -- PRICE-002: the promotion active now, and only if it lowers the price (a promotion never raises it).
       LEFT JOIN LATERAL (
         SELECT pp.id, pp.amount_minor FROM price_promotions pp
         WHERE pp.tenant_id = v.tenant_id AND pp.branch_id = $1 AND pp.variant_id = v.id AND pp.cancelled_at IS NULL
           AND pp.starts_at <= now() AND pp.ends_at > now() AND pp.amount_minor < bp.amount_minor
           -- PRICE-007 happy hour: with weekly windows, only inside one of them (branch local time).
           AND (NOT EXISTS (SELECT 1 FROM price_promotion_windows pw WHERE pw.promotion_id = pp.id)
                OR EXISTS (
                  SELECT 1 FROM price_promotion_windows pw
                  CROSS JOIN (SELECT now() AT TIME ZONE b.timezone AS lt FROM branches b WHERE b.id = $1) l
                  WHERE pw.promotion_id = pp.id AND pw.weekday = EXTRACT(DOW FROM l.lt)
                    AND EXTRACT(HOUR FROM l.lt) * 60 + EXTRACT(MINUTE FROM l.lt) >= pw.start_minute
                    AND EXTRACT(HOUR FROM l.lt) * 60 + EXTRACT(MINUTE FROM l.lt) < pw.end_minute))
         ORDER BY pp.amount_minor LIMIT 1) promo ON true
       WHERE v.id = ANY($2::uuid[]) AND v.active AND $3 = ANY(pr.channels)
         AND (NOT EXISTS (SELECT 1 FROM product_availability_windows w WHERE w.product_id = pr.id)
              OR EXISTS (
                SELECT 1 FROM product_availability_windows w
                CROSS JOIN (SELECT now() AT TIME ZONE b.timezone AS lt FROM branches b WHERE b.id = $1) l
                WHERE w.product_id = pr.id AND w.weekday = EXTRACT(DOW FROM l.lt)
                  AND EXTRACT(HOUR FROM l.lt) * 60 + EXTRACT(MINUTE FROM l.lt) >= w.start_minute
                  AND EXTRACT(HOUR FROM l.lt) * 60 + EXTRACT(MINUTE FROM l.lt) < w.end_minute))`,
      [branchId, lines.map(l => l.variantId), mode])).rows;
    const byId = new Map(rows.map(r => [r.id as string, r]));
    const groups = await this.modifierGroups(c, [...new Set(rows.map(r => r.product_id as string))]);
    let total = 0;
    const productOf = new Map<string, string>();
    const priced: PricedLine[] = lines.map(l => {
      const r = byId.get(l.variantId);
      if (!r) throw new AppError('PRODUCT_UNAVAILABLE', 409);
      const { modifiers, modifiersMinor, components } = this.chooseModifiers(groups.get(r.product_id) ?? [], l.modifierIds ?? []);
      const unit: number = (r.promotion_id ? r.promo_minor : r.amount_minor) + modifiersMinor;
      const subtotal = unit * l.quantity;
      total += subtotal;
      productOf.set(l.variantId, r.product_id);
      return {
        variantId: l.variantId, sku: r.sku, name: r.vname === r.pname ? r.pname : `${r.pname} (${r.vname})`, quantity: l.quantity,
        unitPriceMinor: unit, subtotalMinor: subtotal, note: l.note ?? null,
        regularUnitPriceMinor: r.promotion_id ? r.amount_minor + modifiersMinor : null, promotionId: r.promotion_id ?? null,
        modifiers, modifiersMinor, quantityDiscountMinor: 0, quantityDiscountPercentBp: null,
        multibuyFreeUnits: 0, multibuyDiscountMinor: 0, multibuyOfferId: null,
        components, stockTracked: r.kind !== 'COMBO',
      };
    });
    total -= await this.applyQuantityDiscounts(c, priced, productOf);
    total -= await this.applyMultibuyOffers(c, priced, productOf);
    if (!Number.isSafeInteger(total) || total <= 0 || total > MAX_TOTAL_MINOR) throw new AppError('VALIDATION_FAILED', 400, 'Invalid total');
    const version = Number((await c.query('SELECT version FROM catalog_versions WHERE branch_id = $1', [branchId])).rows[0]?.version ?? 0);
    return { items: priced, totalMinor: total, currency: 'BRL' as const, catalogVersion: version };
  }

  /**
   * PRICE-003: per product, the highest active tier reached by the sum of the product's units in the order (all
   * variants, notes and options). The percent applies to the base unit price (without options) of lines that are not
   * under a promotion (a promotion takes precedence; they do not stack), rounded down per line. Returns the total off.
   */
  private async applyQuantityDiscounts(c: Client, priced: PricedLine[], productOf: Map<string, string>) {
    const units = new Map<string, number>();
    for (const l of priced) units.set(productOf.get(l.variantId)!, (units.get(productOf.get(l.variantId)!) ?? 0) + l.quantity);
    const tiers = (await c.query(
      'SELECT product_id, min_quantity, percent_bp FROM quantity_discounts WHERE active AND product_id = ANY($1::uuid[]) ORDER BY min_quantity DESC',
      [[...units.keys()]])).rows;
    let off = 0;
    for (const l of priced) {
      if (l.promotionId) continue;
      const pid = productOf.get(l.variantId)!;
      const tier = tiers.find(t => t.product_id === pid && t.min_quantity <= units.get(pid)!);
      if (!tier) continue;
      const base = (l.unitPriceMinor - l.modifiersMinor) * l.quantity;
      const d = Math.floor((base * tier.percent_bp) / 10_000);
      if (d <= 0) continue;
      l.quantityDiscountMinor = d; l.quantityDiscountPercentBp = tier.percent_bp;
      off += d;
    }
    return off;
  }

  /**
   * PRICE-006: per product with an active "leve X, pague Y" offer, the units of its lines that are not under a
   * promotion are counted; every X of them gives X - Y free units. The free units are the cheapest by base unit price
   * (without options; ties by line order), so the customer never gets a more expensive unit than the ones paid and
   * the options stay charged. An offer never coexists with quantity tiers on the same product (refused at creation),
   * and the two are skipped against each other here as well. Returns the total off.
   */
  private async applyMultibuyOffers(c: Client, priced: PricedLine[], productOf: Map<string, string>) {
    const products = [...new Set(priced.map(l => productOf.get(l.variantId)!))];
    const offers = (await c.query(
      'SELECT id, product_id, buy_quantity, pay_quantity FROM multibuy_offers WHERE active AND product_id = ANY($1::uuid[])',
      [products])).rows;
    let off = 0;
    for (const o of offers) {
      const lines = priced
        .map((l, i) => ({ l, i }))
        .filter(x => productOf.get(x.l.variantId) === o.product_id && !x.l.promotionId && x.l.quantityDiscountMinor === 0);
      const units = lines.reduce((n, x) => n + x.l.quantity, 0);
      let free = Math.floor(units / o.buy_quantity) * (o.buy_quantity - o.pay_quantity);
      if (free <= 0) continue;
      lines.sort((a, b) => (a.l.unitPriceMinor - a.l.modifiersMinor) - (b.l.unitPriceMinor - b.l.modifiersMinor) || a.i - b.i);
      for (const { l } of lines) {
        if (free <= 0) break;
        const n = Math.min(free, l.quantity);
        const d = n * (l.unitPriceMinor - l.modifiersMinor);
        free -= n;
        if (d <= 0) continue;
        l.multibuyFreeUnits = n; l.multibuyDiscountMinor = d; l.multibuyOfferId = o.id;
        off += d;
      }
    }
    return off;
  }

  /** KSEL-004: active groups (with active options) of the given products, by sort order. */
  private async modifierGroups(c: Client, productIds: string[]) {
    const out = new Map<string, { id: string; name: string; min: number; max: number; options: GroupOptions }[]>();
    if (!productIds.length) return out;
    // KSEL-006: a component choice whose item (variant or product) was deactivated is no longer offered.
    const rows = (await c.query(
      `SELECT g.id, g.product_id, g.name, g.min_select, g.max_select, m.id AS mid, m.name AS mname, m.price_minor, m.component_variant_id
       FROM modifier_groups g
       LEFT JOIN (modifiers m
         LEFT JOIN variants cv ON cv.tenant_id = m.tenant_id AND cv.id = m.component_variant_id
         LEFT JOIN products cp ON cp.tenant_id = cv.tenant_id AND cp.id = cv.product_id)
         ON m.tenant_id = g.tenant_id AND m.group_id = g.id AND m.active
            AND (m.component_variant_id IS NULL OR (cv.active AND cp.active))
       WHERE g.active AND g.product_id = ANY($1::uuid[])
       ORDER BY g.sort_order, g.name, m.sort_order, m.name`, [productIds])).rows;
    for (const r of rows) {
      const list = out.get(r.product_id) ?? [];
      let g = list.find(x => x.id === r.id);
      if (!g) { g = { id: r.id, name: r.name, min: r.min_select, max: r.max_select, options: new Map() }; list.push(g); }
      if (r.mid) g.options.set(r.mid, { name: r.mname, price: r.price_minor, component: r.component_variant_id ?? null });
      out.set(r.product_id, list);
    }
    return out;
  }

  /**
   * KSEL-004: every chosen option must belong to an active group of this product and be active (else the terminal's
   * catalog is stale: PRODUCT_UNAVAILABLE, so it refreshes); each group's min/max must hold, including required
   * groups the client left out. Prices come from the database, never from the request.
   */
  private chooseModifiers(groups: { id: string; name: string; min: number; max: number; options: GroupOptions }[], ids: string[]) {
    const modifiers: ModifierSnapshot[] = [];
    const components: string[] = [];
    let modifiersMinor = 0;
    // An unknown or no longer offered option means a stale catalog (checked before the counts, so it is not a 400).
    if (ids.some(id => !groups.some(g => g.options.has(id)))) throw new AppError('PRODUCT_UNAVAILABLE', 409, 'A chosen option is no longer available');
    for (const g of groups) {
      // A required group with nothing left to offer (e.g. every drink of a combo deactivated): the item is unavailable.
      if (g.min > 0 && g.options.size === 0) throw new AppError('PRODUCT_UNAVAILABLE', 409, `Nothing available in "${g.name}"`);
      const picked = ids.filter(id => g.options.has(id));
      if (picked.length < g.min || picked.length > g.max) {
        throw new AppError('VALIDATION_FAILED', 400, `Choose between ${g.min} and ${g.max} options in "${g.name}"`);
      }
      for (const id of picked) {
        const o = g.options.get(id)!;
        modifiers.push({ id, group: g.name, name: o.name, priceMinor: o.price });
        modifiersMinor += o.price;
        if (o.component) components.push(o.component);
      }
    }
    return { modifiers, modifiersMinor, components };
  }

  /**
   * Units to reserve per variant: each stock-holding line's own variant, plus one unit of each chosen component per
   * combo unit (KSEL-006). Sorted by variant id, the lock order used everywhere.
   */
  private stockNeeds(items: PricedLine[]) {
    const m = new Map<string, number>();
    for (const l of items) {
      if (l.stockTracked) m.set(l.variantId, (m.get(l.variantId) ?? 0) + l.quantity);
      for (const v of l.components) m.set(v, (m.get(v) ?? 0) + l.quantity);
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }

  /** Per line: component variant -> units (the same item chosen in two groups counts twice). */
  private componentUnits(l: PricedLine) {
    const m = new Map<string, number>();
    for (const v of l.components) m.set(v, (m.get(v) ?? 0) + l.quantity);
    return m;
  }

  /** Response shape: internal stock fields are not part of the quote contract. */
  private publicItems(items: PricedLine[]) {
    return items.map(({ components: _c, stockTracked: _s, ...i }) => i);
  }

  async quote(p: DevicePrincipal, req: QuoteRequest, operatorToken: unknown) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const operatorId = await this.devices.resolveOperator(c, p, operatorToken);
      await this.requireOpenShift(c, p, operatorId);
      await this.devices.requireInService(c, p);
      const lines = this.normalize(req);
      const priced = await this.price(c, p.branchId, p.mode, lines);
      const coupon = req.couponCode ? await this.coupons.evaluate(c, p, req.couponCode, priced.totalMinor, false) : null;
      const q = this.withCoupon(priced, coupon);
      const needs = this.stockNeeds(priced.items);
      const avail = (await c.query(
        'SELECT variant_id, on_hand - reserved AS available FROM stock_positions WHERE branch_id = $1 AND variant_id = ANY($2::uuid[])',
        [p.branchId, needs.map(([v]) => v)])).rows;
      for (const [variantId, quantity] of needs) {
        const a = avail.find(x => x.variant_id === variantId)?.available ?? 0;
        if (a < quantity) throw new AppError('INSUFFICIENT_STOCK', 409);
      }
      return { ...q, items: this.publicItems(q.items), fulfillment: req.fulfillment ?? null, note: req.note ?? null };
    });
  }

  async create(p: DevicePrincipal, req: QuoteRequest, key: string, operatorToken: unknown, cid: string) {
    const lines = this.normalize(req);
    // Orders without coupon/fulfillment/note keep the original fingerprint format, so earlier idempotency keys still replay.
    const extras = Object.fromEntries(Object.entries({ couponCode: req.couponCode, fulfillment: req.fulfillment, note: req.note }).filter(([, v]) => v !== undefined));
    const fingerprint = sha256(JSON.stringify(Object.keys(extras).length ? { lines, ...extras } : lines));
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await this.db.tx({ tenantId: p.tenantId }, async c => {
          const operatorId = await this.devices.resolveOperator(c, p, operatorToken);
          const shiftId = await this.requireOpenShift(c, p, operatorId);
          const prior = (await c.query('SELECT * FROM orders WHERE device_id = $1 AND idempotency_key = $2', [p.deviceId, key])).rows[0];
          if (prior) {
            if (!(prior.request_fingerprint as Buffer).equals(fingerprint)) throw new AppError('IDEMPOTENCY_CONFLICT', 409);
            return this.view(c, prior);
          }
          if ((await c.query(`SELECT 1 FROM orders WHERE device_id = $1 AND ${OPEN_ORDER_SQL}`, [p.deviceId])).rowCount) {
            throw new AppError('ACTIVE_ORDER_EXISTS', 409);
          }
          await this.devices.requireInService(c, p);
          // Lock stock rows in a stable order to avoid deadlocks between concurrent sales. KSEL-006: the components the
          // chosen options point at are locked too, before pricing (same position in the lock order as plain items).
          const optionIds = [...new Set(lines.flatMap(l => l.modifierIds ?? []))];
          const componentIds = optionIds.length ? (await c.query(
            'SELECT DISTINCT component_variant_id FROM modifiers WHERE id = ANY($1::uuid[]) AND component_variant_id IS NOT NULL',
            [optionIds])).rows.map(r => r.component_variant_id as string) : [];
          await c.query(
            'SELECT 1 FROM stock_positions WHERE branch_id = $1 AND variant_id = ANY($2::uuid[]) ORDER BY variant_id FOR UPDATE',
            [p.branchId, [...new Set([...lines.map(l => l.variantId), ...componentIds])]]);
          const priced = await this.price(c, p.branchId, p.mode, lines);
          // Coupon row is locked after the stock rows (same order as cancellation) so the use limit holds under concurrency.
          const coupon = req.couponCode ? await this.coupons.evaluate(c, p, req.couponCode, priced.totalMinor, true) : null;
          const q = this.withCoupon(priced, coupon);
          for (const [variantId, quantity] of this.stockNeeds(q.items)) {
            const r = await c.query(
              `UPDATE stock_positions SET reserved = reserved + $3, updated_at = now()
               WHERE branch_id = $1 AND variant_id = $2 AND on_hand - reserved >= $3`, [p.branchId, variantId, quantity]);
            if (!r.rowCount) throw new AppError('INSUFFICIENT_STOCK', 409);
          }
          const tz = (await c.query('SELECT timezone FROM branches WHERE id = $1', [p.branchId])).rows[0].timezone as string;
          const day = (await c.query(`SELECT (now() AT TIME ZONE $1)::date AS d`, [tz])).rows[0].d as string;
          const num = (await c.query(
            `INSERT INTO service_counters(tenant_id, branch_id, business_date, last_number) VALUES ($1,$2,$3,1)
             ON CONFLICT (tenant_id, branch_id, business_date) DO UPDATE SET last_number = service_counters.last_number + 1
             RETURNING last_number`, [p.tenantId, p.branchId, day])).rows[0].last_number as number;
          const o = (await c.query(
            `INSERT INTO orders(tenant_id, branch_id, device_id, channel, operator_id, status, total_minor, idempotency_key,
               request_fingerprint, service_number, business_date, catalog_version, shift_id, subtotal_minor, discount_minor, coupon_code,
               fulfillment, note)
             VALUES ($1,$2,$3,$4,$5,'AWAITING_PAYMENT',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
            [p.tenantId, p.branchId, p.deviceId, p.mode, operatorId, q.totalMinor, key, fingerprint, num, day, q.catalogVersion, shiftId,
              q.subtotalMinor, q.discountMinor, coupon?.code ?? null, req.fulfillment ?? null, req.note ?? null])).rows[0];
          if (coupon) await this.coupons.reserve(c, p.tenantId, coupon, o.id);
          let lineNo = 0;
          for (const l of q.items) {
            await c.query(
              `INSERT INTO order_items(tenant_id, order_id, line_no, variant_id, sku, name, quantity, unit_price_minor, subtotal_minor, note, regular_unit_price_minor, promotion_id, modifiers, modifiers_minor, quantity_discount_minor, quantity_discount_bp, multibuy_offer_id, multibuy_free_units, multibuy_discount_minor, stock_tracked)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
              [p.tenantId, o.id, ++lineNo, l.variantId, l.sku, l.name, l.quantity, l.unitPriceMinor, l.subtotalMinor, l.note, l.regularUnitPriceMinor, l.promotionId,
                JSON.stringify(l.modifiers), l.modifiersMinor, l.quantityDiscountMinor, l.quantityDiscountPercentBp,
                l.multibuyOfferId, l.multibuyFreeUnits, l.multibuyDiscountMinor, l.stockTracked]);
            if (l.stockTracked) await c.query(
              `INSERT INTO stock_movements(tenant_id, branch_id, variant_id, kind, quantity, order_id, actor_type, actor_id)
               VALUES ($1,$2,$3,'RESERVE',$4,$5,'DEVICE',$6)`, [p.tenantId, p.branchId, l.variantId, l.quantity, o.id, p.deviceId]);
            for (const [variantId, quantity] of this.componentUnits(l)) {
              await c.query('INSERT INTO order_item_components(tenant_id, order_id, line_no, variant_id, quantity) VALUES ($1,$2,$3,$4,$5)',
                [p.tenantId, o.id, lineNo, variantId, quantity]);
              await c.query(
                `INSERT INTO stock_movements(tenant_id, branch_id, variant_id, kind, quantity, order_id, actor_type, actor_id)
                 VALUES ($1,$2,$3,'RESERVE',$4,$5,'DEVICE',$6)`, [p.tenantId, p.branchId, variantId, quantity, o.id, p.deviceId]);
            }
          }
          await c.query(`INSERT INTO outbox(tenant_id, aggregate_type, aggregate_id, event_type, payload) VALUES ($1,'order',$2,'ORDER_CREATED',$3)`,
            [p.tenantId, o.id, { orderId: o.id, totalMinor: q.totalMinor }]);
          await this.audit.record(c, p.tenantId, this.actor(p, operatorId), 'ORDER_CREATED', 'order', o.id, cid, { amountMinor: q.totalMinor, subtotalMinor: q.subtotalMinor, discountMinor: q.discountMinor, couponCode: coupon?.code ?? null, serviceNumber: num });
          return this.view(c, o);
        });
      } catch (e) {
        if (isUniqueViolation(e, 'orders_tenant_id_device_id_idempotency_key_key') && attempt === 0) continue; // concurrent duplicate: replay
        if (isUniqueViolation(e, 'orders_one_open_per_device')) throw new AppError('ACTIVE_ORDER_EXISTS', 409);
        throw e;
      }
    }
    throw new AppError('CONFLICT', 409);
  }

  /** Returns the open shift id for POS sales (null for kiosk); locks it FOR SHARE against a concurrent close. */
  async requireOpenShift(c: Client, p: DevicePrincipal, operatorId: string | null): Promise<string | null> {
    if (p.mode !== 'PDV') return null;
    const open = (await c.query(
      `SELECT id FROM operator_shifts
       WHERE tenant_id = $1 AND device_id = $2 AND operator_id = $3 AND status = 'OPEN' FOR SHARE`,
      [p.tenantId, p.deviceId, operatorId],
    )).rows[0];
    if (!open) throw new AppError('SHIFT_REQUIRED', 409, 'Open a shift before starting a sale');
    return open.id as string;
  }

  private actor(p: DevicePrincipal, operatorId: string | null): Actor {
    return operatorId ? { type: 'OPERATOR', id: operatorId } : { type: 'DEVICE', id: p.deviceId };
  }

  async view(c: Client, o: Record<string, any>) {
    const items = (await c.query('SELECT * FROM order_items WHERE order_id = $1 ORDER BY line_no', [o.id])).rows;
    const payments = (await c.query('SELECT * FROM payments WHERE order_id = $1 ORDER BY created_at', [o.id])).rows;
    return {
      id: o.id, branchId: o.branch_id, deviceId: o.device_id, channel: o.channel, status: o.status,
      serviceNumber: o.service_number, businessDate: o.business_date, subtotalMinor: o.subtotal_minor, discountMinor: o.discount_minor,
      couponCode: o.coupon_code, totalMinor: o.total_minor, currency: 'BRL',
      items: items.map(i => ({ variantId: i.variant_id, sku: i.sku, name: i.name, quantity: i.quantity, unitPriceMinor: i.unit_price_minor, subtotalMinor: i.subtotal_minor, note: i.note, regularUnitPriceMinor: i.regular_unit_price_minor, modifiers: i.modifiers ?? [], quantityDiscountMinor: i.quantity_discount_minor ?? 0, quantityDiscountPercentBp: i.quantity_discount_bp ?? null, multibuyFreeUnits: i.multibuy_free_units ?? 0, multibuyDiscountMinor: i.multibuy_discount_minor ?? 0 })),
      fulfillment: o.fulfillment, note: o.note,
      payments: payments.map(paymentView), acknowledged: !!o.acknowledged_at,
      createdAt: (o.created_at as Date).toISOString(), updatedAt: (o.updated_at as Date).toISOString(),
    };
  }

  private async findForDevice(c: Client, p: DevicePrincipal, id: string, lock = false) {
    const o = (await c.query(`SELECT * FROM orders WHERE id = $1 AND device_id = $2${lock ? ' FOR UPDATE' : ''}`, [id, p.deviceId])).rows[0];
    if (!o) throw notFound();
    return o;
  }

  async get(p: DevicePrincipal, id: string, operatorToken: unknown) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      await this.devices.resolveOperator(c, p, operatorToken);
      return this.view(c, await this.findForDevice(c, p, id));
    });
  }

  /** The open sale to recover after a restart. PDV: also the operator's own recent sales on this terminal (POS-012). */
  async listForDevice(p: DevicePrincipal, operatorToken: unknown) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const operatorId = await this.devices.resolveOperator(c, p, operatorToken);
      const sql = p.mode === 'KIOSK'
        ? `SELECT * FROM orders WHERE device_id = $1 AND ${OPEN_ORDER_SQL} ORDER BY created_at DESC LIMIT 1`
        : `SELECT * FROM orders WHERE device_id = $1 AND (operator_id = $2 OR ${OPEN_ORDER_SQL}) ORDER BY created_at DESC LIMIT 50`;
      const rows = (await c.query(sql, operatorId ? [p.deviceId, operatorId] : [p.deviceId])).rows;
      const out = [];
      for (const o of rows) out.push(await this.view(c, o));
      return out;
    });
  }

  /**
   * POS-012: sales the signed-in operator made on any POS of this branch, by business day. Other operators' sales are only
   * visible in One Manager (OWNER, MANAGER, SUPERVISOR). Reading needs no open shift.
   */
  async operatorSales(p: DevicePrincipal, q: OperatorSalesQuery, operatorToken: unknown) {
    if (p.mode !== 'PDV') throw new AppError('FORBIDDEN', 403, 'Only available on POS devices');
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const operatorId = await this.devices.resolveOperator(c, p, operatorToken);
      const d = (await c.query(
        `SELECT to_char(t, 'YYYY-MM-DD') AS today, to_char(t - $2::int, 'YYYY-MM-DD') AS oldest
         FROM (SELECT (now() AT TIME ZONE timezone)::date AS t FROM branches WHERE id = $1) x`, [p.branchId, SALES_HISTORY_DAYS])).rows[0];
      const day = q.date ?? (d.today as string);
      if (day > d.today || day < d.oldest) throw new AppError('VALIDATION_FAILED', 400, `Date must be between ${d.oldest} and ${d.today}`);
      const rows = (await c.query(
        `SELECT o.id, o.service_number, o.status, o.total_minor, o.created_at, d.name AS device_name,
                (SELECT sum(i.quantity)::int FROM order_items i WHERE i.order_id = o.id) AS units
         FROM orders o JOIN devices d ON d.tenant_id = o.tenant_id AND d.id = o.device_id
         WHERE o.operator_id = $1 AND o.branch_id = $2 AND o.business_date = $3 AND ($4::int IS NULL OR o.service_number = $4)
         ORDER BY o.created_at DESC LIMIT ${SALES_PAGE + 1}`, [operatorId, p.branchId, day, q.number ?? null])).rows;
      return {
        businessDate: day, today: d.today as string, oldest: d.oldest as string, hasMore: rows.length > SALES_PAGE,
        sales: rows.slice(0, SALES_PAGE).map(o => ({
          id: o.id as string, serviceNumber: o.service_number as number, status: o.status as string, totalMinor: o.total_minor as number,
          units: (o.units ?? 0) as number, deviceName: o.device_name as string, createdAt: (o.created_at as Date).toISOString(),
        })),
      };
    });
  }

  async operatorSale(p: DevicePrincipal, id: string, operatorToken: unknown) {
    if (p.mode !== 'PDV') throw new AppError('FORBIDDEN', 403, 'Only available on POS devices');
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const operatorId = await this.devices.resolveOperator(c, p, operatorToken);
      const o = (await c.query(
        `SELECT * FROM orders WHERE id = $1 AND operator_id = $2 AND branch_id = $3
           AND business_date >= (SELECT (now() AT TIME ZONE timezone)::date - $4::int FROM branches WHERE id = $3)`,
        [id, operatorId, p.branchId, SALES_HISTORY_DAYS])).rows[0];
      if (!o) throw notFound();
      return this.view(c, o);
    });
  }

  /** Stock held by an order: stock-holding items plus combo components (KSEL-006), in lock order. */
  private async reservedUnits(c: Client, orderId: string) {
    return (await c.query(
      `SELECT variant_id, quantity FROM order_items WHERE order_id = $1 AND stock_tracked
       UNION ALL SELECT variant_id, quantity FROM order_item_components WHERE order_id = $1
       ORDER BY variant_id`, [orderId])).rows as { variant_id: string; quantity: number }[];
  }

  async releaseReservation(c: Client, o: Record<string, any>, actor: Actor) {
    const items = await this.reservedUnits(c, o.id);
    for (const i of items) {
      await c.query('UPDATE stock_positions SET reserved = reserved - $3, updated_at = now() WHERE branch_id = $1 AND variant_id = $2',
        [o.branch_id, i.variant_id, i.quantity]);
      await c.query(
        `INSERT INTO stock_movements(tenant_id, branch_id, variant_id, kind, quantity, order_id, actor_type, actor_id)
         VALUES ($1,$2,$3,'RELEASE',$4,$5,$6,$7)`, [o.tenant_id, o.branch_id, i.variant_id, -i.quantity, o.id, actor.type, actor.id]);
    }
  }

  async consumeReservation(c: Client, o: Record<string, any>) {
    const items = await this.reservedUnits(c, o.id);
    for (const i of items) {
      await c.query('UPDATE stock_positions SET reserved = reserved - $3, on_hand = on_hand - $3, updated_at = now() WHERE branch_id = $1 AND variant_id = $2',
        [o.branch_id, i.variant_id, i.quantity]);
      await c.query(
        `INSERT INTO stock_movements(tenant_id, branch_id, variant_id, kind, quantity, order_id, actor_type)
         VALUES ($1,$2,$3,'CONSUME',$4,$5,'SYSTEM')`, [o.tenant_id, o.branch_id, i.variant_id, -i.quantity, o.id]);
    }
  }

  /** Only an unpaid order with no uncertain or confirmed attempt can be cancelled. Idempotent. */
  private async cancelLocked(c: Client, o: Record<string, any>, actor: Actor, reason: string, cid: string | null) {
    if (o.status === 'CANCELLED') return o;
    if (o.status !== 'AWAITING_PAYMENT') throw new AppError('CANNOT_CANCEL', 409);
    const blocking = await c.query(
      `SELECT 1 FROM payments WHERE order_id = $1 AND status IN ('CREATED','PENDING','AUTHORIZED','CONFIRMATION_PENDING','UNKNOWN','REVERSAL_PENDING','CONFIRMED')`, [o.id]);
    if (blocking.rowCount) throw new AppError('CANNOT_CANCEL', 409);
    await this.releaseReservation(c, o, actor);
    await this.coupons.release(c, o.id);
    const u = (await c.query(`UPDATE orders SET status = 'CANCELLED', updated_at = now(), version = version + 1 WHERE id = $1 RETURNING *`, [o.id])).rows[0];
    await this.audit.record(c, o.tenant_id, actor, 'ORDER_CANCELLED', 'order', o.id, cid, { reason });
    return u;
  }

  async cancel(p: DevicePrincipal, id: string, operatorToken: unknown, cid: string) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const operatorId = await this.devices.resolveOperator(c, p, operatorToken);
      const o = await this.findForDevice(c, p, id, true);
      return this.view(c, await this.cancelLocked(c, o, this.actor(p, operatorId), 'DEVICE_REQUEST', cid));
    });
  }

  async acknowledge(p: DevicePrincipal, id: string, operatorToken: unknown, cid: string) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const operatorId = await this.devices.resolveOperator(c, p, operatorToken);
      const o = await this.findForDevice(c, p, id, true);
      if (o.status !== 'PAID') throw new AppError('NOT_PAID', 409);
      if (!o.acknowledged_at) {
        const u = (await c.query('UPDATE orders SET acknowledged_at = now(), updated_at = now() WHERE id = $1 RETURNING *', [id])).rows[0];
        await this.audit.record(c, p.tenantId, this.actor(p, operatorId), 'ORDER_ACKNOWLEDGED', 'order', id, cid);
        return this.view(c, u);
      }
      return this.view(c, o);
    });
  }

  /** Releases stale reservations. Never touches orders with an uncertain or confirmed payment. */
  async expireStale(minutes = RESERVATION_MINUTES) {
    const stale = await this.db.tx({}, async c => (await c.query('SELECT tenant_id, order_id FROM stale_orders(make_interval(mins => $1), 200)', [minutes])).rows);
    let n = 0;
    for (const s of stale) {
      await this.db.tx({ tenantId: s.tenant_id }, async c => {
        const o = (await c.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [s.order_id])).rows[0];
        if (!o || o.status !== 'AWAITING_PAYMENT') return;
        try { await this.cancelLocked(c, o, { type: 'SYSTEM', id: null }, 'RESERVATION_EXPIRED', null); n++; }
        catch (e) { if (!(e instanceof AppError)) throw e; }
      });
    }
    return n;
  }

  // ---------- admin ----------
  /** ANA-001/PLAT-011: "today" is the business day of each store, in its own timezone. */
  async overview(p: TenantAdmin, branchId?: string) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const r = (await c.query(
        `SELECT count(*)::int AS paid, COALESCE(sum(o.total_minor), 0)::float8 AS revenue,
           (SELECT count(*)::int FROM incidents i LEFT JOIN orders io ON io.tenant_id = i.tenant_id AND io.id = i.order_id
             WHERE i.status = 'OPEN' AND ($1::uuid IS NULL OR io.branch_id = $1)) AS incidents,
           EXISTS (SELECT 1 FROM payments WHERE simulated) AS simulated
         FROM orders o JOIN branches b ON b.tenant_id = o.tenant_id AND b.id = o.branch_id
         WHERE o.status = 'PAID' AND o.business_date = (now() AT TIME ZONE b.timezone)::date
           AND ($1::uuid IS NULL OR o.branch_id = $1)`, [branchId ?? null])).rows[0];
      return {
        paidOrders: r.paid as number, revenueMinor: r.revenue as number,
        averageTicketMinor: r.paid ? Math.round(r.revenue / r.paid) : null, openIncidents: r.incidents as number,
        hasSimulatedPayments: r.simulated as boolean,
      };
    });
  }

  /** Newest first. Pages continue after the last order seen, so sales made meanwhile neither repeat nor hide rows. */
  async adminList(p: TenantAdmin, q: AdminOrdersQuery) {
    const limit = q.limit ?? ADMIN_PAGE;
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const rows = (await c.query(
        `SELECT * FROM orders o
         WHERE ($1::uuid IS NULL OR branch_id = $1) AND ($2::text IS NULL OR status = $2) AND ($3::text IS NULL OR channel = $3)
           AND ($4::date IS NULL OR business_date >= $4) AND ($5::date IS NULL OR business_date <= $5) AND ($6::int IS NULL OR service_number = $6)
           AND ($7::uuid IS NULL OR (created_at, id) < (SELECT b.created_at, b.id FROM orders b WHERE b.id = $7))
         ORDER BY created_at DESC, id DESC LIMIT ${limit + 1}`,
        [q.branchId ?? null, q.status ?? null, q.channel ?? null, q.from ?? null, q.to ?? null, q.number ?? null, q.before ?? null])).rows;
      const orders = [];
      for (const o of rows.slice(0, limit)) orders.push(await this.view(c, o));
      return { orders, hasMore: rows.length > limit };
    });
  }

  /** The order as sold plus its history, read from the audit trail (only the allowlisted details below leave the API). */
  async adminGet(p: TenantAdmin, id: string) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const o = (await c.query(
        `SELECT o.*, b.name AS branch_name, b.timezone, d.name AS device_name, op.name AS operator_name
         FROM orders o
         JOIN branches b ON b.tenant_id = o.tenant_id AND b.id = o.branch_id
         JOIN devices d ON d.tenant_id = o.tenant_id AND d.id = o.device_id
         LEFT JOIN operators op ON op.tenant_id = o.tenant_id AND op.id = o.operator_id
         WHERE o.id = $1`, [id])).rows[0];
      if (!o) throw notFound();
      const incidents = (await c.query('SELECT id, kind, status FROM incidents WHERE order_id = $1 ORDER BY created_at', [id])).rows;
      const events = (await c.query(
        `SELECT e.id, e.action, e.actor_type, e.detail, e.created_at, COALESCE(u.name, op.name, d.name) AS actor_name
         FROM audit_events e
         LEFT JOIN users u ON e.actor_type = 'USER' AND u.id = e.actor_id
         LEFT JOIN operators op ON e.actor_type = 'OPERATOR' AND op.tenant_id = e.tenant_id AND op.id = e.actor_id
         LEFT JOIN devices d ON e.actor_type = 'DEVICE' AND d.tenant_id = e.tenant_id AND d.id = e.actor_id
         WHERE e.entity_id = $1
            OR e.entity_id IN (SELECT id FROM payments WHERE order_id = $1)
            OR e.entity_id IN (SELECT id FROM incidents WHERE order_id = $1)
         ORDER BY e.created_at, e.id LIMIT 200`, [id])).rows;
      return {
        ...(await this.view(c, o)),
        branchName: o.branch_name as string, timezone: o.timezone as string, deviceName: o.device_name as string,
        operatorName: (o.operator_name as string | null) ?? null, shiftId: (o.shift_id as string | null) ?? null,
        incidents: incidents.map(i => ({ id: i.id as string, kind: i.kind as string, status: i.status as string })),
        timeline: events.map(e => ({
          id: e.id as string, action: e.action as string, actorType: e.actor_type as string, actorName: (e.actor_name as string | null) ?? null,
          detail: Object.fromEntries(Object.entries(e.detail as Record<string, unknown>).filter(([k]) => TIMELINE_KEYS.has(k))),
          createdAt: (e.created_at as Date).toISOString(),
        })),
      };
    });
  }
}
