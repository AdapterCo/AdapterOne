'use server';
import { redirect, unstable_rethrow } from 'next/navigation';
import QRCode from 'qrcode';
import type { ActionResult } from '@/components/ActionForm';
import { api, ApiError, describe } from '@/lib/api';
import { ROLE } from '@/lib/format';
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
    if (s.mustChangePassword) next = '/password';
    else if (!s.activeTenantId) next = '/tenants';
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

/** GUAUTH-007: own password change. `forced` comes from the first-access page and goes on to the panel. */
export async function changePasswordAction(_: ActionResult | null, d: FormData): Promise<ActionResult> {
  const currentPassword = String(d.get('currentPassword') ?? '');
  const newPassword = String(d.get('newPassword') ?? '');
  if (newPassword.length < 12) return { ok: false, message: 'A nova senha precisa ter pelo menos 12 caracteres.' };
  if (newPassword.length > 128) return { ok: false, message: 'A nova senha pode ter no máximo 128 caracteres.' };
  if (newPassword !== String(d.get('confirmPassword') ?? '')) return { ok: false, message: 'A confirmação não é igual à nova senha.' };
  try {
    await api('POST', '/v1/admin/auth/password', { currentPassword, newPassword });
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof ApiError && e.code === 'FORBIDDEN') return { ok: false, message: 'Senha atual incorreta.' };
    if (e instanceof ApiError && /differ/.test(e.message)) return { ok: false, message: 'A nova senha precisa ser diferente da atual.' };
    if (e instanceof ApiError && /e-mail/.test(e.message)) return { ok: false, message: 'A nova senha não pode conter o seu e-mail.' };
    return { ok: false, message: describe(e) };
  }
  if (d.get('forced') === '1') redirect('/');
  return { ok: true, message: 'Senha alterada. As outras sessões desta conta foram encerradas.' };
}

/** MFA rotation state shown by the client component; the key and the QR are shown once and never stored here. */
export type MfaRotationState =
  | { step: 'start'; error?: string }
  | { step: 'confirm'; qr: string; secret: string; expiresAt: string; error?: string }
  | { step: 'done' };

export async function mfaRotationAction(prev: MfaRotationState, d: FormData): Promise<MfaRotationState> {
  const code = str(d, 'code');
  if (prev.step === 'confirm') {
    try {
      await api('POST', '/v1/admin/auth/mfa/rotation/confirm', { code });
      return { step: 'done' };
    } catch (e) {
      unstable_rethrow(e);
      if (e instanceof ApiError && e.code === 'CONFLICT') return { step: 'start', error: 'O prazo para confirmar acabou. Comece de novo.' };
      const error = e instanceof ApiError && e.code === 'INVALID_MFA_CODE' ? 'Código inválido. Use o código do NOVO cadastro no aplicativo.' : describe(e);
      return { ...prev, error };
    }
  }
  try {
    const r = await api('POST', '/v1/admin/auth/mfa/rotation', { currentPassword: String(d.get('currentPassword') ?? ''), code });
    const qr = await QRCode.toDataURL(r.otpauthUri, { errorCorrectionLevel: 'M', margin: 2, width: 220 });
    return { step: 'confirm', qr, secret: r.secret, expiresAt: r.expiresAt };
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof ApiError && e.code === 'FORBIDDEN') return { step: 'start', error: 'Senha atual incorreta.' };
    if (e instanceof ApiError && e.code === 'INVALID_MFA_CODE') return { step: 'start', error: 'Código inválido ou já utilizado. Aguarde o próximo código do aplicativo atual.' };
    return { step: 'start', error: describe(e) };
  }
}

export type InviteState =
  | { step: 'start'; error?: string }
  | { step: 'form'; tenantName: string; name: string; email: string; role: string; qr: string; secret: string; error?: string }
  | { step: 'done' };

/** STAFF-001: accepts a team invite. The key and its QR live only in the page state of the invited person. */
export async function inviteAction(prev: InviteState, d: FormData): Promise<InviteState> {
  const token = str(d, 'token');
  const gone = 'Este convite não vale mais: já foi usado, cancelado ou venceu. Peça um novo ao proprietário.';
  if (prev.step === 'form') {
    const password = String(d.get('password') ?? '');
    if (password.length < 12) return { ...prev, error: 'A senha precisa ter pelo menos 12 caracteres.' };
    if (password !== String(d.get('confirm') ?? '')) return { ...prev, error: 'As duas senhas não são iguais.' };
    try {
      await api('POST', '/v1/admin/auth/invite/accept', { token, password, code: str(d, 'code') }, { anonymous: true });
      return { step: 'done' };
    } catch (e) {
      unstable_rethrow(e);
      if (e instanceof ApiError && e.code === 'NOT_FOUND') return { step: 'start', error: gone };
      if (e instanceof ApiError && e.code === 'CONFLICT') return { step: 'start', error: 'Já existe uma conta com este e-mail. Fale com o proprietário.' };
      if (e instanceof ApiError && e.code === 'INVALID_MFA_CODE') return { ...prev, error: 'Código inválido. Use o código atual do cadastro que você acabou de fazer.' };
      if (e instanceof ApiError && /e-mail/.test(e.message)) return { ...prev, error: 'A senha não pode conter o seu e-mail.' };
      return { ...prev, error: describe(e) };
    }
  }
  try {
    const r = await api('POST', '/v1/admin/auth/invite/start', { token }, { anonymous: true });
    const qr = await QRCode.toDataURL(r.otpauthUri, { errorCorrectionLevel: 'M', margin: 2, width: 200 });
    return { step: 'form', tenantName: r.tenantName, name: r.name, email: r.email, role: ROLE[r.role] ?? r.role, qr, secret: r.secret };
  } catch (e) {
    unstable_rethrow(e);
    return { step: 'start', error: e instanceof ApiError && ['NOT_FOUND', 'VALIDATION_FAILED'].includes(e.code) ? gone : describe(e) };
  }
}

export async function logoutAction() {
  const token = await getSessionToken();
  if (token) await api('POST', '/v1/admin/auth/logout', undefined, { token }).catch(() => undefined);
  await clearSession();
  redirect('/login');
}
