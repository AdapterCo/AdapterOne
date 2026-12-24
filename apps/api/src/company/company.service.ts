import { Injectable } from '@nestjs/common';
import type { BranchUpdateRequest, BusinessDetails, CompanyUpdateRequest } from '@adapter/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { TenantAdmin } from '../auth/principal.js';
import { notFound } from '../common/errors.js';
import { Db, type Client } from '../db/db.js';

const COLUMNS = {
  legalName: 'legal_name', taxId: 'tax_id', phone: 'phone', email: 'email', postalCode: 'postal_code', street: 'street',
  number: 'street_number', complement: 'complement', district: 'district', city: 'city', state: 'state',
} as const satisfies Record<keyof BusinessDetails, string>;
const KEYS = Object.keys(COLUMNS) as (keyof BusinessDetails)[];
const detailsOf = (r?: Record<string, unknown>) => Object.fromEntries(KEYS.map(k => [k, r?.[COLUMNS[k]] ?? null])) as BusinessDetails;

/** MORG-001/003: registration data of the company and of each store. */
@Injectable()
export class CompanyService {
  constructor(private readonly db: Db, private readonly audit: AuditService) {}

  async get(p: TenantAdmin) {
    return this.db.tx({ tenantId: p.tenantId, userId: p.userId }, c => this.read(c, p));
  }

  async update(p: TenantAdmin, b: CompanyUpdateRequest, cid: string) {
    return this.db.tx({ tenantId: p.tenantId, userId: p.userId }, async c => {
      // Only the name is granted for update, so this cannot be FOR UPDATE.
      const old = (await c.query('SELECT name FROM tenants WHERE id = $1', [p.tenantId])).rows[0];
      const fields: string[] = [];
      if (b.name !== undefined && b.name !== old.name) {
        await c.query('UPDATE tenants SET name = $2 WHERE id = $1', [p.tenantId, b.name]);
        fields.push('name');
      }
      if (b.details) fields.push(...await this.save(c, p.tenantId, null, b.details));
      await this.log(c, p, 'COMPANY_UPDATED', 'tenant', p.tenantId, fields, cid);
      return this.read(c, p);
    });
  }

  async updateBranch(p: TenantAdmin, id: string, b: BranchUpdateRequest, cid: string) {
    return this.db.tx({ tenantId: p.tenantId, userId: p.userId }, async c => {
      const old = (await c.query('SELECT name FROM branches WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!old) throw notFound();
      const fields: string[] = [];
      if (b.name !== undefined && b.name !== old.name) {
        await c.query('UPDATE branches SET name = $2 WHERE id = $1', [id, b.name]);
        fields.push('name');
      }
      if (b.details) fields.push(...await this.save(c, p.tenantId, id, b.details));
      await this.log(c, p, 'BRANCH_UPDATED', 'branch', id, fields, cid);
      return (await this.read(c, p)).branches.find(x => x.id === id)!;
    });
  }

  private async read(c: Client, p: TenantAdmin) {
    const name = (await c.query('SELECT name FROM tenants WHERE id = $1', [p.tenantId])).rows[0].name as string;
    const rows = (await c.query('SELECT * FROM business_details')).rows;
    const branches = (await c.query('SELECT id, name, code FROM branches ORDER BY name')).rows;
    return {
      name, details: detailsOf(rows.find(r => r.branch_id === null)),
      branches: branches.map(b => ({ id: b.id as string, name: b.name as string, code: b.code as string, details: detailsOf(rows.find(r => r.branch_id === b.id)) })),
    };
  }

  /** Replaces the whole record; returns the names of the fields that changed. */
  private async save(c: Client, tenantId: string, branchId: string | null, d: BusinessDetails) {
    const old = detailsOf((await c.query('SELECT * FROM business_details WHERE branch_id IS NOT DISTINCT FROM $1::uuid', [branchId])).rows[0]);
    const changed = KEYS.filter(k => old[k] !== d[k]);
    if (!changed.length) return [];
    const cols = KEYS.map(k => COLUMNS[k]);
    await c.query(
      `INSERT INTO business_details(tenant_id, branch_id, ${cols.join(', ')}) VALUES ($1, $2, ${cols.map((_, i) => `$${i + 3}`).join(', ')})
       ON CONFLICT (tenant_id, branch_id) DO UPDATE SET ${cols.map(x => `${x} = EXCLUDED.${x}`).join(', ')}, updated_at = now()`,
      [tenantId, branchId, ...KEYS.map(k => d[k])]);
    return changed as string[];
  }

  /** Names of the changed fields only: the audit trail does not copy addresses or phones. */
  private async log(c: Client, p: TenantAdmin, action: string, type: string, id: string, fields: string[], cid: string) {
    if (fields.length) await this.audit.record(c, p.tenantId, { type: 'USER', id: p.userId }, action, type, id, cid, { fields: fields.join(',') });
  }
}
