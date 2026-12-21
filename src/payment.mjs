// The only implementation in this foundation is deliberately a simulator.
// No real PSP traffic, card data, QR code or money movement.
export class Simulator {
  id = 'SIMULATOR';
  capabilities = Object.freeze(['PIX', 'CREDIT', 'DEBIT']);
  start({ paymentId, amountMinor, method, scenario }) {
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || !this.capabilities.includes(method)) throw new Error('INVALID_PAYMENT');
    const results = { approved: 'CONFIRMED', declined: 'DECLINED', unknown: 'UNKNOWN' };
    if (!Object.hasOwn(results, scenario)) throw new Error('INVALID_SCENARIO');
    return { providerReference: 'SIM-' + paymentId, status: results[scenario] };
  }
  // No fabricated recovery of an unknown transaction.
  recover() { return { status: 'UNKNOWN' }; }
}
