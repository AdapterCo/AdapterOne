import 'server-only';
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

export async function api<T = any>(method: string, path: string, body?: unknown, opts: { token?: string | null; anonymous?: boolean } = {}): Promise<T> {
  const token = opts.anonymous ? null : (opts.token ?? (await getSessionToken()));
  if (!opts.anonymous && !token) redirect('/login');
  let r: Response;
  try {
    r = await fetch(API + path, {
      method,
      cache: 'no-store',
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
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
  API_UNAVAILABLE: 'API indisponível. Tente novamente.',
};
export function describe(e: unknown): string {
  if (e instanceof ApiError) return MESSAGES[e.code] ?? `Erro: ${e.code}`;
  return 'Erro inesperado.';
}
