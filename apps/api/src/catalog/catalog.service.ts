import { Injectable } from '@nestjs/common';
import type {
  AvailabilityWindow, Nutrition,
  BranchCreateRequest, CategoryUpdateRequest, CategoryUpsert, VariantCreateRequest, VariantUpdateRequest, PriceSetRequest, PromotionCreateRequest, ProductCreateRequest, ProductUpdateRequest, StockAdjustRequest,
} from '@adapter/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { DevicePrincipal, TenantAdmin } from '../auth/principal.js';
import { AppError, notFound } from '../common/errors.js';
import { Db, isCheckViolation, isUniqueViolation, type Client } from '../db/db.js';
import { CatalogSigner } from './catalog-signer.js';
import type { ModifierCreateRequest, ModifierGroupCreateRequest, MultibuyOfferCreateRequest, PriceChangeCreateRequest, QuantityDiscountCreateRequest } from '@adapter/contracts';
import { applyDuePriceChanges } from './price-changes.js';

/** KSEL-007: API field ↔ products column. Order matters only for SQL parameter lists. */
const NUTRIENTS = [
  ['energyKcal', 'energy_kcal'], ['carbohydratesDg', 'carbohydrates_dg'], ['totalSugarsDg', 'total_sugars_dg'],
  ['addedSugarsDg', 'added_sugars_dg'], ['proteinsDg', 'proteins_dg'], ['totalFatDg', 'total_fat_dg'],
  ['saturatedFatDg', 'saturated_fat_dg'], ['transFatDg', 'trans_fat_dg'], ['fiberDg', 'fiber_dg'], ['sodiumMg', 'sodium_mg'],
] as const;
const NUTRITION_COLUMNS = ['nutrition_portion', ...NUTRIENTS.map(([, col]) => col)];

/** Column values for a nutrition table (all null clears it). */
function nutritionValues(n: Nutrition | null): (string | number | null)[] {
  return [n?.portion ?? null, ...NUTRIENTS.map(([k]) => n?.[k] ?? null)];
}

/** Nutrition as registered: only informed nutrients are present. */
export function nutritionOf(row: Record<string, unknown>): Nutrition | null {
  if (row.nutrition_portion == null) return null;
  const n: Record<string, unknown> = { portion: row.nutrition_portion };
  for (const [k, col] of NUTRIENTS) if (row[col] != null) n[k] = row[col];
  return n as Nutrition;
}

/** CAT-011: replaces the windows of one product (inside the caller's transaction). */
async function replaceWindows(c: Client, tenantId: string, productId: string, ws: AvailabilityWindow[]) {
  await c.query('DELETE FROM product_availability_windows WHERE product_id = $1', [productId]);
  for (const w of ws) {
    await c.query('INSERT INTO product_availability_windows(tenant_id, product_id, weekday, start_minute, end_minute) VALUES ($1,$2,$3,$4,$5)',
      [tenantId, productId, w.weekday, w.startMinute, w.endMinute]);
  }
}

async function windowsByProduct(c: Client) {
  const m = new Map<string, AvailabilityWindow[]>();
  const rows = (await c.query('SELECT product_id, weekday, start_minute, end_minute FROM product_availability_windows ORDER BY weekday, start_minute')).rows;
  for (const r of rows) {
    const l = m.get(r.product_id) ?? [];
    l.push({ weekday: r.weekday, startMinute: r.start_minute, endMinute: r.end_minute });
    m.set(r.product_id, l);
  }
  return m;
}

/** KUI-007: "Mais pedidos" = paid units at this branch in the last 30 days, at least this many, top 6. */
const BEST_SELLER_MIN_UNITS = 3;
const BEST_SELLER_DAYS = 30;
const BEST_SELLER_MAX = 6;

const productInfo = (row: Record<string, unknown>) => ({
  allergens: row.allergens as string[], mayContain: row.may_contain as string[], nutrition: nutritionOf(row),
});

/** CAT-005: photo reference per product (never the bytes). */
async function imagesByProduct(c: Client) {
  return new Map((await c.query('SELECT product_id, sha256, width, height FROM product_images')).rows
    .map(r => [r.product_id as string, { sha256: r.sha256 as string, width: r.width as number, height: r.height as number }]));
}

/** KUI-008 / CAT-009: suggested products per product, in the establishment's order. */
async function relatedByProduct(c: Client) {
  const m = new Map<string, string[]>();
  for (const r of (await c.query('SELECT product_id, related_product_id FROM product_relations ORDER BY product_id, position')).rows) {
    m.set(r.product_id, [...(m.get(r.product_id) ?? []), r.related_product_id]);
  }
  return m;
}

const iso = (d: Date) => d.toISOString();

/** PRICE-007: weekly windows of each promotion, by promotion id (RLS scopes them to the tenant). */
async function promotionHours(c: Client, ids: string[]) {
  const m = new Map<string, AvailabilityWindow[]>();
  if (!ids.length) return m;
  for (const w of (await c.query(
    'SELECT promotion_id, weekday, start_minute, end_minute FROM price_promotion_windows WHERE promotion_id = ANY($1::uuid[]) ORDER BY weekday, start_minute',
    [ids])).rows) {
    const list = m.get(w.promotion_id) ?? [];
    list.push({ weekday: w.weekday, startMinute: w.start_minute, endMinute: w.end_minute });
    m.set(w.promotion_id, list);
  }
  return m;
}
const branchView = (b: Record<string, any>, hours: AvailabilityWindow[] = []) => ({
  id: b.id as string, name: b.name as string, code: b.code as string, timezone: b.timezone as string, status: b.status as string,
  createdAt: iso(b.created_at), hours,
});
const MAX_VARIANTS = 30;
const changed = <T extends object>(old: Record<string, unknown>, now: T) => Object.entries(now).filter(([k, v]) => old[k] !== v).map(([k]) => k);
const hoursText = (ws: AvailabilityWindow[]) => ws.map(w => `${w.weekday} ${w.startMinute}-${w.endMinute}`).join(';');

const promotionView = (r: Record<string, any>, hours: AvailabilityWindow[] = []) => {
  const now = Date.now();
  const status = r.cancelled_at ? 'CANCELLED' : (r.ends_at as Date).getTime() <= now ? 'ENDED'
    : (r.starts_at as Date).getTime() > now ? 'SCHEDULED' : 'ACTIVE';
  return {
    id: r.id, branchId: r.branch_id, variantId: r.variant_id, amountMinor: r.amount_minor, label: r.label,
    startsAt: iso(r.starts_at), endsAt: iso(r.ends_at), cancelledAt: r.cancelled_at ? iso(r.cancelled_at) : null,
    regularPriceMinor: r.regular_minor ?? null, status, createdAt: iso(r.created_at), hours,
    // PRICE-007: ACTIVE means "inside the period"; with hours, charged only inside a window (branch local time).
    ...(r.in_hours !== undefined ? { inHoursNow: r.in_hours as boolean } : {}),
  };
};

type CatalogOption = { id: string; name: string; priceMinor: number; componentVariantId: string | null; available: number | null };
type CatalogGroup = { id: string; name: string; minSelect: number; maxSelect: number; options: CatalogOption[] };
/** Cap for the `available` of a combo with no stock-bearing required choice (display only). */
const COMBO_UNBOUNDED = 99;

