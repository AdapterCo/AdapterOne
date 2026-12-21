/**
 * Payment provider abstraction (docs/02-pagamentos.md).
 *
 * Invariants enforced at this layer:
 * - Requests carry only server-derived values (amount comes from the order).
 * - Responses carry only non-sensitive, allowlisted fields. Raw provider payloads
 *   are never returned, serialized or logged.
 * - Capabilities are declared, never assumed.
 * - An adapter MUST NOT fabricate a final status. When in doubt it returns UNKNOWN.
 */

export type Method = 'PIX' | 'DEBIT' | 'CREDIT';
export type AttemptStatus =
  | 'CREATED' | 'PENDING' | 'AUTHORIZED' | 'CONFIRMATION_PENDING' | 'CONFIRMED'
  | 'DECLINED' | 'CANCELLED' | 'UNKNOWN' | 'REVERSAL_PENDING' | 'REVERSED';

export type ProviderKind =
  /** Backend talks to the provider (Pix PSP direct, development simulator). */
  | 'SERVER'
  /** Payment runs on the terminal through a local TEF client + Pin Pad (e.g. PayGo). */
  | 'TERMINAL';

export interface Capabilities {
  providerId: string;
  kind: ProviderKind;
  methods: readonly Method[];
  supportsQuery: boolean;
  supportsCancel: boolean;
  supportsRefund: boolean;
  requiresConfirmation: boolean;
  supportsReconciliation: boolean;
  /** True only for the development simulator. Production startup refuses such providers. */
  simulated: boolean;
}

export interface StartRequest {
  paymentId: string;
  orderId: string;
  tenantId: string;
  deviceId: string;
  providerAccountRef: string | null;
  amountMinor: number;
  currency: 'BRL';
  method: Method;
  idempotencyKey: string;
  expiresAt: Date;
  /** Opaque, development-only hint. Real adapters must ignore it. */
  simulationScenario?: string;
}

export interface ProviderResult {
  status: AttemptStatus;
  /** Non-sensitive provider reference (NSU/TID/txid/etc). Never card data. */
  providerReference: string | null;
  /** Normalized result code, e.g. "APPROVED", "DECLINED_51", "TIMEOUT". */
  resultCode: string | null;
  /** Sanitized receipt lines only (masked; allowlisted). */
  receipt?: SanitizedReceipt | null;
}

export interface SanitizedReceipt {
  brand?: string;
  maskedPan?: string;
  authorizationCode?: string;
  nsu?: string;
  acquirer?: string;
}

export interface HealthReport { status: 'READY' | 'NOT_CONFIGURED' | 'DEGRADED' | 'UNAVAILABLE'; detail: string }

export interface RefundRequest { paymentId: string; providerReference: string; amountMinor: number; idempotencyKey: string; reason: string }
export interface RefundResult { status: 'REQUESTED' | 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'UNKNOWN'; providerReference: string | null }

export interface PaymentProvider {
  capabilities(): Capabilities;
  checkHealth(): Promise<HealthReport>;
  start(req: StartRequest): Promise<ProviderResult>;
  /** Ask the provider for the current state of a previous attempt. */
  query(paymentId: string, providerReference: string | null): Promise<ProviderResult>;
  confirm?(paymentId: string, providerReference: string): Promise<ProviderResult>;
  cancel?(paymentId: string, providerReference: string | null): Promise<ProviderResult>;
  refund?(req: RefundRequest): Promise<RefundResult>;
}

export class ProviderUnavailableError extends Error {
  constructor(public readonly providerId: string, reason: string) {
    super(`${providerId}: ${reason}`);
    this.name = 'ProviderUnavailableError';
  }
}

// ---------------- state machine ----------------
const TRANSITIONS: Record<AttemptStatus, readonly AttemptStatus[]> = {
  CREATED: ['PENDING', 'CANCELLED', 'UNKNOWN', 'DECLINED'],
  PENDING: ['AUTHORIZED', 'CONFIRMATION_PENDING', 'CONFIRMED', 'DECLINED', 'CANCELLED', 'UNKNOWN'],
  AUTHORIZED: ['CONFIRMATION_PENDING', 'CONFIRMED', 'CANCELLED', 'UNKNOWN', 'REVERSAL_PENDING'],
  CONFIRMATION_PENDING: ['CONFIRMED', 'UNKNOWN', 'REVERSAL_PENDING', 'CANCELLED'],
  UNKNOWN: ['CONFIRMED', 'DECLINED', 'CANCELLED', 'REVERSAL_PENDING', 'REVERSED', 'AUTHORIZED'],
  CONFIRMED: ['REVERSAL_PENDING'],
  REVERSAL_PENDING: ['REVERSED', 'UNKNOWN', 'CONFIRMED'],
  DECLINED: [],
  CANCELLED: [],
  REVERSED: [],
};
export function canTransition(from: AttemptStatus, to: AttemptStatus): boolean {
  return from === to || TRANSITIONS[from].includes(to);
}
export const FINAL_STATUSES: readonly AttemptStatus[] = ['CONFIRMED', 'DECLINED', 'CANCELLED', 'REVERSED'];
/** A new charge for the same order is forbidden while any attempt is in one of these states. */
export const BLOCKING_STATUSES: readonly AttemptStatus[] = [
  'CREATED', 'PENDING', 'AUTHORIZED', 'CONFIRMATION_PENDING', 'UNKNOWN', 'REVERSAL_PENDING',
];
export function isBlocking(s: AttemptStatus) { return BLOCKING_STATUSES.includes(s); }

