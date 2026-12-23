import { Injectable } from '@nestjs/common';
import type { CatalogImportIssue, CatalogImportReport, CatalogImportRequest } from '@adapter/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { TenantAdmin } from '../auth/principal.js';
import { AppError, notFound } from '../common/errors.js';
import { Db, isUniqueViolation, type Client } from '../db/db.js';
import { EXPORT_COLUMNS, parseImport, priceCell, writeCsv, type ImportRow } from './catalog-csv.js';
import { applyDuePriceChanges } from './price-changes.js';

/** Same ceiling as the product list of the panel. */
const MAX_PRODUCTS = 2000;
const MAX_ISSUES = 200;
const norm = (s: string) => s.trim().toLocaleLowerCase('pt-BR');

interface Existing {
  id: string; product_id: string; sku: string; barcode: string | null; vname: string; name: string; description: string;
  active: boolean; category: string; siblings: number; amount_minor: number | null;
}
type Change = CatalogImportReport['changes'][number];
interface Planned { row: ImportRow; existing: Existing | null; change: Change }

/**
 * CAT-004: batch import/export of catalog items, keyed by SKU, for one branch's prices.
 * The preview and the real import run the same plan; the import re-validates everything and is all-or-nothing.
 */
@Injectable()
export class CatalogImportService {
  constructor(private readonly db: Db, private readonly audit: AuditService) {}

  private ctx(p: TenantAdmin) { return { tenantId: p.tenantId, userId: p.userId }; }

  async run(p: TenantAdmin, b: CatalogImportRequest, cid: string): Promise<CatalogImportReport> {
    const parsed = parseImport(b.csv);
    try {
      return await this.db.tx(this.ctx(p), async c => {
        if (!(await c.query('SELECT 1 FROM branches WHERE id = $1', [b.branchId])).rowCount) throw notFound();
        // One import at a time per company, so two files cannot interleave.
        if (!b.dryRun) await c.query(`SELECT pg_advisory_xact_lock(hashtext('catalog-import'), hashtext($1))`, [p.tenantId]);
        await applyDuePriceChanges(c, this.audit, b.branchId);
        const plan = await this.plan(c, b.branchId, parsed.rows, !b.dryRun);
        const errors = [...parsed.errors, ...plan.errors].sort((x, y) => x.line - y.line);
        const count = (a: Change['action']) => plan.items.filter(i => i.change.action === a).length;
        const report: CatalogImportReport = {
          applied: false, totalRows: parsed.totalRows, created: count('CREATE'), updated: count('UPDATE'), unchanged: count('UNCHANGED'),
          newCategories: plan.newCategories, errorCount: errors.length, errors: errors.slice(0, MAX_ISSUES),
          warnings: plan.warnings.slice(0, MAX_ISSUES), changes: plan.items.map(i => i.change),
        };
        if (b.dryRun || errors.length) return report;
        await this.apply(c, p, b.branchId, plan, cid);
        await this.audit.record(c, p.tenantId, { type: 'USER', id: p.userId }, 'CATALOG_IMPORTED', 'branch', b.branchId, cid,
          { branchId: b.branchId, created: report.created, updated: report.updated, unchanged: report.unchanged });
        return { ...report, applied: true };
      });
    } catch (e) {
      // Someone created the same SKU, barcode or category between the check and the write: nothing was imported.
      if (isUniqueViolation(e)) throw new AppError('CONFLICT', 409, 'The catalog changed during the import; nothing was imported');
      throw e;
    }
  }

