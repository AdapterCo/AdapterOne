import { Inject, Injectable } from '@nestjs/common';
import type { MemberInviteRequest, MemberUpdateRequest } from '@adapter/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { TenantAdmin } from '../auth/principal.js';
import { hashPassword, newTotpSecret, open, otpauthUri, randomToken, seal, sha256, verifyTotp } from '../common/crypto.js';
import { AppError, notFound } from '../common/errors.js';
import { RateLimiter } from '../common/rate-limit.js';
import { CONFIG } from '../common/tokens.js';
import type { Config } from '../config.js';
import { Db, isUniqueViolation, type Client } from '../db/db.js';

const INVITE_HOURS = 48;
const HOUR_MS = 60 * 60_000;
const invalidInvite = () => new AppError('NOT_FOUND', 404, 'Invite not found, used or expired');

/**
 * Panel team (STAFF-001/004). The OWNER invites a manager or supervisor and gets a one-time link; the invited person
 * chooses the password and registers the authenticator, so nobody else ever sees them. Owners are only created or
 * recovered on the server (provision.sh, account.sh): the database refuses to touch them through the API.
 */
@Injectable()
export class TeamService {
  constructor(
    private readonly db: Db, private readonly audit: AuditService, private readonly limiter: RateLimiter,
    @Inject(CONFIG) private readonly cfg: Config,
  ) {}

