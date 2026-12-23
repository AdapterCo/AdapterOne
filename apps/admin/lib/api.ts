import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getSessionToken } from './session';

/**
 * Server-side API client (BFF). The browser never sees the API token or the API origin;
 * every authorization decision is made by the API, this layer only forwards the session.
 */
const API = (process.env.ADMIN_API_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message?: string) {
    super(message ?? code);
  }
}

/**
 * Client IP as set by the gateway (single X-Forwarded-For value, or X-Real-IP). Forwarded so the API rate-limits and
 * audits per client instead of per admin container; the API only honours it from peers listed in TRUST_PROXY.
 */
async function clientIp(): Promise<string | null> {
  try {
    const h = await headers();
    const ip = (h.get('x-forwarded-for')?.split(',')[0] ?? h.get('x-real-ip') ?? '').trim();
    return /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : null;
  } catch {
    return null; // outside a request (never expected for API calls)
  }
}

export async function api<T = any>(method: string, path: string, body?: unknown, opts: { token?: string | null; anonymous?: boolean } = {}): Promise<T> {
  const token = opts.anonymous ? null : (opts.token ?? (await getSessionToken()));
  if (!opts.anonymous && !token) redirect('/login');
  const ip = await clientIp();
  let r: Response;
  try {
    r = await fetch(API + path, {
      method,
      cache: 'no-store',
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(ip ? { 'x-forwarded-for': ip } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ApiError(503, 'API_UNAVAILABLE', 'API indisponível');
  }
  const text = await r.text();
  const data = text ? JSON.parse(text) : null;
  if (!r.ok) {
    if (r.status === 401 && !opts.anonymous) redirect('/login?expired=1');
    throw new ApiError(r.status, data?.error ?? 'ERROR', data?.message);
  }
  return data as T;
}

const MESSAGES: Record<string, string> = {
  VALIDATION_FAILED: 'Dados inválidos. Revise os campos.',
  FORBIDDEN: 'Seu papel não permite esta ação.',
  NOT_FOUND: 'Registro não encontrado.',
  CONFLICT: 'Conflito com um registro existente.',
  VERSION_CONFLICT: 'O registro foi alterado por outra pessoa. Recarregue a página.',
  COUPON_INVALID: 'Cupom não aplicável.',
  PAYMENT_BLOCKED: 'Há pagamento pendente ou incerto neste PDV. Resolva em Incidentes antes de encerrar o turno.',
  INSUFFICIENT_STOCK: 'Estoque insuficiente (o ajuste ficaria abaixo do reservado).',
  RATE_LIMITED: 'Muitas tentativas. Aguarde um pouco.',
  UNAUTHENTICATED: 'Credenciais inválidas.',
  INVALID_MFA_CODE: 'Código inválido ou já utilizado.',
  PASSWORD_CHANGE_REQUIRED: 'Troque a senha inicial antes de continuar.',
  API_UNAVAILABLE: 'API indisponível. Tente novamente.',
};
export function describe(e: unknown): string {
  if (e instanceof ApiError) return MESSAGES[e.code] ?? `Erro: ${e.code}`;
  return 'Erro inesperado.';
}