/**
 * KSEL-004: active groups with their active options, per product, by sort order. Groups without options are left out.
 * KSEL-006: a component option is left out when its item (variant or product) is inactive; it carries the item's stock
 * at this branch.
 */
async function activeModifierGroups(c: Client, branchId: string) {
  const out = new Map<string, CatalogGroup[]>();
  const rows = (await c.query(
    `SELECT g.id, g.product_id, g.name, g.min_select, g.max_select, m.id AS mid, m.name AS mname, m.price_minor, m.component_variant_id,
            CASE WHEN m.component_variant_id IS NULL THEN NULL ELSE COALESCE(sp.on_hand - sp.reserved, 0) END AS available
     FROM modifier_groups g JOIN modifiers m ON m.tenant_id = g.tenant_id AND m.group_id = g.id AND m.active
     LEFT JOIN variants cv ON cv.tenant_id = m.tenant_id AND cv.id = m.component_variant_id
     LEFT JOIN products cp ON cp.tenant_id = cv.tenant_id AND cp.id = cv.product_id
     LEFT JOIN stock_positions sp ON sp.tenant_id = m.tenant_id AND sp.variant_id = m.component_variant_id AND sp.branch_id = $1
     WHERE g.active AND (m.component_variant_id IS NULL OR (cv.active AND cp.active))
     ORDER BY g.sort_order, g.name, m.sort_order, m.name`, [branchId])).rows;
  for (const r of rows) {
    const list = out.get(r.product_id) ?? [];
    let g = list.find(x => x.id === r.id);
    if (!g) { g = { id: r.id, name: r.name, minSelect: r.min_select, maxSelect: r.max_select, options: [] }; list.push(g); }
    if (g.options.length < 30) g.options.push({
      id: r.mid, name: r.mname, priceMinor: r.price_minor, componentVariantId: r.component_variant_id ?? null,
      available: r.available === null ? null : Number(r.available),
    });
    out.set(r.product_id, list);
  }
  return out;
}

/**
 * KSEL-006, display only: how many combos the stock allows, as the smallest, over required groups with component
 * choices, of the best-stocked choice. Components shared between groups make it an upper bound; the server decides.
 */
function comboAvailable(groups: CatalogGroup[]) {
  let n = COMBO_UNBOUNDED;
  for (const g of groups) {
    const stocked = g.options.filter(o => o.componentVariantId !== null);
    if (g.minSelect < 1 || !stocked.length) continue;
    n = Math.min(n, Math.max(0, ...stocked.map(o => o.available ?? 0)));
  }
  return n;
}

/** PRICE-006: the active "leve X, pague Y" offer per product (at most one). */
async function activeMultibuyOffers(c: Client) {
  const out = new Map<string, { buyQuantity: number; payQuantity: number }>();
  for (const r of (await c.query('SELECT product_id, buy_quantity, pay_quantity FROM multibuy_offers WHERE active')).rows) {
    out.set(r.product_id, { buyQuantity: r.buy_quantity, payQuantity: r.pay_quantity });
  }
  return out;
}

/** PRICE-003: active tiers per product, by minimum quantity. */
async function activeQuantityDiscounts(c: Client) {
  const out = new Map<string, { minQuantity: number; percentBp: number }[]>();
  for (const r of (await c.query('SELECT product_id, min_quantity, percent_bp FROM quantity_discounts WHERE active ORDER BY min_quantity')).rows) {
    const list = out.get(r.product_id) ?? [];
    list.push({ minQuantity: r.min_quantity, percentBp: r.percent_bp });
    out.set(r.product_id, list);
  }
  return out;
}

const priceChangeView = (r: Record<string, any>) => ({
  id: r.id, branchId: r.branch_id, variantId: r.variant_id, amountMinor: r.amount_minor, effectiveAt: iso(r.effective_at),
  status: r.cancelled_at ? 'CANCELLED' : r.applied_at ? 'APPLIED' : 'PENDING',
  previousMinor: r.previous_minor ?? null, currentPriceMinor: r.current_minor ?? null,
  appliedAt: r.applied_at ? iso(r.applied_at) : null, cancelledAt: r.cancelled_at ? iso(r.cancelled_at) : null, createdAt: iso(r.created_at),
});

@Injectable()
export class CatalogService {
  constructor(private readonly db: Db, private readonly audit: AuditService, private readonly signer: CatalogSigner) {}

  private ctx(p: TenantAdmin) { return { tenantId: p.tenantId, userId: p.userId }; }
  private actor(p: TenantAdmin) { return { type: 'USER' as const, id: p.userId }; }

  /** Any change visible on devices bumps the branch catalog version (all branches when tenant-wide). */
  private async bump(c: Client, branchId?: string) {
    await c.query(
      `UPDATE catalog_versions SET version = version + 1, updated_at = now() WHERE ($1::uuid IS NULL OR branch_id = $1)`,
      [branchId ?? null]);
  }

  // ---------- branches ----------
  async listBranches(p: TenantAdmin) {
    return this.db.tx(this.ctx(p), async c => {
      const hours = await this.branchHours(c);
      return (await c.query('SELECT * FROM branches ORDER BY name')).rows.map(b => branchView(b, hours.get(b.id)));
    });
  }

  private async branchHours(c: Client, branchId: string | null = null) {
    const m = new Map<string, AvailabilityWindow[]>();
    for (const w of (await c.query(
      'SELECT branch_id, weekday, start_minute, end_minute FROM branch_hours WHERE $1::uuid IS NULL OR branch_id = $1 ORDER BY weekday, start_minute', [branchId])).rows) {
      m.set(w.branch_id, [...(m.get(w.branch_id) ?? []), { weekday: w.weekday, startMinute: w.start_minute, endMinute: w.end_minute }]);
    }
    return m;
  }

  /** MORG-002: applies at once, on the server; terminals show it after their next heartbeat. */
  async setBranchHours(p: TenantAdmin, id: string, hours: AvailabilityWindow[], cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      const b = (await c.query('SELECT * FROM branches WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!b) throw notFound();
      if (hoursText((await this.branchHours(c, id)).get(id) ?? []) !== hoursText(hours)) {
        await c.query('DELETE FROM branch_hours WHERE branch_id = $1', [id]);
        for (const w of hours) {
          await c.query('INSERT INTO branch_hours(tenant_id, branch_id, weekday, start_minute, end_minute) VALUES ($1,$2,$3,$4,$5)',
            [p.tenantId, id, w.weekday, w.startMinute, w.endMinute]);
        }
        await this.audit.record(c, p.tenantId, this.actor(p), 'BRANCH_HOURS_CHANGED', 'branch', id, cid, { hours: hoursText(hours) });
      }
      return branchView(b, hours);
    });
  }

