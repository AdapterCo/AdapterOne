import type { AuditService } from '../audit/audit.service.js';
import type { Client } from '../db/db.js';

/**
 * PRICE-002: applies the scheduled regular-price changes that are due (effective_at <= now()), oldest first, inside the
 * caller's tenant transaction (RLS limits it to that tenant). It runs before pricing an order, building a terminal
 * catalog, listing products and changing prices, so a due change is never missed and no background job is needed.
 *
 * Concurrency: callers lock the due rows (FOR UPDATE) before the branch price row, always in that order. A transaction
 * that waited re-checks the row and skips it once another one has applied it, so a change is applied exactly once.
 * Returns the number of changes applied.
 */
export async function applyDuePriceChanges(c: Client, audit: AuditService, branchId?: string): Promise<number> {
  const due = (await c.query(
    `SELECT id, tenant_id, branch_id, variant_id, amount_minor, created_by_user_id FROM price_changes
     WHERE applied_at IS NULL AND cancelled_at IS NULL AND effective_at <= now() AND ($1::uuid IS NULL OR branch_id = $1)
     ORDER BY effective_at, created_at FOR UPDATE`, [branchId ?? null])).rows;
  if (!due.length) return 0;
  const branches = new Set<string>();
  for (const d of due) {
    const cur = (await c.query(
      'SELECT amount_minor FROM branch_prices WHERE branch_id = $1 AND variant_id = $2 FOR UPDATE', [d.branch_id, d.variant_id])).rows[0];
    const detail = { branchId: d.branch_id, variantId: d.variant_id, amountMinor: d.amount_minor };
    if (!cur) {
      // The item no longer has a price at this branch: nothing to change; record why instead of inventing a price.
      await c.query('UPDATE price_changes SET cancelled_at = now() WHERE id = $1', [d.id]);
      await audit.record(c, d.tenant_id, { type: 'SYSTEM', id: null }, 'PRICE_CHANGE_SKIPPED', 'price_change', d.id, null,
        { ...detail, reason: 'no branch price' });
      continue;
    }
    await c.query(
      'UPDATE branch_prices SET amount_minor = $3, updated_at = now(), updated_by = $4 WHERE branch_id = $1 AND variant_id = $2',
      [d.branch_id, d.variant_id, d.amount_minor, d.created_by_user_id]);
    await c.query('UPDATE price_changes SET applied_at = now(), previous_minor = $2 WHERE id = $1', [d.id, cur.amount_minor]);
    await audit.record(c, d.tenant_id, { type: 'SYSTEM', id: null }, 'PRICE_CHANGE_APPLIED', 'price_change', d.id, null,
      { ...detail, previousMinor: cur.amount_minor });
    branches.add(d.branch_id);
  }
  for (const b of branches) {
    await c.query('UPDATE catalog_versions SET version = version + 1, updated_at = now() WHERE branch_id = $1', [b]);
  }
  return due.length;
}