  async list(p: TenantAdmin) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const members = (await c.query(
        `SELECT u.id, u.name, u.email, m.role, m.status, m.created_at,
           (SELECT max(s.created_at) FROM admin_sessions s WHERE s.user_id = u.id AND s.tenant_id = m.tenant_id AND s.stage = 'ACTIVE') AS last_access
         FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = $1 ORDER BY m.status, m.role = 'OWNER' DESC, u.name`, [p.tenantId])).rows;
      const invites = (await c.query(
        `SELECT id, name, email, role, expires_at, expires_at <= now() AS expired FROM member_invites
         WHERE tenant_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 100`, [p.tenantId])).rows;
      return {
        members: members.map(m => ({
          userId: m.id, name: m.name, email: m.email, role: m.role, status: m.status, self: m.id === p.userId,
          createdAt: m.created_at.toISOString(), lastAccessAt: m.last_access?.toISOString() ?? null,
        })),
        invites: invites.map(i => ({ id: i.id, name: i.name, email: i.email, role: i.role, expiresAt: i.expires_at.toISOString(), expired: i.expired })),
      };
    });
  }

  /** A new invite for the same e-mail replaces the open one, so an old link stops working. */
  async invite(p: TenantAdmin, b: MemberInviteRequest, cid: string) {
    this.limiter.hit(`invite:tenant:${p.tenantId}`, 30, HOUR_MS);
    const email = b.email.toLowerCase(), token = randomToken();
    try {
      return await this.db.tx({ tenantId: p.tenantId }, async c => {
        // One account per e-mail on the platform. Linking an existing account to a second company needs that person's consent, not built yet.
        if ((await c.query('SELECT 1 FROM users WHERE email = $1', [email])).rowCount) throw new AppError('CONFLICT', 409, 'E-mail already has an account');
        await c.query('UPDATE member_invites SET revoked_at = now() WHERE tenant_id = $1 AND email = $2 AND accepted_at IS NULL AND revoked_at IS NULL', [p.tenantId, email]);
        const i = (await c.query(
          `INSERT INTO member_invites(tenant_id, email, name, role, token_hash, created_by, expires_at)
           VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(hours => $7)) RETURNING id, expires_at`,
          [p.tenantId, email, b.name, b.role, sha256(token), p.userId, INVITE_HOURS])).rows[0];
        await this.audit.record(c, p.tenantId, { type: 'USER', id: p.userId }, 'MEMBER_INVITED', 'member_invite', i.id, cid, { name: b.name, role: b.role });
        return { id: i.id as string, token, expiresAt: (i.expires_at as Date).toISOString() };
      });
    } catch (e) {
      if (isUniqueViolation(e, 'member_invites_open')) throw new AppError('CONFLICT', 409, 'Another invite for this e-mail was just created');
      throw e;
    }
  }

  async revokeInvite(p: TenantAdmin, id: string, cid: string) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const r = await c.query(
        'UPDATE member_invites SET revoked_at = now() WHERE tenant_id = $1 AND id = $2 AND accepted_at IS NULL AND revoked_at IS NULL', [p.tenantId, id]);
      if (!r.rowCount) throw notFound();
      await this.audit.record(c, p.tenantId, { type: 'USER', id: p.userId }, 'MEMBER_INVITE_REVOKED', 'member_invite', id, cid);
      return { ok: true };
    });
  }

  /** Role and access of a manager or supervisor. Blocking ends that person's sessions in this company at once. */
  async update(p: TenantAdmin, userId: string, b: MemberUpdateRequest, cid: string) {
    return this.db.tx({ tenantId: p.tenantId }, async c => {
      const m = (await c.query('SELECT role, status FROM memberships WHERE tenant_id = $1 AND user_id = $2', [p.tenantId, userId])).rows[0];
      if (!m) throw notFound();
      if (m.role === 'OWNER') throw new AppError('FORBIDDEN', 403, 'Owners are managed on the server only');
      const role = b.role ?? m.role, status = b.status ?? m.status;
      if (role === m.role && status === m.status) return { ok: true };
      const r = await c.query('UPDATE memberships SET role = $3, status = $4 WHERE tenant_id = $1 AND user_id = $2', [p.tenantId, userId, role, status]);
      if (!r.rowCount) throw notFound();
      const actor = { type: 'USER' as const, id: p.userId };
      if (role !== m.role) await this.audit.record(c, p.tenantId, actor, 'MEMBER_ROLE_CHANGED', 'user', userId, cid, { from: m.role, to: role });
      if (status !== m.status) {
        if (status === 'DISABLED') {
          await c.query('UPDATE admin_sessions SET revoked_at = now() WHERE user_id = $1 AND tenant_id = $2 AND revoked_at IS NULL', [userId, p.tenantId]);
        }
        await this.audit.record(c, p.tenantId, actor, status === 'DISABLED' ? 'MEMBER_DISABLED' : 'MEMBER_ENABLED', 'user', userId, cid);
      }
      return { ok: true };
    });
  }

  /** Public, step 1: shows who invited and a new authenticator key. Opening again replaces the key; nothing is created yet. */
  async startAccept(token: string, ip: string) {
    this.limiter.hit(`invite:ip:${ip}`, 30, 15 * 60_000);
    return this.db.tx({}, async c => {
      const i = await this.openInvite(c, token);
      const secret = newTotpSecret();
      await c.query('UPDATE member_invites SET mfa_secret_enc = $3 WHERE tenant_id = $1 AND id = $2',
        [i.tenant_id, i.id, seal(this.cfg.dataKey, secret, `mfa:${i.user_id}`)]);
      return {
        tenantName: i.tenant_name as string, name: i.name as string, email: i.email as string, role: i.role as 'MANAGER' | 'SUPERVISOR',
        expiresAt: (i.expires_at as Date).toISOString(), secret, otpauthUri: otpauthUri('Adapter One', i.email, secret),
      };
    });
  }

  /** Public, step 2: password plus a code from the new authenticator create the account and use up the invite. */
  async accept(token: string, password: string, code: string, ip: string, cid: string) {
    this.limiter.hit(`invite:ip:${ip}`, 30, 15 * 60_000);
    // Validate the link before the expensive password hash.
    const invite = await this.db.tx({}, c => this.openInvite(c, token));
    const local = String(invite.email).split('@')[0]!;
    if (local.length >= 4 && password.toLowerCase().includes(local)) throw new AppError('VALIDATION_FAILED', 400, 'Password must not contain the e-mail');
    const hash = await hashPassword(password);
    try {
      return await this.db.tx({}, async c => {
        const i = await this.openInvite(c, token);
        if (!i.mfa_secret_enc) throw new AppError('CONFLICT', 409, 'Open the invite again to register the authenticator');
        const step = verifyTotp(open(this.cfg.dataKey, i.mfa_secret_enc, `mfa:${i.user_id}`), code, 0);
        if (step === null) throw new AppError('INVALID_MFA_CODE', 400);
        const created = (await c.query('SELECT user_id FROM accept_member_invite($1, $2, $3)', [sha256(token), hash, step])).rows[0];
        if (!created) throw invalidInvite();
        await this.audit.record(c, i.tenant_id, { type: 'USER', id: created.user_id }, 'MEMBER_JOINED', 'user', created.user_id, cid, { name: i.name, role: i.role });
        return { ok: true };
      });
    } catch (e) {
      if (isUniqueViolation(e, 'users_email_key')) throw new AppError('CONFLICT', 409, 'E-mail already has an account');
      throw e;
    }
  }

  /** Binds the invite's company to the transaction (RLS) and locks the invite, so a new key cannot slip in between check and use. */
  private async openInvite(c: Client, token: string) {
    const f = (await c.query('SELECT tenant_id, invite_id FROM find_member_invite($1)', [sha256(token)])).rows[0];
    if (!f) throw invalidInvite();
    await c.query("SELECT set_config('app.tenant_id', $1, true)", [f.tenant_id]);
    const i = (await c.query(
      `SELECT i.*, t.name AS tenant_name FROM member_invites i JOIN tenants t ON t.id = i.tenant_id
       WHERE i.tenant_id = $1 AND i.id = $2 AND i.accepted_at IS NULL AND i.revoked_at IS NULL FOR UPDATE OF i`, [f.tenant_id, f.invite_id])).rows[0];
    if (!i) throw invalidInvite();
    return i;
  }
}
