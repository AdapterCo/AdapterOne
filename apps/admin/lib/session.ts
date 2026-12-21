import 'server-only';
import { cookies } from 'next/headers';

const secure = process.env.NODE_ENV === 'production';
// __Host- prefix (Secure, Path=/, no Domain) in production; plain name for http://localhost in development.
export const SESSION_COOKIE = secure ? '__Host-adapter_session' : 'adapter_session';
export const CHALLENGE_COOKIE = secure ? '__Host-adapter_mfa' : 'adapter_mfa';

const base = { httpOnly: true, secure, sameSite: 'strict' as const, path: '/' };

export async function getSessionToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}
export async function setSessionToken(token: string, expiresAt: string) {
  (await cookies()).set(SESSION_COOKIE, token, { ...base, expires: new Date(expiresAt) });
}
export async function clearSession() {
  const c = await cookies();
  c.delete(SESSION_COOKIE);
  c.delete(CHALLENGE_COOKIE);
}
export async function getChallenge() {
  return (await cookies()).get(CHALLENGE_COOKIE)?.value ?? null;
}
export async function setChallenge(token: string, expiresAt: string) {
  (await cookies()).set(CHALLENGE_COOKIE, token, { ...base, expires: new Date(expiresAt) });
}
export async function clearChallenge() {
  (await cookies()).delete(CHALLENGE_COOKIE);
}
