/**
 * Platform provisioning (tenant onboarding, first users). Runs with the schema-owner
 * connection from an operator CLI, never from the HTTP API: the application role cannot
 * create tenants, users or memberships. Every user is created with a TOTP secret, so MFA
 * is mandatory from the first login (no self-enrollment by whoever knows the password).
 */
import pg from 'pg';
import type { MembershipRole } from '@adapter/contracts';
import { hashPassword, newTotpSecret, otpauthUri, seal } from '../common/crypto.js';

export class Provisioner {
  private constructor(private readonly c: pg.Client, private readonly dataKey: Buffer) {}
  static async connect(ownerUrl: string, dataKey: Buffer) {
    const c = new pg.Client({ connectionString: ownerUrl, application_name: 'adapter-provision' });
    await c.connect();
    return new Provisioner(c, dataKey);
  }
  close() { return this.c.end(); }
  query(sql: string, params: unknown[] = []) { return this.c.query(sql, params); }

  async createTenant(name: string): Promise<string> {
    return (await this.c.query('INSERT INTO tenants(name) VALUES ($1) RETURNING id', [name])).rows[0].id;
  }

  async createUser(email: string, name: string, password: string) {
    if (password.length < 12) throw new Error('password must have at least 12 characters');
    const id = (await this.c.query('SELECT gen_random_uuid() AS id')).rows[0].id as string;
    const secret = newTotpSecret();
    await this.c.query(
      'INSERT INTO users(id, email, name, password_hash, mfa_secret_enc) VALUES ($1,$2,$3,$4,$5)',
      [id, email.toLowerCase(), name, await hashPassword(password), seal(this.dataKey, secret, `mfa:${id}`)]);
    return { id, totpSecret: secret, otpauthUri: otpauthUri('Adapter One', email.toLowerCase(), secret) };
  }

  async addMembership(tenantId: string, userId: string, role: MembershipRole) {
    await this.c.query('INSERT INTO memberships(tenant_id, user_id, role) VALUES ($1,$2,$3)', [tenantId, userId, role]);
  }
}
