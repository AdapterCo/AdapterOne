'use server';
import { redirect, unstable_rethrow } from 'next/navigation';
import type { ActionResult } from '@/components/ActionForm';
import { api, describe } from '@/lib/api';
import { clearChallenge, clearSession, getChallenge, getSessionToken, setChallenge, setSessionToken } from '@/lib/session';

const str = (d: FormData, k: string) => String(d.get(k) ?? '').trim();

export async function loginAction(_: ActionResult | null, d: FormData): Promise<ActionResult> {
  try {
    const r = await api('POST', '/v1/admin/auth/login', { email: str(d, 'email'), password: String(d.get('password') ?? '') }, { anonymous: true });
    await setChallenge(r.challengeToken, r.expiresAt);
  } catch (e) {
    unstable_rethrow(e);
    return { ok: false, message: describe(e) };
  }
  redirect('/login/mfa');
}

export async function mfaAction(_: ActionResult | null, d: FormData): Promise<ActionResult> {
  const challenge = await getChallenge();
  if (!challenge) redirect('/login');
  let next = '/';
  try {
    const s = await api('POST', '/v1/admin/auth/mfa', { challengeToken: challenge, code: str(d, 'code') }, { anonymous: true });
    await clearChallenge();
    await setSessionToken(s.accessToken, s.expiresAt);
    if (!s.activeTenantId) next = '/tenants';
  } catch (e) {
    unstable_rethrow(e);
    return { ok: false, message: describe(e) };
  }
  redirect(next);
}

export async function selectTenantAction(_: ActionResult | null, d: FormData): Promise<ActionResult> {
  try {
    const s = await api('POST', '/v1/admin/auth/tenant', { tenantId: str(d, 'tenantId') });
    await setSessionToken(s.accessToken, s.expiresAt);
  } catch (e) {
    unstable_rethrow(e);
    return { ok: false, message: describe(e) };
  }
  redirect('/');
}

export async function logoutAction() {
  const token = await getSessionToken();
  if (token) await api('POST', '/v1/admin/auth/logout', undefined, { token }).catch(() => undefined);
  await clearSession();
  redirect('/login');
}
