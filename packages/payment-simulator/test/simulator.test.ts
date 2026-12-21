import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulatorProvider } from '../src/index.js';

const req = (scenario: string, paymentId: string = crypto.randomUUID()) => ({
  paymentId, orderId: crypto.randomUUID(), tenantId: crypto.randomUUID(), deviceId: crypto.randomUUID(),
  providerAccountRef: null, amountMinor: 1990, currency: 'BRL' as const, method: 'PIX' as const,
  idempotencyKey: 'k'.repeat(16), expiresAt: new Date(), simulationScenario: scenario,
});

test('refuses production', () => {
  assert.throws(() => new SimulatorProvider({ production: true }), /FORBIDDEN_IN_PRODUCTION/);
});

test('scenarios and late resolution via query', async () => {
  const s = new SimulatorProvider({ production: false });
  assert.equal((await s.start(req('approved'))).status, 'CONFIRMED');
  assert.equal((await s.start(req('declined'))).status, 'DECLINED');
  const late = req('unknown_then_approved');
  assert.equal((await s.start(late)).status, 'UNKNOWN');
  assert.equal((await s.query(late.paymentId)).status, 'CONFIRMED');
  const lost = req('timeout');
  await assert.rejects(() => s.start(lost), /TIMEOUT/);
  assert.equal((await s.query(lost.paymentId)).status, 'CONFIRMED');
  assert.equal((await s.query(crypto.randomUUID())).status, 'UNKNOWN');
});

test('same payment id is never charged twice', async () => {
  const s = new SimulatorProvider({ production: false });
  const r = req('approved');
  const a = await s.start(r);
  const b = await s.start({ ...r, simulationScenario: 'declined' });
  assert.deepEqual(a, b);
});
