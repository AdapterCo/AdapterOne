import 'server-only';
import { cookies } from 'next/headers';

const secure = process.env.NODE_ENV === 'production';
// __Host- prefix (Secure, Path=/, no Domain) in production; plain name for http://localhost in development.
export const SESSION_COOKIE = secure ? '__Host-adapter_session' : 'adapter_session';
export const CHALLENGE_COOKIE = secure ? '__Host-adapter_mfa' : 'adapter_mfa';

/** Last store picked in the top bar: a display preference, never an authorization. */
const BRANCH_COOKIE = secure ? '__Host-adapter_branch' : 'adapter_branch';

const base = { httpOnly: true, secure, sameSite: 'strict' as const, path: '/' };

/** `cookies().delete()` omits Secure, and browsers then ignore it for __Host- names. */
async function expire(name: string) {
  (await cookies()).set(name, '', { ...base, maxAge: 0 });
}

export async function getBranchPreference() {
  return (await cookies()).get(BRANCH_COOKIE)?.value ?? '';
}
export async function setBranchPreference(id: string) {
  if (id) (await cookies()).set(BRANCH_COOKIE, id, base);
  else await expire(BRANCH_COOKIE);
}
export async function getSessionToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}
export async function setSessionToken(token: string, expiresAt: string) {
  (await cookies()).set(SESSION_COOKIE, token, { ...base, expires: new Date(expiresAt) });
}
export async function clearSession() {
  await expire(SESSION_COOKIE);
  await expire(CHALLENGE_COOKIE);
  await expire(BRANCH_COOKIE);
}
export async function getChallenge() {
  return (await cookies()).get(CHALLENGE_COOKIE)?.value ?? null;
}
export async function setChallenge(token: string, expiresAt: string) {
  (await cookies()).set(CHALLENGE_COOKIE, token, { ...base, expires: new Date(expiresAt) });
}
export async function clearChallenge() {
  await expire(CHALLENGE_COOKIE);
}
