import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { MembershipRole } from '@adapter/contracts';
import { AppError } from '../common/errors.js';

export interface AdminPrincipal {
  kind: 'admin';
  sessionId: string;
  userId: string;
  tenantId: string | null;
  role: MembershipRole | null;
}
export interface DevicePrincipal {
  kind: 'device';
  tenantId: string;
  deviceId: string;
  branchId: string;
  mode: 'KIOSK' | 'PDV';
}
/** Admin principal on a route that required a tenant: tenantId and role are guaranteed. */
export type TenantAdmin = AdminPrincipal & { tenantId: string; role: MembershipRole };

export const ROLES_KEY = 'adapter:roles';
/** Restrict an admin route to tenant-bound sessions with one of these roles. */
export const Roles = (...roles: MembershipRole[]) => SetMetadata(ROLES_KEY, roles);

export const PASSWORD_PENDING_KEY = 'adapter:password-pending-ok';
/** GUAUTH-007: route still reachable while the account must change its operator-issued password. */
export const AllowPendingPasswordChange = () => SetMetadata(PASSWORD_PENDING_KEY, true);

export const Principal = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const p = ctx.switchToHttp().getRequest<{ principal?: unknown }>().principal;
  if (!p) throw new AppError('UNAUTHENTICATED', 401);
  return p;
});

export function bearer(headers: Record<string, unknown>): string | null {
  const h = headers['authorization'];
  if (typeof h !== 'string') return null;
  const m = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(h);
  return m ? m[1]! : null;
}
