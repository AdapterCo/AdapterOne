import { Inject, Injectable } from '@nestjs/common';
import type { MembershipRole } from '@adapter/contracts';
import type { Config } from '../config.js';
import {
  DUMMY_PASSWORD_HASH, hashPassword, newTotpSecret, open, otpauthUri, randomToken, seal, sha256, verifyPassword, verifyTotp,
} from '../common/crypto.js';
import { AppError } from '../common/errors.js';
import { RateLimiter } from '../common/rate-limit.js';
import { CONFIG } from '../common/tokens.js';
import { Db, type Client } from '../db/db.js';
import type { AdminPrincipal } from './principal.js';

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const CHALLENGE_MINUTES = 5;
const SESSION_HOURS = 8;
const IDLE_MINUTES = 30;
const MAX_MFA_ATTEMPTS = 5;
const ROTATION_MINUTES = 10;
/** Attempts per user for password change / MFA rotation (current password or code wrong). */
const ACCOUNT_ATTEMPTS = 5;
const ACCOUNT_WINDOW_MS = 15 * 60_000;

type AccountError = { error: 'FORBIDDEN' | 'INVALID_MFA_CODE' | 'VALIDATION_FAILED' | 'CONFLICT'; message: string };

function passwordState(u: { password_must_change: boolean; password_changed_at: Date | null }) {
  return { mustChangePassword: u.password_must_change, passwordChangedAt: u.password_changed_at?.toISOString() ?? null };
}

@Injectable()
export class AdminAuthService {
  constructor(private readonly db: Db, private readonly limiter: RateLimiter, @Inject(CONFIG) private readonly cfg: Config) {}

  async login(emailRaw: string, password: string, ip: string) {
    const email = emailRaw.toLowerCase();
    this.limiter.hit(`login:ip:${ip}`, 30, 60_000);
    this.limiter.hit(`login:email:${email}`, 10, 15 * 60_000);
    const user = await this.db.tx({}, async c => (await c.query(
      `SELECT id, password_hash, status, COALESCE(locked_until > now(), false) AS locked FROM users WHERE email = $1`, [email])).rows[0]);
    // Always run the KDF so response time does not reveal whether the account exists.
    const ok = await verifyPassword(password, user?.password_hash ?? DUMMY_PASSWORD_HASH);
    if (!user || user.status !== 'ACTIVE' || user.locked || !ok) {
      if (user) await this.db.tx({}, async c => {
        await c.query(
          `UPDATE users SET failed_logins = failed_logins + 1,
             locked_until = CASE WHEN failed_logins + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END
           WHERE id = $1`, [user.id, MAX_FAILED_LOGINS, LOCK_MINUTES]);
        await c.query(`INSERT INTO security_events(user_id, event) VALUES ($1, $2)`, [user.id, user.locked ? 'LOGIN_WHILE_LOCKED' : 'LOGIN_FAILED']);
      });
      throw new AppError('UNAUTHENTICATED', 401, 'Invalid credentials');
    }
    const challenge = randomToken();
    const expiresAt = await this.db.tx({}, async c => {
      await c.query('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1', [user.id]);
      await c.query(`INSERT INTO security_events(user_id, event) VALUES ($1, 'PASSWORD_OK')`, [user.id]);
      return (await c.query(
        `INSERT INTO admin_sessions(token_hash, user_id, stage, expires_at, idle_expires_at)
         VALUES ($1, $2, 'MFA_PENDING', now() + make_interval(mins => $3), now() + make_interval(mins => $3)) RETURNING expires_at`,
        [sha256(challenge), user.id, CHALLENGE_MINUTES])).rows[0].expires_at as Date;
    });
    return { stage: 'MFA_REQUIRED' as const, challengeToken: challenge, expiresAt: expiresAt.toISOString() };
  }

