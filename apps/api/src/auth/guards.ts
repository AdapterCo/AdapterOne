import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { MembershipRole } from '@adapter/contracts';
import { sha256 } from '../common/crypto.js';
import { AppError } from '../common/errors.js';
import { Db } from '../db/db.js';
import { bearer, PASSWORD_PENDING_KEY, ROLES_KEY, type AdminPrincipal, type DevicePrincipal } from './principal.js';

const IDLE_MINUTES = 30;

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly db: Db, private readonly reflector: Reflector) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<{ headers: Record<string, unknown>; principal?: AdminPrincipal }>();
    const token = bearer(req.headers);
    if (!token) throw new AppError('UNAUTHENTICATED', 401);
    const session = await this.db.tx({}, async c => {
      const r = await c.query(
        `UPDATE admin_sessions SET idle_expires_at = LEAST(expires_at, now() + make_interval(mins => $2))
         WHERE token_hash = $1 AND stage = 'ACTIVE' AND revoked_at IS NULL AND expires_at > now() AND idle_expires_at > now()
         RETURNING id, user_id, tenant_id, (SELECT password_must_change FROM users WHERE id = user_id) AS must_change`,
        [sha256(token), IDLE_MINUTES]);
      return r.rows[0] as { id: string; user_id: string; tenant_id: string | null; must_change: boolean } | undefined;
    });
    if (!session) throw new AppError('UNAUTHENTICATED', 401);
    // GUAUTH-007: an operator-issued password only opens the password change (and session/logout/tenant).
    if (session.must_change && !this.reflector.getAllAndOverride<boolean>(PASSWORD_PENDING_KEY, [ctx.getHandler(), ctx.getClass()]))
      throw new AppError('PASSWORD_CHANGE_REQUIRED', 403, 'Change the initial password first');
    let role: MembershipRole | null = null;
    if (session.tenant_id) {
      role = await this.db.tx({ tenantId: session.tenant_id, userId: session.user_id }, async c => {
        const r = await c.query(
          `SELECT m.role FROM memberships m JOIN users u ON u.id = m.user_id JOIN tenants t ON t.id = m.tenant_id
           WHERE m.tenant_id = $1 AND m.user_id = $2 AND m.status = 'ACTIVE' AND u.status = 'ACTIVE' AND t.status = 'ACTIVE'`,
          [session.tenant_id, session.user_id]);
        return (r.rows[0]?.role as MembershipRole | undefined) ?? null;
      });
      // Membership removed after the session was bound: the session is no longer valid.
      if (!role) throw new AppError('UNAUTHENTICATED', 401);
    }
    req.principal = { kind: 'admin', sessionId: session.id, userId: session.user_id, tenantId: session.tenant_id, role };
    const roles = this.reflector.getAllAndOverride<MembershipRole[] | undefined>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (roles) {
      if (!session.tenant_id || !role) throw new AppError('FORBIDDEN', 403, 'Select a tenant first');
      if (!roles.includes(role)) throw new AppError('FORBIDDEN', 403);
    }
    return true;
  }
}

@Injectable()
export class DeviceGuard implements CanActivate {
  constructor(private readonly db: Db) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<{ headers: Record<string, unknown>; principal?: DevicePrincipal }>();
    const token = bearer(req.headers);
    if (!token) throw new AppError('UNAUTHENTICATED', 401);
    const row = await this.db.tx({}, async c =>
      (await c.query('SELECT tenant_id, device_id, branch_id, mode FROM auth_device_token($1)', [sha256(token)])).rows[0]);
    if (!row) throw new AppError('UNAUTHENTICATED', 401);
    req.principal = { kind: 'device', tenantId: row.tenant_id, deviceId: row.device_id, branchId: row.branch_id, mode: row.mode };
    return true;
  }
}
