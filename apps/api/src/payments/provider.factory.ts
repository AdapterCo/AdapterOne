import { assertProviderAllowed, type PaymentProvider } from '@adapter/payment-adapters';
import type { Capabilities, HealthReport, ProviderResult } from '@adapter/payment-adapters';
import type { Config } from '../config.js';

/** No provider configured: no payment method is offered and nothing can be charged. */
class NoPaymentProvider implements PaymentProvider {
  capabilities(): Capabilities {
    return { providerId: 'NONE', kind: 'SERVER', methods: [], supportsQuery: false, supportsCancel: false, supportsRefund: false, requiresConfirmation: false, supportsReconciliation: false, simulated: false };
  }
  async checkHealth(): Promise<HealthReport> { return { status: 'NOT_CONFIGURED', detail: 'Nenhum provedor de pagamento habilitado.' }; }
  async start(): Promise<ProviderResult> { throw new Error('NO_PROVIDER'); }
  async query(): Promise<ProviderResult> { return { status: 'UNKNOWN', providerReference: null, resultCode: 'NO_PROVIDER' }; }
}

/**
 * The development simulator lives in a separate package that is a devDependency of the API;
 * it is loaded dynamically only outside production, so production images do not contain it.
 */
export async function createPaymentProvider(cfg: Config): Promise<PaymentProvider> {
  let provider: PaymentProvider;
  if (cfg.paymentProvider === 'simulator') {
    if (cfg.production) throw new Error('SIMULATOR_FORBIDDEN_IN_PRODUCTION');
    const mod = await import('@adapter/payment-simulator');
    provider = new mod.SimulatorProvider({ production: cfg.production });
  } else {
    provider = new NoPaymentProvider();
  }
  assertProviderAllowed(provider, { production: cfg.production });
  return provider;
}