/** Map an attempt status to the order status the orchestrator should persist. */
export function orderStatusFor(s: AttemptStatus): 'PAID' | 'AWAITING_PAYMENT' | 'PAYMENT_PENDING' | 'PAYMENT_UNKNOWN' {
  switch (s) {
    case 'CONFIRMED': return 'PAID';
    case 'DECLINED': case 'CANCELLED': case 'REVERSED': return 'AWAITING_PAYMENT';
    case 'CREATED': case 'PENDING': case 'AUTHORIZED': case 'CONFIRMATION_PENDING': return 'PAYMENT_PENDING';
    default: return 'PAYMENT_UNKNOWN';
  }
}

// ---------------- sanitization ----------------
const SAFE_REF = /^[A-Za-z0-9._:-]{1,80}$/;
const SAFE_CODE = /^[A-Z0-9_]{1,40}$/;
/** Masked PAN allowed only as first6/last4 at most, e.g. "411111******1111" or "****1111". */
const MASKED_PAN = /^(\d{0,6})\*{4,}(\d{4})$/;

export function sanitizeResult(raw: ProviderResult): ProviderResult {
  const status = raw.status;
  if (!(status in TRANSITIONS)) return { status: 'UNKNOWN', providerReference: null, resultCode: 'INVALID_PROVIDER_STATUS' };
  const providerReference = raw.providerReference && SAFE_REF.test(raw.providerReference) ? raw.providerReference : null;
  const resultCode = raw.resultCode && SAFE_CODE.test(raw.resultCode) ? raw.resultCode : null;
  return { status, providerReference, resultCode, receipt: sanitizeReceipt(raw.receipt ?? null) };
}

export function sanitizeReceipt(r: SanitizedReceipt | null): SanitizedReceipt | null {
  if (!r) return null;
  const out: SanitizedReceipt = {};
  if (r.brand && /^[A-Za-z ]{2,20}$/.test(r.brand)) out.brand = r.brand;
  if (r.maskedPan && MASKED_PAN.test(r.maskedPan)) out.maskedPan = r.maskedPan;
  if (r.authorizationCode && /^[A-Za-z0-9]{1,12}$/.test(r.authorizationCode)) out.authorizationCode = r.authorizationCode;
  if (r.nsu && /^[0-9]{1,20}$/.test(r.nsu)) out.nsu = r.nsu;
  if (r.acquirer && /^[A-Za-z0-9 ]{2,30}$/.test(r.acquirer)) out.acquirer = r.acquirer;
  return out;
}

// ---------------- providers pending homologation ----------------
/**
 * PayGo TEF + Gertec PPC930 (TERMINAL kind).
 *
 * BLOCKED: no official kit, contract, matrix, DLL/AAR or sandbox has been provided.
 * Nothing here talks to PayGo. The real adapter will run on the terminal (Flutter
 * native plugin) per the official kit; the backend records attempts and reconciles.
 * See docs/adr/0004-pagamentos.md.
 */
export class PayGoTefPending implements PaymentProvider {
  capabilities(): Capabilities {
    return {
      providerId: 'PAYGO_TEF', kind: 'TERMINAL', methods: [], supportsQuery: false, supportsCancel: false,
      supportsRefund: false, requiresConfirmation: false, supportsReconciliation: false, simulated: false,
    };
  }
  async checkHealth(): Promise<HealthReport> { return { status: 'NOT_CONFIGURED', detail: 'Aguardando kit oficial, contrato e homologação PayGo.' }; }
  async start(): Promise<ProviderResult> { throw new ProviderUnavailableError('PAYGO_TEF', 'not homologated'); }
  async query(): Promise<ProviderResult> { throw new ProviderUnavailableError('PAYGO_TEF', 'not homologated'); }
}

/**
 * Pix via direct PSP integration (SERVER kind). BLOCKED until a PSP is selected
 * and its official API, webhook authentication (mTLS/signature) and sandbox are available.
 */
export class PixPspPending implements PaymentProvider {
  capabilities(): Capabilities {
    return {
      providerId: 'PIX_PSP', kind: 'SERVER', methods: [], supportsQuery: false, supportsCancel: false,
      supportsRefund: false, requiresConfirmation: false, supportsReconciliation: false, simulated: false,
    };
  }
  async checkHealth(): Promise<HealthReport> { return { status: 'NOT_CONFIGURED', detail: 'PSP Pix não selecionado/homologado.' }; }
  async start(): Promise<ProviderResult> { throw new ProviderUnavailableError('PIX_PSP', 'not selected'); }
  async query(): Promise<ProviderResult> { throw new ProviderUnavailableError('PIX_PSP', 'not selected'); }
}

/** Throws if a simulated provider would be used in a production environment. */
export function assertProviderAllowed(p: PaymentProvider, env: { production: boolean }) {
  if (env.production && p.capabilities().simulated) {
    throw new Error('SIMULATED_PROVIDER_FORBIDDEN_IN_PRODUCTION');
  }
}
