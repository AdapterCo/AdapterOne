/**
 * DEVELOPMENT ONLY. Simulated SERVER-kind provider used until PayGo/PSP
 * documentation and homologation environments are available.
 *
 * - Refuses to construct in production.
 * - Moves no money, renders no real QR code, touches no card data.
 * - Deterministic scenarios exercise the orchestrator's uncertain paths
 *   (unknown, timeout, late approval) without fabricating results elsewhere.
 */
import type { Capabilities, HealthReport, PaymentProvider, ProviderResult, StartRequest } from '@adapter/payment-adapters';

export type Scenario = 'approved' | 'declined' | 'unknown' | 'unknown_then_approved' | 'unknown_then_declined' | 'timeout';
const SCENARIOS: readonly Scenario[] = ['approved', 'declined', 'unknown', 'unknown_then_approved', 'unknown_then_declined', 'timeout'];

export class SimulatorProvider implements PaymentProvider {
  private readonly outcomes = new Map<string, ProviderResult>();
  private readonly started = new Set<string>();
  constructor(private readonly opts: { production: boolean; timeoutMs?: number }) {
    if (opts.production) throw new Error('SIMULATOR_FORBIDDEN_IN_PRODUCTION');
  }
  capabilities(): Capabilities {
    return {
      providerId: 'SIMULATOR', kind: 'SERVER', methods: ['PIX', 'DEBIT', 'CREDIT'], supportsQuery: true,
      supportsCancel: false, supportsRefund: false, requiresConfirmation: false, supportsReconciliation: false, simulated: true,
    };
  }
  async checkHealth(): Promise<HealthReport> { return { status: 'READY', detail: 'Simulador de desenvolvimento' }; }

  async start(req: StartRequest): Promise<ProviderResult> {
    if (!Number.isSafeInteger(req.amountMinor) || req.amountMinor <= 0) throw new Error('INVALID_AMOUNT');
    if (!this.capabilities().methods.includes(req.method)) throw new Error('INVALID_METHOD');
    const scenario = (req.simulationScenario ?? 'approved') as Scenario;
    if (!SCENARIOS.includes(scenario)) throw new Error('INVALID_SCENARIO');
    // Provider-side idempotency: same paymentId never produces a second charge.
    if (this.started.has(req.paymentId)) return this.query(req.paymentId);
    this.started.add(req.paymentId);
    const ref = 'SIM-' + req.paymentId.slice(0, 8).toUpperCase();
    const final = (status: ProviderResult['status'], code: string): ProviderResult => ({ status, providerReference: ref, resultCode: code, receipt: null });
    switch (scenario) {
      case 'approved': this.outcomes.set(req.paymentId, final('CONFIRMED', 'SIM_APPROVED')); break;
      case 'declined': this.outcomes.set(req.paymentId, final('DECLINED', 'SIM_DECLINED')); break;
      case 'unknown': this.outcomes.set(req.paymentId, final('UNKNOWN', 'SIM_UNKNOWN')); return final('UNKNOWN', 'SIM_UNKNOWN');
      case 'unknown_then_approved': this.outcomes.set(req.paymentId, final('CONFIRMED', 'SIM_LATE_APPROVED')); return final('UNKNOWN', 'SIM_UNKNOWN');
      case 'unknown_then_declined': this.outcomes.set(req.paymentId, final('DECLINED', 'SIM_LATE_DECLINED')); return final('UNKNOWN', 'SIM_UNKNOWN');
      case 'timeout':
        // The charge "went through" at the provider but the response is lost.
        this.outcomes.set(req.paymentId, final('CONFIRMED', 'SIM_APPROVED_AFTER_TIMEOUT'));
        await new Promise(r => setTimeout(r, this.opts.timeoutMs ?? 10));
        throw new Error('SIMULATED_NETWORK_TIMEOUT');
    }
    return this.outcomes.get(req.paymentId)!;
  }

  async query(paymentId: string): Promise<ProviderResult> {
    return this.outcomes.get(paymentId) ?? { status: 'UNKNOWN', providerReference: null, resultCode: 'SIM_NOT_FOUND' };
  }
}
