import { Injectable } from '@nestjs/common';
import type { Client } from '../db/db.js';

export interface Actor { type: 'USER' | 'DEVICE' | 'OPERATOR' | 'SYSTEM'; id: string | null }

/** Allowlisted detail keys only; values are coerced to short primitives. No payloads, no secrets. */
const DETAIL_KEYS = new Set(['role', 'mode', 'status', 'from', 'to', 'method', 'amountMinor', 'reason', 'branchId', 'variantId', 'delta', 'resultCode', 'serviceNumber', 'name', 'version',
  'previousMinor', 'regularMinor', 'effectiveAt', 'startsAt', 'endsAt', 'minQuantity', 'percentBp', 'hours', 'buyQuantity', 'payQuantity', 'kind', 'componentVariantId',
  'created', 'updated', 'unchanged', 'fields', 'rows', 'sha256']);

@Injectable()
export class AuditService {
  async record(c: Client, tenantId: string, actor: Actor, action: string, entityType: string, entityId: string | null,
    correlationId: string | null, detail: Record<string, unknown> = {}) {
    const safe: Record<string, string | number | boolean | null> = {};
    for (const [k, v] of Object.entries(detail)) {
      if (!DETAIL_KEYS.has(k)) continue;
      safe[k] = typeof v === 'number' || typeof v === 'boolean' || v === null ? v : String(v).slice(0, 120);
    }
    await c.query(
      `INSERT INTO audit_events(tenant_id, actor_type, actor_id, action, entity_type, entity_id, correlation_id, detail)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [tenantId, actor.type, actor.id, action, entityType, entityId, correlationId?.slice(0, 80) ?? null, safe]);
  }

  async list(c: Client, limit = 100) {
    const r = await c.query(
      `SELECT id, actor_type, actor_id, action, entity_type, entity_id, correlation_id, created_at
       FROM audit_events ORDER BY created_at DESC LIMIT $1`, [Math.min(Math.max(limit, 1), 500)]);
    return r.rows.map(x => ({
      id: x.id, actorType: x.actor_type, actorId: x.actor_id, action: x.action, entityType: x.entity_type,
      entityId: x.entity_id, correlationId: x.correlation_id, createdAt: (x.created_at as Date).toISOString(),
    }));
  }
}