  async createBranch(p: TenantAdmin, b: BranchCreateRequest, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      try {
        const r = (await c.query(`INSERT INTO branches(tenant_id, name, code, timezone) VALUES ($1,$2,$3,$4) RETURNING *`,
          [p.tenantId, b.name, b.code, b.timezone])).rows[0];
        await c.query('INSERT INTO catalog_versions(tenant_id, branch_id) VALUES ($1,$2)', [p.tenantId, r.id]);
        await this.audit.record(c, p.tenantId, this.actor(p), 'BRANCH_CREATED', 'branch', r.id, cid, { name: b.name });
        return branchView(r);
      } catch (e) {
        if (isUniqueViolation(e)) throw new AppError('CONFLICT', 409, 'Branch code already exists');
        throw e;
      }
    });
  }

  // ---------- categories & products ----------
  async listCategories(p: TenantAdmin) {
    return this.db.tx(this.ctx(p), async c => (await c.query('SELECT id, name, sort_order, active FROM categories ORDER BY sort_order, name')).rows
      .map(x => ({ id: x.id, name: x.name, sortOrder: x.sort_order, active: x.active })));
  }

  async createCategory(p: TenantAdmin, b: CategoryUpsert, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      try {
        const r = (await c.query('INSERT INTO categories(tenant_id, name, sort_order, active) VALUES ($1,$2,$3,$4) RETURNING id',
          [p.tenantId, b.name, b.sortOrder, b.active])).rows[0];
        await this.bump(c);
        await this.audit.record(c, p.tenantId, this.actor(p), 'CATEGORY_CREATED', 'category', r.id, cid, { name: b.name });
        return { id: r.id, ...b };
      } catch (e) {
        if (isUniqueViolation(e)) throw new AppError('CONFLICT', 409, 'Category already exists');
        throw e;
      }
    });
  }

  async updateCategory(p: TenantAdmin, id: string, b: CategoryUpdateRequest, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      const old = (await c.query('SELECT name, sort_order, active FROM categories WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!old) throw notFound();
      const now = { name: b.name ?? old.name as string, sortOrder: b.sortOrder ?? old.sort_order as number, active: b.active ?? old.active as boolean };
      const fields = changed({ name: old.name, sortOrder: old.sort_order, active: old.active }, now);
      if (fields.length) {
        try {
          await c.query('UPDATE categories SET name = $2, sort_order = $3, active = $4 WHERE id = $1', [id, now.name, now.sortOrder, now.active]);
        } catch (e) {
          if (isUniqueViolation(e)) throw new AppError('CONFLICT', 409, 'Category already exists');
          throw e;
        }
        await this.bump(c);
        await this.audit.record(c, p.tenantId, this.actor(p), 'CATEGORY_UPDATED', 'category', id, cid,
          { name: now.name, fields: fields.join(','), status: now.active ? 'ACTIVE' : 'INACTIVE' });
      }
      return { id, ...now };
    });
  }

  async createVariant(p: TenantAdmin, productId: string, b: VariantCreateRequest, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      if (!(await c.query('SELECT 1 FROM products WHERE id = $1 FOR UPDATE', [productId])).rowCount) throw notFound();
      if ((await c.query('SELECT count(*)::int AS n FROM variants WHERE product_id = $1', [productId])).rows[0].n >= MAX_VARIANTS) {
        throw new AppError('CONFLICT', 409, `A product has at most ${MAX_VARIANTS} variants`);
      }
      try {
        const id = (await c.query('INSERT INTO variants(tenant_id, product_id, sku, barcode, name) VALUES ($1,$2,$3,$4,$5) RETURNING id',
          [p.tenantId, productId, b.sku, b.barcode, b.name])).rows[0].id as string;
        await this.bump(c);
        await this.audit.record(c, p.tenantId, this.actor(p), 'VARIANT_CREATED', 'variant', id, cid, { name: b.name });
        return { id, ...b, active: true };
      } catch (e) {
        if (isUniqueViolation(e)) throw new AppError('CONFLICT', 409, 'SKU or barcode already exists');
        throw e;
      }
    });
  }

  async updateVariant(p: TenantAdmin, id: string, b: VariantUpdateRequest, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      const old = (await c.query('SELECT sku, name, barcode, active FROM variants WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!old) throw notFound();
      const now = {
        name: b.name ?? old.name as string, active: b.active ?? old.active as boolean,
        barcode: b.barcode === undefined ? old.barcode as string | null : b.barcode,
      };
      const fields = changed(old, now);
      if (fields.length) {
        try {
          await c.query('UPDATE variants SET name = $2, barcode = $3, active = $4 WHERE id = $1', [id, now.name, now.barcode, now.active]);
        } catch (e) {
          if (isUniqueViolation(e)) throw new AppError('CONFLICT', 409, 'SKU or barcode already exists');
          throw e;
        }
        await this.bump(c);
        await this.audit.record(c, p.tenantId, this.actor(p), 'VARIANT_UPDATED', 'variant', id, cid,
          { name: now.name, fields: fields.join(','), status: now.active ? 'ACTIVE' : 'INACTIVE' });
      }
      return { id, sku: old.sku as string, ...now };
    });
  }

  async listProducts(p: TenantAdmin) {
    return this.db.tx(this.ctx(p), async c => {
      await applyDuePriceChanges(c, this.audit);
      const products = (await c.query('SELECT * FROM products ORDER BY name LIMIT 2000')).rows;
      const variants = (await c.query('SELECT * FROM variants ORDER BY sku')).rows;
      const prices = (await c.query('SELECT branch_id, variant_id, amount_minor FROM branch_prices')).rows;
      const stock = (await c.query('SELECT branch_id, variant_id, on_hand, reserved FROM stock_positions')).rows;
      const windows = await windowsByProduct(c);
      const images = await imagesByProduct(c);
      const related = await relatedByProduct(c);
      return products.map(pr => ({
        id: pr.id, categoryId: pr.category_id, kind: pr.kind as 'STANDARD' | 'COMBO', name: pr.name, description: pr.description, active: pr.active,
        version: pr.version, updatedAt: iso(pr.updated_at), ...productInfo(pr),
        channels: pr.channels as string[], availability: windows.get(pr.id) ?? [], featured: pr.featured as boolean, image: images.get(pr.id) ?? null, relatedProductIds: related.get(pr.id) ?? [],
        variants: variants.filter(v => v.product_id === pr.id).map(v => ({
          id: v.id, sku: v.sku, barcode: v.barcode, name: v.name, active: v.active,
          prices: prices.filter(x => x.variant_id === v.id).map(x => ({ branchId: x.branch_id, amountMinor: x.amount_minor })),
          stock: stock.filter(x => x.variant_id === v.id).map(x => ({ branchId: x.branch_id, onHand: x.on_hand, reserved: x.reserved })),
        })),
      }));
    });
  }

  async createProduct(p: TenantAdmin, b: ProductCreateRequest, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      if (!(await c.query('SELECT 1 FROM categories WHERE id = $1', [b.categoryId])).rowCount) throw notFound();
      try {
        const pr = (await c.query(
          `INSERT INTO products(tenant_id, category_id, name, description, active, allergens, may_contain, channels, featured, kind, ${NUTRITION_COLUMNS.join(', ')})
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,${NUTRITION_COLUMNS.map((_, i) => '$' + (i + 11)).join(',')}) RETURNING id, version`,
          [p.tenantId, b.categoryId, b.name, b.description, b.active, b.allergens, b.mayContain, b.channels, b.featured, b.kind, ...nutritionValues(b.nutrition)])).rows[0];
        await replaceWindows(c, p.tenantId, pr.id, b.availability);
        const variants = [];
        for (const v of b.variants) {
          const r = (await c.query(
            'INSERT INTO variants(tenant_id, product_id, sku, barcode, name, active) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
            [p.tenantId, pr.id, v.sku, v.barcode, v.name, v.active])).rows[0];
          variants.push({ id: r.id as string, ...v });
        }
        await this.bump(c);
        await this.audit.record(c, p.tenantId, this.actor(p), 'PRODUCT_CREATED', 'product', pr.id, cid, { name: b.name, kind: b.kind });
        return { id: pr.id as string, version: pr.version as number, variants };
      } catch (e) {
        if (isUniqueViolation(e)) throw new AppError('CONFLICT', 409, 'SKU or barcode already exists');
        throw e;
      }
    });
  }

  async updateProduct(p: TenantAdmin, id: string, b: ProductUpdateRequest, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      if (b.categoryId && !(await c.query('SELECT 1 FROM categories WHERE id = $1', [b.categoryId])).rowCount) throw notFound();
      // Info fields are replaced only when present (nutrition: null clears it); the rest keep COALESCE semantics.
      const sets: string[] = [];
      const params: unknown[] = [id, b.expectedVersion, b.categoryId ?? null, b.name ?? null, b.description ?? null, b.active ?? null];
      const set = (col: string, v: unknown) => { params.push(v); sets.push(`${col} = $${params.length}`); };
      if (b.allergens !== undefined) set('allergens', b.allergens);
      if (b.mayContain !== undefined) set('may_contain', b.mayContain);
      if (b.nutrition !== undefined) nutritionValues(b.nutrition).forEach((v, i) => set(NUTRITION_COLUMNS[i]!, v));
      if (b.channels !== undefined) set('channels', b.channels);
      if (b.featured !== undefined) set('featured', b.featured);
      // Locked: the old name decides whether the single variant follows the new one.
      const old = (await c.query('SELECT name FROM products WHERE id = $1 FOR UPDATE', [id])).rows[0];
      let r;
      try {
        r = (await c.query(
          `UPDATE products SET category_id = COALESCE($3, category_id), name = COALESCE($4, name),
             description = COALESCE($5, description), active = COALESCE($6, active), ${sets.map(x => x + ', ').join('')}
             version = version + 1, updated_at = now()
           WHERE id = $1 AND version = $2 RETURNING id, version`, params)).rows[0];
      } catch (e) {
        // e.g. only one list sent and it overlaps the stored other list
        if (isCheckViolation(e)) throw new AppError('VALIDATION_FAILED', 400, 'An allergen cannot be both "contains" and "may contain"');
        throw e;
      }
      if (!r) {
        if ((await c.query('SELECT 1 FROM products WHERE id = $1', [id])).rowCount) throw new AppError('VERSION_CONFLICT', 409);
        throw notFound();
      }
      if (b.name !== undefined && b.name !== old.name) {
        // A product without variations has one variant that carries its name.
        await c.query(
          'UPDATE variants SET name = $2 WHERE product_id = $1 AND name = $3 AND (SELECT count(*) FROM variants WHERE product_id = $1) = 1', [id, b.name, old.name]);
      }
      if (b.availability !== undefined) await replaceWindows(c, p.tenantId, id, b.availability);
      if (b.relatedProductIds !== undefined) {
        if (b.relatedProductIds.includes(id)) throw new AppError('VALIDATION_FAILED', 400, 'A product cannot be related to itself');
        const found = (await c.query('SELECT 1 FROM products WHERE id = ANY($1::uuid[])', [b.relatedProductIds])).rowCount;
        if (found !== b.relatedProductIds.length) throw notFound();
        await c.query('DELETE FROM product_relations WHERE product_id = $1', [id]);
        await c.query(
          `INSERT INTO product_relations(tenant_id, product_id, related_product_id, position)
           SELECT $1, $2, x.id, x.n - 1 FROM unnest($3::uuid[]) WITH ORDINALITY AS x(id, n)`, [p.tenantId, id, b.relatedProductIds]);
      }
      await this.bump(c);
      const basics = (['name', 'description', 'categoryId', 'active', 'relatedProductIds'] as const).filter(k => b[k] !== undefined);
      const infoChanged = (['allergens', 'mayContain', 'nutrition'] as const).filter(k => b[k] !== undefined);
      await this.audit.record(c, p.tenantId, this.actor(p), 'PRODUCT_UPDATED', 'product', id, cid, {
        version: r.version, ...(basics.length ? { fields: basics.join(',') } : {}), ...(b.name !== undefined ? { name: b.name } : {}),
        ...(b.active !== undefined ? { status: b.active ? 'ACTIVE' : 'INACTIVE' } : {}),
        ...(infoChanged.length ? { consumerInfoChanged: infoChanged } : {}),
        ...(b.channels !== undefined ? { channels: b.channels } : {}),
        ...(b.featured !== undefined ? { featured: b.featured } : {}),
        ...(b.availability !== undefined ? { availability: b.availability } : {}),
      });
      return { id, version: r.version };
    });
  }

  private async ensurePosition(c: Client, tenantId: string, branchId: string, variantId: string) {
    const ok = (await c.query('SELECT 1 FROM branches WHERE id = $1', [branchId])).rowCount
      && (await c.query('SELECT 1 FROM variants WHERE id = $1', [variantId])).rowCount;
    if (!ok) throw notFound();
    await c.query(
      `INSERT INTO stock_positions(tenant_id, branch_id, variant_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
      [tenantId, branchId, variantId]);
  }

  // ---------- promotions (PRICE-002, KUI-007) ----------
  /** Not ended, or ended/cancelled in the last 30 days (history for the panel). */
  async listPromotions(p: TenantAdmin, branchId?: string) {
    return this.db.tx(this.ctx(p), async c => {
      const rows = (await c.query(
        `SELECT pp.*, bp.amount_minor AS regular_minor,
           (NOT EXISTS (SELECT 1 FROM price_promotion_windows pw WHERE pw.promotion_id = pp.id)
            OR EXISTS (
              SELECT 1 FROM price_promotion_windows pw
              CROSS JOIN (SELECT now() AT TIME ZONE b.timezone AS lt FROM branches b WHERE b.id = pp.branch_id) l
              WHERE pw.promotion_id = pp.id AND pw.weekday = EXTRACT(DOW FROM l.lt)
                AND EXTRACT(HOUR FROM l.lt) * 60 + EXTRACT(MINUTE FROM l.lt) >= pw.start_minute
                AND EXTRACT(HOUR FROM l.lt) * 60 + EXTRACT(MINUTE FROM l.lt) < pw.end_minute)) AS in_hours
         FROM price_promotions pp
         LEFT JOIN branch_prices bp ON bp.tenant_id = pp.tenant_id AND bp.branch_id = pp.branch_id AND bp.variant_id = pp.variant_id
         WHERE COALESCE(pp.cancelled_at, pp.ends_at) > now() - interval '30 days' AND ($1::uuid IS NULL OR pp.branch_id = $1)
         ORDER BY pp.starts_at DESC LIMIT 500`, [branchId ?? null])).rows;
      const hours = await promotionHours(c, rows.map(r => r.id));
      return rows.map(r => promotionView(r, hours.get(r.id) ?? []));
    });
  }

  /**
   * A promotion needs a regular price at the branch, must be below it, may not end in the past and may not overlap
   * another live promotion of the same variant at the same branch. The branch price row is locked so two concurrent
   * creations cannot both pass the overlap check.
   */
  async createPromotion(p: TenantAdmin, b: PromotionCreateRequest, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      await applyDuePriceChanges(c, this.audit, b.branchId);
      const base = (await c.query(
        'SELECT amount_minor FROM branch_prices WHERE branch_id = $1 AND variant_id = $2 FOR UPDATE', [b.branchId, b.variantId])).rows[0];
      if (!base) throw new AppError('VALIDATION_FAILED', 400, 'The variant has no price at this branch');
      if (b.amountMinor >= base.amount_minor) throw new AppError('VALIDATION_FAILED', 400, 'A promotional price must be below the regular price');
      if (Date.parse(b.endsAt) <= Date.now()) throw new AppError('VALIDATION_FAILED', 400, 'The promotion would already be over');
      const overlap = (await c.query(
        `SELECT 1 FROM price_promotions WHERE branch_id = $1 AND variant_id = $2 AND cancelled_at IS NULL
           AND starts_at < $4 AND ends_at > $3 LIMIT 1`, [b.branchId, b.variantId, b.startsAt, b.endsAt])).rows[0];
      if (overlap) throw new AppError('CONFLICT', 409, 'Another promotion for this item overlaps this period');
      const r = (await c.query(
        `INSERT INTO price_promotions(tenant_id, branch_id, variant_id, amount_minor, label, starts_at, ends_at, created_by_user_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [p.tenantId, b.branchId, b.variantId, b.amountMinor, b.label, b.startsAt, b.endsAt, p.userId])).rows[0];
      for (const w of b.hours) {
        await c.query('INSERT INTO price_promotion_windows(tenant_id, promotion_id, weekday, start_minute, end_minute) VALUES ($1,$2,$3,$4,$5)',
          [p.tenantId, r.id, w.weekday, w.startMinute, w.endMinute]);
      }
      await this.bump(c, b.branchId);
      await this.audit.record(c, p.tenantId, this.actor(p), 'PROMOTION_CREATED', 'price_promotion', r.id, cid, {
        branchId: b.branchId, variantId: b.variantId, amountMinor: b.amountMinor, regularMinor: base.amount_minor,
        startsAt: b.startsAt, endsAt: b.endsAt, ...(b.hours.length ? { hours: hoursText(b.hours) } : {}),
      });
      return promotionView({ ...r, regular_minor: base.amount_minor }, b.hours);
    });
  }

  /** Ends a promotion now. Idempotent for an already cancelled one; an ended one cannot be cancelled. */
  async cancelPromotion(p: TenantAdmin, id: string, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      const cur = (await c.query('SELECT * FROM price_promotions WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!cur) throw notFound();
      const hours = (await promotionHours(c, [id])).get(id) ?? [];
      if (cur.cancelled_at) return promotionView(cur, hours);
      if ((cur.ends_at as Date).getTime() <= Date.now()) throw new AppError('CONFLICT', 409, 'The promotion has already ended');
      const r = (await c.query('UPDATE price_promotions SET cancelled_at = now() WHERE id = $1 RETURNING *', [id])).rows[0];
      await this.bump(c, cur.branch_id);
      await this.audit.record(c, p.tenantId, this.actor(p), 'PROMOTION_CANCELLED', 'price_promotion', id, cid, { branchId: cur.branch_id, variantId: cur.variant_id });
      return promotionView(r, hours);
    });
  }

  // ---------- modifiers (KSEL-004) ----------
  async listModifiers(p: TenantAdmin, productId: string) {
    return this.db.tx(this.ctx(p), async c => {
      if (!(await c.query('SELECT 1 FROM products WHERE id = $1', [productId])).rowCount) throw notFound();
      const groups = (await c.query('SELECT * FROM modifier_groups WHERE product_id = $1 ORDER BY sort_order, name', [productId])).rows;
      const options = (await c.query(
        'SELECT m.* FROM modifiers m JOIN modifier_groups g ON g.tenant_id = m.tenant_id AND g.id = m.group_id WHERE g.product_id = $1 ORDER BY m.sort_order, m.name',
        [productId])).rows;
      return groups.map(g => ({
        id: g.id, name: g.name, minSelect: g.min_select, maxSelect: g.max_select, sortOrder: g.sort_order, active: g.active,
        options: options.filter(o => o.group_id === g.id)
          .map(o => ({ id: o.id, name: o.name, priceMinor: o.price_minor, sortOrder: o.sort_order, active: o.active, componentVariantId: o.component_variant_id ?? null })),
      }));
    });
  }

  async createModifierGroup(p: TenantAdmin, b: ModifierGroupCreateRequest, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      if (!(await c.query('SELECT 1 FROM products WHERE id = $1', [b.productId])).rowCount) throw notFound();
      const count = Number((await c.query('SELECT count(*) FROM modifier_groups WHERE product_id = $1 AND active', [b.productId])).rows[0].count);
      if (count >= 10) throw new AppError('VALIDATION_FAILED', 400, 'A product has at most 10 active option groups');
      try {
        const r = (await c.query(
          `INSERT INTO modifier_groups(tenant_id, product_id, name, min_select, max_select, sort_order) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
          [p.tenantId, b.productId, b.name, b.minSelect, b.maxSelect, b.sortOrder])).rows[0];
        await this.bump(c);
        await this.audit.record(c, p.tenantId, this.actor(p), 'MODIFIER_GROUP_CREATED', 'modifier_group', r.id, cid, { name: b.name });
        return { id: r.id as string, ...b, active: true, options: [] };
      } catch (e) {
        if (isUniqueViolation(e)) throw new AppError('CONFLICT', 409, 'This product already has a group with that name');
        throw e;
      }
    });
  }

  async createModifier(p: TenantAdmin, b: ModifierCreateRequest, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      const group = (await c.query(
        'SELECT pr.kind FROM modifier_groups g JOIN products pr ON pr.tenant_id = g.tenant_id AND pr.id = g.product_id WHERE g.id = $1',
        [b.groupId])).rows[0];
      if (!group) throw notFound();
      // KSEL-006: components only on combos, and only regular items (no combo inside a combo).
      if (b.componentVariantId) {
        if (group.kind !== 'COMBO') throw new AppError('CONFLICT', 409, 'Only combos have component choices');
        const comp = (await c.query(
          'SELECT pr.kind FROM variants v JOIN products pr ON pr.tenant_id = v.tenant_id AND pr.id = v.product_id WHERE v.id = $1',
          [b.componentVariantId])).rows[0];
        if (!comp) throw notFound();
        if (comp.kind === 'COMBO') throw new AppError('CONFLICT', 409, 'A combo cannot be a component of another combo');
      }
      const count = Number((await c.query('SELECT count(*) FROM modifiers WHERE group_id = $1 AND active', [b.groupId])).rows[0].count);
      if (count >= 30) throw new AppError('VALIDATION_FAILED', 400, 'A group has at most 30 active options');
      try {
        const r = (await c.query(
          `INSERT INTO modifiers(tenant_id, group_id, name, price_minor, sort_order, component_variant_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
          [p.tenantId, b.groupId, b.name, b.priceMinor, b.sortOrder, b.componentVariantId])).rows[0];
        await this.bump(c);
        await this.audit.record(c, p.tenantId, this.actor(p), 'MODIFIER_CREATED', 'modifier', r.id, cid, { name: b.name, amountMinor: b.priceMinor, componentVariantId: b.componentVariantId });
        return { id: r.id as string, ...b, active: true };
      } catch (e) {
        if (isUniqueViolation(e)) throw new AppError('CONFLICT', 409, 'This group already has an option with that name');
        throw e;
      }
    });
  }

  /** Groups and options are never deleted: orders keep their names in the snapshot and the audit keeps the history. */
  async setModifierActive(p: TenantAdmin, kind: 'group' | 'option', id: string, active: boolean, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      const table = kind === 'group' ? 'modifier_groups' : 'modifiers';
      const r = (await c.query(`UPDATE ${table} SET active = $2 WHERE id = $1 RETURNING id`, [id, active])).rows[0];
      if (!r) throw notFound();
      await this.bump(c);
      await this.audit.record(c, p.tenantId, this.actor(p), active ? 'MODIFIER_ENABLED' : 'MODIFIER_DISABLED', kind === 'group' ? 'modifier_group' : 'modifier', id, cid);
      return { id, active };
    });
  }

  // ---------- quantity discounts (PRICE-003) ----------
  async listQuantityDiscounts(p: TenantAdmin, productId: string) {
    return this.db.tx(this.ctx(p), async c => {
      if (!(await c.query('SELECT 1 FROM products WHERE id = $1', [productId])).rowCount) throw notFound();
      return (await c.query('SELECT * FROM quantity_discounts WHERE product_id = $1 ORDER BY active DESC, min_quantity, created_at DESC', [productId])).rows
        .map(r => ({ id: r.id, minQuantity: r.min_quantity, percentBp: r.percent_bp, active: r.active, createdAt: (r.created_at as Date).toISOString() }));
    });
  }

  /**
   * Tiers are progressive: a larger minimum must give a larger percent. The product row is locked so that two
   * concurrent creations cannot both pass that check.
   */
  async createQuantityDiscount(p: TenantAdmin, b: QuantityDiscountCreateRequest, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      if (!(await c.query('SELECT 1 FROM products WHERE id = $1 FOR UPDATE', [b.productId])).rowCount) throw notFound();
      if ((await c.query('SELECT 1 FROM multibuy_offers WHERE product_id = $1 AND active', [b.productId])).rowCount) {
        throw new AppError('CONFLICT', 409, 'This product has an active "buy X, pay Y" offer; disable it first');
      }
      const tiers = (await c.query('SELECT min_quantity, percent_bp FROM quantity_discounts WHERE product_id = $1 AND active', [b.productId])).rows;
      if (tiers.some(t => t.min_quantity === b.minQuantity)) throw new AppError('CONFLICT', 409, 'This product already has a tier for that quantity');
      if (tiers.length >= 5) throw new AppError('VALIDATION_FAILED', 400, 'A product has at most 5 active tiers');
      if (tiers.some(t => (t.min_quantity < b.minQuantity && t.percent_bp >= b.percentBp) || (t.min_quantity > b.minQuantity && t.percent_bp <= b.percentBp))) {
        throw new AppError('VALIDATION_FAILED', 400, 'Tiers must be progressive: a larger quantity needs a larger percent');
      }
      const r = (await c.query(
        'INSERT INTO quantity_discounts(tenant_id, product_id, min_quantity, percent_bp) VALUES ($1,$2,$3,$4) RETURNING id, created_at',
        [p.tenantId, b.productId, b.minQuantity, b.percentBp])).rows[0];
      await this.bump(c);
      await this.audit.record(c, p.tenantId, this.actor(p), 'QUANTITY_DISCOUNT_CREATED', 'quantity_discount', r.id, cid, { minQuantity: b.minQuantity, percentBp: b.percentBp });
      return { id: r.id as string, minQuantity: b.minQuantity, percentBp: b.percentBp, active: true, createdAt: (r.created_at as Date).toISOString() };
    });
  }

  // ---------- "leve X, pague Y" (PRICE-006) ----------
  async listMultibuyOffers(p: TenantAdmin, productId: string) {
    return this.db.tx(this.ctx(p), async c => {
      if (!(await c.query('SELECT 1 FROM products WHERE id = $1', [productId])).rowCount) throw notFound();
      return (await c.query('SELECT * FROM multibuy_offers WHERE product_id = $1 ORDER BY active DESC, created_at DESC', [productId])).rows
        .map(r => ({ id: r.id, buyQuantity: r.buy_quantity, payQuantity: r.pay_quantity, active: r.active, createdAt: (r.created_at as Date).toISOString() }));
    });
  }

  /**
   * One active offer per product, never together with quantity tiers. The product row is locked (as for tiers), so a
   * concurrent tier or offer creation cannot slip past these checks; the partial unique index is the last line.
   */
  async createMultibuyOffer(p: TenantAdmin, b: MultibuyOfferCreateRequest, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      if (!(await c.query('SELECT 1 FROM products WHERE id = $1 FOR UPDATE', [b.productId])).rowCount) throw notFound();
      if ((await c.query('SELECT 1 FROM quantity_discounts WHERE product_id = $1 AND active', [b.productId])).rowCount) {
        throw new AppError('CONFLICT', 409, 'This product has active quantity discount tiers; disable them first');
      }
      if ((await c.query('SELECT 1 FROM multibuy_offers WHERE product_id = $1 AND active', [b.productId])).rowCount) {
        throw new AppError('CONFLICT', 409, 'This product already has an active offer');
      }
      let r;
      try {
        r = (await c.query(
          'INSERT INTO multibuy_offers(tenant_id, product_id, buy_quantity, pay_quantity) VALUES ($1,$2,$3,$4) RETURNING id, created_at',
          [p.tenantId, b.productId, b.buyQuantity, b.payQuantity])).rows[0];
      } catch (e) {
        if (isUniqueViolation(e, 'multibuy_offers_active_ux')) throw new AppError('CONFLICT', 409, 'This product already has an active offer');
        throw e;
      }
      await this.bump(c);
      await this.audit.record(c, p.tenantId, this.actor(p), 'MULTIBUY_OFFER_CREATED', 'multibuy_offer', r.id, cid, { buyQuantity: b.buyQuantity, payQuantity: b.payQuantity });
      return { id: r.id as string, buyQuantity: b.buyQuantity, payQuantity: b.payQuantity, active: true, createdAt: (r.created_at as Date).toISOString() };
    });
  }

  async disableMultibuyOffer(p: TenantAdmin, id: string, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      const r = (await c.query('UPDATE multibuy_offers SET active = false WHERE id = $1 AND active RETURNING buy_quantity, pay_quantity', [id])).rows[0];
      if (!r) throw notFound();
      await this.bump(c);
      await this.audit.record(c, p.tenantId, this.actor(p), 'MULTIBUY_OFFER_DISABLED', 'multibuy_offer', id, cid, { buyQuantity: r.buy_quantity, payQuantity: r.pay_quantity });
      return { id, active: false };
    });
  }

  async disableQuantityDiscount(p: TenantAdmin, id: string, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      const r = (await c.query('UPDATE quantity_discounts SET active = false WHERE id = $1 AND active RETURNING min_quantity, percent_bp', [id])).rows[0];
      if (!r) throw notFound();
      await this.bump(c);
      await this.audit.record(c, p.tenantId, this.actor(p), 'QUANTITY_DISCOUNT_DISABLED', 'quantity_discount', id, cid, { minQuantity: r.min_quantity, percentBp: r.percent_bp });
      return { id, active: false };
    });
  }

  // ---------- scheduled regular-price changes (PRICE-002) ----------
  async listPriceChanges(p: TenantAdmin, branchId?: string) {
    return this.db.tx(this.ctx(p), async c => {
      await applyDuePriceChanges(c, this.audit);
      return (await c.query(
        `SELECT pc.*, bp.amount_minor AS current_minor FROM price_changes pc
         LEFT JOIN branch_prices bp ON bp.tenant_id = pc.tenant_id AND bp.branch_id = pc.branch_id AND bp.variant_id = pc.variant_id
         WHERE ((pc.applied_at IS NULL AND pc.cancelled_at IS NULL) OR COALESCE(pc.applied_at, pc.cancelled_at) > now() - interval '30 days')
           AND ($1::uuid IS NULL OR pc.branch_id = $1)
         ORDER BY pc.effective_at DESC LIMIT 500`, [branchId ?? null])).rows.map(priceChangeView);
    });
  }

  /**
   * Schedules a new regular price for one variant at one branch. The item must already have a price there; the moment
   * must be in the future (database clock) and at most 366 days ahead. One live change per item, branch and instant.
   */
  async createPriceChange(p: TenantAdmin, b: PriceChangeCreateRequest, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      await applyDuePriceChanges(c, this.audit, b.branchId);
      const cur = (await c.query(
        'SELECT amount_minor FROM branch_prices WHERE branch_id = $1 AND variant_id = $2 FOR UPDATE', [b.branchId, b.variantId])).rows[0];
      if (!cur) throw new AppError('VALIDATION_FAILED', 400, 'The variant has no price at this branch');
      const when = (await c.query(
        `SELECT $1::timestamptz <= now() AS past, $1::timestamptz > now() + interval '366 days' AS far`, [b.effectiveAt])).rows[0];
      if (when.past) throw new AppError('VALIDATION_FAILED', 400, 'The change must be scheduled in the future');
      if (when.far) throw new AppError('VALIDATION_FAILED', 400, 'A change can be scheduled at most 366 days ahead');
      try {
        const r = (await c.query(
          `INSERT INTO price_changes(tenant_id, branch_id, variant_id, amount_minor, effective_at, created_by_user_id)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [p.tenantId, b.branchId, b.variantId, b.amountMinor, b.effectiveAt, p.userId])).rows[0];
        await this.audit.record(c, p.tenantId, this.actor(p), 'PRICE_CHANGE_SCHEDULED', 'price_change', r.id, cid, {
          branchId: b.branchId, variantId: b.variantId, amountMinor: b.amountMinor, regularMinor: cur.amount_minor, effectiveAt: b.effectiveAt,
        });
        return priceChangeView({ ...r, current_minor: cur.amount_minor });
      } catch (e) {
        if (isUniqueViolation(e)) throw new AppError('CONFLICT', 409, 'Another change for this item is already scheduled at that time');
        throw e;
      }
    });
  }

  /** Cancels a pending change. Idempotent for a cancelled one; a change that is already due is applied, not cancelled. */
  async cancelPriceChange(p: TenantAdmin, id: string, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      await applyDuePriceChanges(c, this.audit);
      const cur = (await c.query('SELECT * FROM price_changes WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!cur) throw notFound();
      if (cur.cancelled_at) return priceChangeView(cur);
      if (cur.applied_at) throw new AppError('CONFLICT', 409, 'The change has already been applied');
      const r = (await c.query('UPDATE price_changes SET cancelled_at = now() WHERE id = $1 RETURNING *', [id])).rows[0];
      await this.audit.record(c, p.tenantId, this.actor(p), 'PRICE_CHANGE_CANCELLED', 'price_change', id, cid,
        { branchId: cur.branch_id, variantId: cur.variant_id, amountMinor: cur.amount_minor });
      return priceChangeView(r);
    });
  }

  /** Price changes never affect existing orders: items keep their own snapshot. */
  async setPrice(p: TenantAdmin, b: PriceSetRequest, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      await applyDuePriceChanges(c, this.audit, b.branchId);
      await this.ensurePosition(c, p.tenantId, b.branchId, b.variantId);
      await c.query(
        `INSERT INTO branch_prices(tenant_id, branch_id, variant_id, amount_minor, updated_by) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (tenant_id, branch_id, variant_id) DO UPDATE SET amount_minor = EXCLUDED.amount_minor, updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [p.tenantId, b.branchId, b.variantId, b.amountMinor, p.userId]);
      await this.bump(c, b.branchId);
      await this.audit.record(c, p.tenantId, this.actor(p), 'PRICE_SET', 'variant', b.variantId, cid, { branchId: b.branchId, amountMinor: b.amountMinor });
      return { ok: true };
    });
  }

  async adjustStock(p: TenantAdmin, b: StockAdjustRequest, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      const kind = (await c.query(
        'SELECT pr.kind FROM variants v JOIN products pr ON pr.tenant_id = v.tenant_id AND pr.id = v.product_id WHERE v.id = $1', [b.variantId])).rows[0]?.kind;
      if (kind === 'COMBO') throw new AppError('CONFLICT', 409, 'A combo has no stock of its own: adjust its components');
      await this.ensurePosition(c, p.tenantId, b.branchId, b.variantId);
      try {
        const r = (await c.query(
          `UPDATE stock_positions SET on_hand = on_hand + $3, updated_at = now() WHERE branch_id = $1 AND variant_id = $2 RETURNING on_hand, reserved`,
          [b.branchId, b.variantId, b.delta])).rows[0];
        await c.query(
          `INSERT INTO stock_movements(tenant_id, branch_id, variant_id, kind, quantity, reason, actor_type, actor_id)
           VALUES ($1,$2,$3,'ADJUSTMENT',$4,$5,'USER',$6)`, [p.tenantId, b.branchId, b.variantId, b.delta, b.reason, p.userId]);
        await this.audit.record(c, p.tenantId, this.actor(p), 'STOCK_ADJUSTED', 'variant', b.variantId, cid, { branchId: b.branchId, delta: b.delta, reason: b.reason });
        return { onHand: r.on_hand as number, reserved: r.reserved as number };
      } catch (e) {
        if (isCheckViolation(e)) throw new AppError('INSUFFICIENT_STOCK', 409, 'Adjustment would make stock negative or below reserved quantity');
        throw e;
      }
    });
  }

  // ---------- device snapshot ----------
  async snapshot(p: DevicePrincipal) {
    const payload = await this.db.tx({ tenantId: p.tenantId }, async c => {
      await applyDuePriceChanges(c, this.audit, p.branchId);
      const version = (await c.query('SELECT version FROM catalog_versions WHERE branch_id = $1', [p.branchId])).rows[0]?.version ?? 0;
      const categories = (await c.query('SELECT id, name, sort_order FROM categories WHERE active ORDER BY sort_order, name')).rows;
      const rows = (await c.query(
        `SELECT pr.id AS product_id, pr.category_id, pr.name AS product_name, pr.description, pr.allergens, pr.may_contain, pr.featured, pr.kind,
                ${NUTRITION_COLUMNS.map(col => 'pr.' + col).join(', ')},
                v.id, v.sku, v.barcode, v.name, bp.amount_minor, COALESCE(sp.on_hand - sp.reserved, 0) AS available
         FROM products pr
         JOIN categories cat ON cat.tenant_id = pr.tenant_id AND cat.id = pr.category_id AND cat.active
         JOIN variants v ON v.tenant_id = pr.tenant_id AND v.product_id = pr.id AND v.active
         JOIN branch_prices bp ON bp.tenant_id = v.tenant_id AND bp.variant_id = v.id AND bp.branch_id = $1
         LEFT JOIN stock_positions sp ON sp.tenant_id = v.tenant_id AND sp.variant_id = v.id AND sp.branch_id = $1
         WHERE pr.active AND $2 = ANY(pr.channels) ORDER BY pr.name, v.sku`, [p.branchId, p.mode])).rows;
      // CAT-011: a device only receives products of its channel; time windows travel with the product.
      const windows = await windowsByProduct(c);
      const timezone = (await c.query('SELECT timezone FROM branches WHERE id = $1', [p.branchId])).rows[0].timezone as string;
      // PRICE-002: promotions not yet ended at this branch; terminals choose the active one for display only.
      const promos = new Map<string, { priceMinor: number; label: string; startsAt: string; endsAt: string; hours: AvailabilityWindow[] }[]>();
      const promoRows = (await c.query(
        `SELECT id, variant_id, amount_minor, label, starts_at, ends_at FROM price_promotions
         WHERE branch_id = $1 AND cancelled_at IS NULL AND ends_at > now() ORDER BY starts_at`, [p.branchId])).rows;
      const promoHours = await promotionHours(c, promoRows.map(x => x.id));
      for (const x of promoRows) {
        const list = promos.get(x.variant_id) ?? [];
        list.push({ priceMinor: x.amount_minor, label: x.label, startsAt: iso(x.starts_at), endsAt: iso(x.ends_at), hours: promoHours.get(x.id) ?? [] });
        promos.set(x.variant_id, list);
      }
      const products = new Map<string, { id: string; categoryId: string; kind: 'STANDARD' | 'COMBO'; name: string; description: string; availability: AvailabilityWindow[]; featured: boolean; modifierGroups: unknown[]; quantityDiscounts: unknown[]; multibuy: { buyQuantity: number; payQuantity: number } | null; image: { sha256: string; width: number; height: number } | null; relatedProductIds: string[]; variants: unknown[] } & ReturnType<typeof productInfo>>();
      const modGroups = await activeModifierGroups(c, p.branchId);
      const qtyDiscounts = await activeQuantityDiscounts(c);
      const multibuy = await activeMultibuyOffers(c);
      const images = await imagesByProduct(c);
      const related = await relatedByProduct(c);
      // A required group with no offered option (all deactivated) makes the product unorderable: shown as sold out.
      const blocked = new Set((await c.query(
        `SELECT DISTINCT g.product_id FROM modifier_groups g
         WHERE g.active AND g.min_select > 0 AND NOT EXISTS (
           SELECT 1 FROM modifiers m
           LEFT JOIN variants cv ON cv.tenant_id = m.tenant_id AND cv.id = m.component_variant_id
           LEFT JOIN products cp ON cp.tenant_id = cv.tenant_id AND cp.id = cv.product_id
           WHERE m.tenant_id = g.tenant_id AND m.group_id = g.id AND m.active
             AND (m.component_variant_id IS NULL OR (cv.active AND cp.active)))`)).rows.map(x => x.product_id as string));
      for (const r of rows) {
        let pr = products.get(r.product_id);
        if (!pr) {
          pr = { id: r.product_id, categoryId: r.category_id, kind: r.kind, name: r.product_name, description: r.description, ...productInfo(r), availability: windows.get(r.product_id) ?? [], featured: r.featured,
            modifierGroups: (modGroups.get(r.product_id) ?? []).slice(0, 10),
            quantityDiscounts: (qtyDiscounts.get(r.product_id) ?? []).slice(0, 5), multibuy: multibuy.get(r.product_id) ?? null,
            image: images.get(r.product_id) ?? null, relatedProductIds: related.get(r.product_id) ?? [], variants: [] };
          products.set(r.product_id, pr);
        }
        pr.variants.push({
          id: r.id, sku: r.sku, barcode: r.barcode, name: r.name, priceMinor: r.amount_minor,
          available: blocked.has(r.product_id) ? 0 : r.kind === 'COMBO' ? comboAvailable(modGroups.get(r.product_id) ?? []) : Number(r.available),
          promotions: (promos.get(r.id) ?? []).filter(x => x.priceMinor < r.amount_minor).slice(0, 10),
        });
      }
      // KUI-008: a suggestion this device cannot sell (channel, price, inactive) never reaches it.
      for (const pr of products.values()) pr.relatedProductIds = pr.relatedProductIds.filter(x => products.has(x));
      // KUI-007: aggregated paid units only (no customer data), restricted to products this device can see.
      const best = (await c.query(
        `SELECT v.product_id, SUM(oi.quantity)::int AS units
         FROM order_items oi
         JOIN orders o ON o.tenant_id = oi.tenant_id AND o.id = oi.order_id
         JOIN variants v ON v.tenant_id = oi.tenant_id AND v.id = oi.variant_id
         WHERE o.branch_id = $1 AND o.status = 'PAID' AND o.created_at > now() - make_interval(days => $2)
         GROUP BY v.product_id HAVING SUM(oi.quantity) >= $3
         ORDER BY units DESC, v.product_id`, [p.branchId, BEST_SELLER_DAYS, BEST_SELLER_MIN_UNITS])).rows;
      const bestSellers = best.map(r => r.product_id as string).filter(id => products.has(id)).slice(0, BEST_SELLER_MAX);
      return {
        tenantId: p.tenantId, branchId: p.branchId, version: Number(version), issuedAt: new Date().toISOString(), timezone,
        categories: categories.map(x => ({ id: x.id, name: x.name, sortOrder: x.sort_order })),
        products: [...products.values()],
        bestSellers,
      };
    });
    const json = JSON.stringify(payload);
    return { payload: json, signature: this.signer.sign(json), keyId: this.signer.keyId };
  }
}