  private async plan(c: Client, branchId: string, rows: ImportRow[], lock: boolean) {
    const errors: CatalogImportIssue[] = [], warnings: CatalogImportIssue[] = [];
    const items: Planned[] = [];
    const skus = rows.map(r => r.sku);
    if (lock) {
      await c.query('SELECT 1 FROM products WHERE id IN (SELECT product_id FROM variants WHERE sku = ANY($1::text[])) ORDER BY id FOR UPDATE', [skus]);
    }
    const existing = new Map((await c.query(
      `SELECT v.id, v.product_id, v.sku, v.barcode, v.name AS vname, pr.name, pr.description, pr.active, cat.name AS category, bp.amount_minor,
              (SELECT count(*)::int FROM variants s WHERE s.product_id = v.product_id) AS siblings
       FROM variants v
       JOIN products pr ON pr.tenant_id = v.tenant_id AND pr.id = v.product_id
       JOIN categories cat ON cat.tenant_id = pr.tenant_id AND cat.id = pr.category_id
       LEFT JOIN branch_prices bp ON bp.tenant_id = v.tenant_id AND bp.variant_id = v.id AND bp.branch_id = $2
       WHERE v.sku = ANY($1::text[])`, [skus, branchId])).rows.map(r => [r.sku as string, r as Existing]));
    const barcodeOwner = new Map((await c.query('SELECT barcode, sku FROM variants WHERE barcode = ANY($1::text[])',
      [rows.flatMap(r => r.barcode ?? [])])).rows.map(r => [r.barcode as string, r.sku as string]));
    const categories = new Map((await c.query('SELECT id, name FROM categories')).rows.map(r => [norm(r.name), { id: r.id as string, name: r.name as string }]));
    const total = Number((await c.query('SELECT count(*) FROM products')).rows[0].count);
    const newCategories = new Map<string, string>();

    let creating = 0;
    for (const row of rows) {
      const before = errors.length;
      const bad = (column: CatalogImportIssue['column'], code: CatalogImportIssue['code'], value: string | null = null) =>
        errors.push({ line: row.line, column, code, value });
      const e = existing.get(row.sku) ?? null;
      const owner = row.barcode === undefined ? undefined : barcodeOwner.get(row.barcode);
      if (owner !== undefined && owner !== row.sku) bad('codigo_barras', 'BARCODE_IN_USE', owner);

      const fields: Change['fields'] = [];
      if (!e) {
        if (row.name === undefined) bad('nome', 'REQUIRED');
        if (row.category === undefined) bad('categoria', 'REQUIRED');
        if (total + ++creating > MAX_PRODUCTS) bad(null, 'CATALOG_LIMIT', String(MAX_PRODUCTS));
        if (row.priceMinor === undefined) warnings.push({ line: row.line, column: 'preco', code: 'NO_PRICE', value: null });
      } else {
        const own = e.siblings > 1 ? e.vname : e.name;
        if (row.name !== undefined && row.name !== own) fields.push('nome');
        if (row.category !== undefined && norm(row.category) !== norm(e.category)) fields.push('categoria');
        if (row.description !== undefined && row.description !== e.description) fields.push('descricao');
        if (row.active !== undefined && row.active !== e.active) fields.push('ativo');
        if (row.barcode !== undefined && row.barcode !== e.barcode) fields.push('codigo_barras');
        if (row.priceMinor !== undefined && row.priceMinor !== e.amount_minor) fields.push('preco');
        // These belong to the whole product: one line must not change its sibling variants.
        if (e.siblings > 1) for (const f of ['categoria', 'descricao', 'ativo'] as const) if (fields.includes(f)) bad(f, 'SHARED_PRODUCT');
        if (row.initialStock !== undefined) warnings.push({ line: row.line, column: 'estoque_inicial', code: 'STOCK_IGNORED', value: null });
      }
      if (errors.length > before) continue;
      if (row.category !== undefined && !categories.has(norm(row.category)) && !newCategories.has(norm(row.category))) {
        newCategories.set(norm(row.category), row.category);
      }
      items.push({
        row, existing: e,
        change: {
          line: row.line, sku: row.sku, name: row.name ?? (e ? (e.siblings > 1 ? e.vname : e.name) : ''),
          action: !e ? 'CREATE' : fields.length ? 'UPDATE' : 'UNCHANGED', fields,
          previousPriceMinor: e?.amount_minor ?? null, priceMinor: row.priceMinor ?? e?.amount_minor ?? null,
        },
      });
    }
    return { errors, warnings, items, categories, newCategories: [...newCategories.values()] };
  }