  async verifyMfa(challengeToken: string, code: string, ip: string) {
    this.limiter.hit(`mfa:ip:${ip}`, 30, 60_000);
    const result = await this.db.tx({}, async c => {
      const s = (await c.query(
        `SELECT id, user_id, mfa_attempts FROM admin_sessions
         WHERE token_hash = $1 AND stage = 'MFA_PENDING' AND revoked_at IS NULL AND expires_at > now() FOR UPDATE`,
        [sha256(challengeToken)])).rows[0];
      if (!s) return { error: 'UNAUTHENTICATED' as const };
      const u = (await c.query(
        `SELECT id, email, name, mfa_secret_enc, mfa_last_step, status, password_must_change, password_changed_at
         FROM users WHERE id = $1 FOR UPDATE`, [s.user_id])).rows[0];
      if (!u || u.status !== 'ACTIVE') return { error: 'UNAUTHENTICATED' as const };
      const step = verifyTotp(open(this.cfg.dataKey, u.mfa_secret_enc, `mfa:${u.id}`), code, Number(u.mfa_last_step));
      if (step === null) {
        const attempts = s.mfa_attempts + 1;
        await c.query(`UPDATE admin_sessions SET mfa_attempts = $2::int, revoked_at = CASE WHEN $2::int >= $3::int THEN now() ELSE NULL END WHERE id = $1`,
          [s.id, attempts, MAX_MFA_ATTEMPTS]);
        await c.query(`INSERT INTO security_events(user_id, event) VALUES ($1, 'MFA_FAILED')`, [u.id]);
        return { error: 'INVALID_MFA_CODE' as const };
      }
      await c.query('UPDATE users SET mfa_last_step = $2 WHERE id = $1', [u.id, step]);
      await c.query('UPDATE admin_sessions SET revoked_at = now() WHERE id = $1', [s.id]);
      await c.query(`INSERT INTO security_events(user_id, event) VALUES ($1, 'LOGIN_SUCCEEDED')`, [u.id]);
      await c.query("SELECT set_config('app.user_id', $1, true)", [u.id]);
      const memberships = await this.memberships(c);
      const tenantId = memberships.length === 1 ? memberships[0]!.tenantId : null;
      const token = randomToken();
      const expiresAt = (await c.query(
        `INSERT INTO admin_sessions(token_hash, user_id, stage, tenant_id, expires_at, idle_expires_at)
         VALUES ($1, $2, 'ACTIVE', $3, now() + make_interval(hours => $4), now() + make_interval(mins => $5)) RETURNING expires_at`,
        [sha256(token), u.id, tenantId, SESSION_HOURS, IDLE_MINUTES])).rows[0].expires_at as Date;
      return {
        session: {
          accessToken: token, expiresAt: expiresAt.toISOString(),
          user: { id: u.id as string, email: u.email as string, name: u.name as string },
          memberships, activeTenantId: tenantId, ...passwordState(u),
        },
      };
    });
    // Failed attempts must be committed (counted) before rejecting, hence error-as-value above.
    if ('error' in result) throw new AppError(result.error!, 401);
    return result.session;
  }

  /** Binding a tenant changes privileges, so the token is rotated. */
  async selectTenant(p: AdminPrincipal, tenantId: string) {
    return this.db.tx({ userId: p.userId }, async c => {
      const memberships = await this.memberships(c);
      if (!memberships.some(m => m.tenantId === tenantId)) throw new AppError('FORBIDDEN', 403);
      const old = (await c.query(`UPDATE admin_sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING expires_at`, [p.sessionId])).rows[0];
      if (!old) throw new AppError('UNAUTHENTICATED', 401);
      const token = randomToken();
      await c.query(
        `INSERT INTO admin_sessions(token_hash, user_id, stage, tenant_id, expires_at, idle_expires_at)
         VALUES ($1, $2, 'ACTIVE', $3, $4, LEAST($4, now() + make_interval(mins => $5)))`,
        [sha256(token), p.userId, tenantId, old.expires_at, IDLE_MINUTES]);
      const u = (await c.query('SELECT id, email, name, password_must_change, password_changed_at FROM users WHERE id = $1', [p.userId])).rows[0];
      return {
        accessToken: token, expiresAt: (old.expires_at as Date).toISOString(), user: { id: u.id, email: u.email, name: u.name },
        memberships, activeTenantId: tenantId, ...passwordState(u),
      };
    });
  }

  async session(p: AdminPrincipal) {
    return this.db.tx({ userId: p.userId }, async c => {
      const u = (await c.query('SELECT id, email, name, password_must_change, password_changed_at FROM users WHERE id = $1', [p.userId])).rows[0];
      const s = (await c.query('SELECT expires_at FROM admin_sessions WHERE id = $1', [p.sessionId])).rows[0];
      return {
        user: { id: u.id, email: u.email, name: u.name }, memberships: await this.memberships(c), activeTenantId: p.tenantId,
        role: p.role, expiresAt: (s.expires_at as Date).toISOString(), ...passwordState(u),
      };
    });
  }

  async logout(p: AdminPrincipal) {
    await this.db.tx({}, c => c.query('UPDATE admin_sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [p.sessionId]));
  }

  /**
   * GUAUTH-007: own password change. Needs the current password; the new one has at least 12 characters (contract),
   * differs from the current one and does not contain the e-mail's user part. Other sessions are revoked.
   */
  async changePassword(p: AdminPrincipal, currentPassword: string, newPassword: string) {
    this.limiter.hit(`account:user:${p.userId}`, ACCOUNT_ATTEMPTS, ACCOUNT_WINDOW_MS);
    const u = await this.db.tx({}, async c => (await c.query('SELECT email, password_hash FROM users WHERE id = $1', [p.userId])).rows[0]);
    if (!u) throw new AppError('UNAUTHENTICATED', 401);
    const ok = await verifyPassword(currentPassword, u.password_hash);
    const local = String(u.email).split('@')[0]!.toLowerCase();
    let err: AccountError | null = null;
    if (!ok) err = { error: 'FORBIDDEN', message: 'Current password is incorrect' };
    else if (newPassword === currentPassword) err = { error: 'VALIDATION_FAILED', message: 'New password must differ from the current one' };
    else if (local.length >= 4 && newPassword.toLowerCase().includes(local)) err = { error: 'VALIDATION_FAILED', message: 'New password must not contain the e-mail' };
    const hash = err ? null : await hashPassword(newPassword);
    await this.db.tx({}, async c => {
      if (!hash) {
        if (!ok) await c.query(`INSERT INTO security_events(user_id, event) VALUES ($1, 'PASSWORD_CHANGE_FAILED')`, [p.userId]);
        return;
      }
      await c.query(
        `UPDATE users SET password_hash = $2, password_must_change = false, password_changed_at = now(), failed_logins = 0, locked_until = NULL
         WHERE id = $1`, [p.userId, hash]);
      await this.revokeOtherSessions(c, p);
      await c.query(`INSERT INTO security_events(user_id, event) VALUES ($1, 'PASSWORD_CHANGED')`, [p.userId]);
    });
    if (err) throw new AppError(err.error, err.error === 'FORBIDDEN' ? 403 : 400, err.message);
  }

  /**
   * GUAUTH-007: MFA rotation, step 1. Proves possession of the current factor (password + current code); the new
   * secret stays pending (sealed) until a code from it is confirmed, so an abandoned rotation changes nothing.
   */
  async startMfaRotation(p: AdminPrincipal, currentPassword: string, code: string) {
    this.limiter.hit(`account:user:${p.userId}`, ACCOUNT_ATTEMPTS, ACCOUNT_WINDOW_MS);
    const pw = await this.db.tx({}, async c => (await c.query('SELECT password_hash FROM users WHERE id = $1', [p.userId])).rows[0]);
    if (!pw) throw new AppError('UNAUTHENTICATED', 401);
    const passwordOk = await verifyPassword(currentPassword, pw.password_hash);
    const r = await this.db.tx({}, async c => {
      const u = (await c.query('SELECT id, email, mfa_secret_enc, mfa_last_step FROM users WHERE id = $1 FOR UPDATE', [p.userId])).rows[0];
      const step = passwordOk ? verifyTotp(open(this.cfg.dataKey, u.mfa_secret_enc, `mfa:${u.id}`), code, Number(u.mfa_last_step)) : null;
      if (step === null) {
        await c.query(`INSERT INTO security_events(user_id, event) VALUES ($1, 'MFA_ROTATION_FAILED')`, [p.userId]);
        return passwordOk
          ? { error: 'INVALID_MFA_CODE', message: 'Invalid code from the current authenticator' } satisfies AccountError
          : { error: 'FORBIDDEN', message: 'Current password is incorrect' } satisfies AccountError;
      }
      const secret = newTotpSecret();
      const expiresAt = (await c.query(
        `UPDATE users SET mfa_last_step = $2, mfa_pending_enc = $3, mfa_pending_expires_at = now() + make_interval(mins => $4)
         WHERE id = $1 RETURNING mfa_pending_expires_at`,
        [u.id, step, seal(this.cfg.dataKey, secret, `mfa-pending:${u.id}`), ROTATION_MINUTES])).rows[0].mfa_pending_expires_at as Date;
      await c.query(`INSERT INTO security_events(user_id, event) VALUES ($1, 'MFA_ROTATION_STARTED')`, [p.userId]);
      return { otpauthUri: otpauthUri('Adapter One', u.email, secret), secret, expiresAt: expiresAt.toISOString() };
    });
    if ('error' in r) throw new AppError(r.error!, r.error === 'FORBIDDEN' ? 403 : 400, r.message);
    return r;
  }

  /** Step 2: a code from the new authenticator replaces the factor and revokes the other sessions. */
  async confirmMfaRotation(p: AdminPrincipal, code: string) {
    this.limiter.hit(`account:user:${p.userId}`, ACCOUNT_ATTEMPTS, ACCOUNT_WINDOW_MS);
    const r = await this.db.tx({}, async c => {
      const u = (await c.query(
        `SELECT id, mfa_pending_enc, mfa_pending_expires_at > now() AS live FROM users WHERE id = $1 FOR UPDATE`, [p.userId])).rows[0];
      if (!u?.mfa_pending_enc || !u.live) return { error: 'CONFLICT', message: 'No MFA rotation in progress' } satisfies AccountError;
      const secret = open(this.cfg.dataKey, u.mfa_pending_enc, `mfa-pending:${u.id}`);
      const step = verifyTotp(secret, code, 0);
      if (step === null) {
        await c.query(`INSERT INTO security_events(user_id, event) VALUES ($1, 'MFA_ROTATION_FAILED')`, [p.userId]);
        return { error: 'INVALID_MFA_CODE', message: 'Invalid code from the new authenticator' } satisfies AccountError;
      }
      await c.query(
        `UPDATE users SET mfa_secret_enc = $2, mfa_last_step = $3, mfa_pending_enc = NULL, mfa_pending_expires_at = NULL WHERE id = $1`,
        [u.id, seal(this.cfg.dataKey, secret, `mfa:${u.id}`), step]);
      await this.revokeOtherSessions(c, p);
      await c.query(`INSERT INTO security_events(user_id, event) VALUES ($1, 'MFA_ROTATED')`, [p.userId]);
      return null;
    });
    if (r) throw new AppError(r.error, r.error === 'CONFLICT' ? 409 : 400, r.message);
  }

  private async revokeOtherSessions(c: Client, p: AdminPrincipal) {
    await c.query('UPDATE admin_sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL', [p.userId, p.sessionId]);
  }

  private async memberships(c: Client) {
    const r = await c.query(
      `SELECT m.tenant_id, t.name, m.role FROM memberships m JOIN tenants t ON t.id = m.tenant_id
       WHERE m.user_id = app_current_user() AND m.status = 'ACTIVE' AND t.status = 'ACTIVE' ORDER BY t.name`);
    return r.rows.map(x => ({ tenantId: x.tenant_id as string, tenantName: x.name as string, role: x.role as MembershipRole }));
  }
}