  private async apply(c: Client, p: TenantAdmin, branchId: string, plan: Awaited<ReturnType<CatalogImportService['plan']>>, cid: string) {
    const actor = { type: 'USER' as const, id: p.userId };
    const log = (action: string, type: string, id: string, detail: Record<string, unknown>) =>
      this.audit.record(c, p.tenantId, actor, action, type, id, cid, detail);
    const categoryId = new Map([...plan.categories].map(([k, v]) => [k, v.id]));
    for (const name of plan.newCategories) {
      const id = (await c.query('INSERT INTO categories(tenant_id, name) VALUES ($1,$2) RETURNING id', [p.tenantId, name])).rows[0].id as string;
      categoryId.set(norm(name), id);
      await log('CATEGORY_CREATED', 'category', id, { name });
    }
    let touched = plan.newCategories.length > 0;
    for (const { row, existing: e, change } of plan.items) {
      if (change.action === 'UNCHANGED') continue;
      touched = true;
      let variantId: string;
      if (!e) {
        const productId = (await c.query('INSERT INTO products(tenant_id, category_id, name, description, active) VALUES ($1,$2,$3,$4,$5) RETURNING id',
          [p.tenantId, categoryId.get(norm(row.category!)), row.name, row.description ?? '', row.active ?? true])).rows[0].id as string;
        variantId = (await c.query('INSERT INTO variants(tenant_id, product_id, sku, barcode, name) VALUES ($1,$2,$3,$4,$5) RETURNING id',
          [p.tenantId, productId, row.sku, row.barcode ?? null, row.name])).rows[0].id;
        await log('PRODUCT_CREATED', 'product', productId, { name: row.name });
      } else {
        variantId = e.id;
        const has = (f: Change['fields'][number]) => change.fields.includes(f);
        if (has('nome') || has('codigo_barras')) {
          // A single variant is shown with the product's name; keep a distinct variant name when there was one.
          const vname = has('nome') && (e.siblings > 1 || e.vname === e.name) ? row.name : e.vname;
          await c.query('UPDATE variants SET name = $2, barcode = $3 WHERE id = $1', [e.id, vname, row.barcode ?? e.barcode]);
        }
        if (change.fields.some(f => f !== 'preco')) {
          const v = (await c.query(
            `UPDATE products SET name = $2, category_id = COALESCE($3, category_id), description = $4, active = $5, version = version + 1, updated_at = now()
             WHERE id = $1 RETURNING version`,
            [e.product_id, e.siblings > 1 ? e.name : row.name ?? e.name, has('categoria') ? categoryId.get(norm(row.category!)) : null,
              row.description ?? e.description, row.active ?? e.active])).rows[0].version;
          await log('PRODUCT_UPDATED', 'product', e.product_id, { version: v, fields: change.fields.join(',') });
        }
      }
      await c.query('INSERT INTO stock_positions(tenant_id, branch_id, variant_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [p.tenantId, branchId, variantId]);
      if (row.priceMinor !== undefined && row.priceMinor !== (e?.amount_minor ?? null)) {
        await c.query(
          `INSERT INTO branch_prices(tenant_id, branch_id, variant_id, amount_minor, updated_by) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (tenant_id, branch_id, variant_id) DO UPDATE SET amount_minor = EXCLUDED.amount_minor, updated_at = now(), updated_by = EXCLUDED.updated_by`,
          [p.tenantId, branchId, variantId, row.priceMinor, p.userId]);
        await log('PRICE_SET', 'variant', variantId, { branchId, amountMinor: row.priceMinor, previousMinor: e?.amount_minor ?? null });
      }
      if (!e && row.initialStock) {
        const reason = 'Estoque inicial (importação)';
        await c.query('UPDATE stock_positions SET on_hand = on_hand + $3, updated_at = now() WHERE branch_id = $1 AND variant_id = $2', [branchId, variantId, row.initialStock]);
        await c.query(
          `INSERT INTO stock_movements(tenant_id, branch_id, variant_id, kind, quantity, reason, actor_type, actor_id)
           VALUES ($1,$2,$3,'ADJUSTMENT',$4,$5,'USER',$6)`, [p.tenantId, branchId, variantId, row.initialStock, reason, p.userId]);
        await log('STOCK_ADJUSTED', 'variant', variantId, { branchId, delta: row.initialStock, reason });
      }
    }
    // Products are shared by all branches, so every branch gets a new catalog version (once).
    if (touched) await c.query('UPDATE catalog_versions SET version = version + 1, updated_at = now()');
  }

  /** Same columns the import reads, so an exported file can be edited and imported back. */
  async export(p: TenantAdmin, branchId: string, cid: string) {
    return this.db.tx(this.ctx(p), async c => {
      const branch = (await c.query('SELECT code FROM branches WHERE id = $1', [branchId])).rows[0];
      if (!branch) throw notFound();
      await applyDuePriceChanges(c, this.audit, branchId);
      const rows = (await c.query(
        `SELECT v.sku, v.barcode, v.name AS vname, pr.name, pr.description, pr.active, cat.name AS category, bp.amount_minor,
                (SELECT count(*)::int FROM variants s WHERE s.product_id = v.product_id) AS siblings
         FROM variants v
         JOIN products pr ON pr.tenant_id = v.tenant_id AND pr.id = v.product_id
         JOIN categories cat ON cat.tenant_id = pr.tenant_id AND cat.id = pr.category_id
         LEFT JOIN branch_prices bp ON bp.tenant_id = v.tenant_id AND bp.variant_id = v.id AND bp.branch_id = $1
         ORDER BY cat.sort_order, cat.name, pr.name, v.sku`, [branchId])).rows;
      const cell: Record<string, (r: Record<string, any>) => string> = {
        sku: r => r.sku, nome: r => (r.siblings > 1 ? r.vname : r.name), categoria: r => r.category, descricao: r => r.description,
        codigo_barras: r => r.barcode ?? '', preco: r => (r.amount_minor == null ? '' : priceCell(r.amount_minor)), ativo: r => (r.active ? 'sim' : 'não'),
      };
      await this.audit.record(c, p.tenantId, { type: 'USER', id: p.userId }, 'CATALOG_EXPORTED', 'branch', branchId, cid, { branchId, rows: rows.length });
      return { filename: `catalogo-${String(branch.code).toLowerCase().replace(/[^a-z0-9-]/g, '')}.csv`, rows: rows.length, csv: writeCsv(rows.map(r => EXPORT_COLUMNS.map(k => cell[k]!(r)))) };
    });
  }
}
