import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransition, sanitizeResult, orderStatusFor, isBlocking, PayGoTefPending, PixPspPending,
  assertProviderAllowed, ProviderUnavailableError, type PaymentProvider,
} from '../src/index.js';

test('final states cannot regress', () => {
  assert.equal(canTransition('CONFIRMED', 'DECLINED'), false);
  assert.equal(canTransition('CONFIRMED', 'PENDING'), false);
  assert.equal(canTransition('DECLINED', 'CONFIRMED'), false);
  assert.equal(canTransition('UNKNOWN', 'CONFIRMED'), true);
  assert.equal(canTransition('PENDING', 'UNKNOWN'), true);
  assert.equal(canTransition('CONFIRMED', 'REVERSAL_PENDING'), true);
});

test('uncertain states block a new charge', () => {
  for (const s of ['PENDING', 'UNKNOWN', 'AUTHORIZED', 'CONFIRMATION_PENDING'] as const) assert.equal(isBlocking(s), true);
  for (const s of ['DECLINED', 'CANCELLED'] as const) assert.equal(isBlocking(s), false);
  assert.equal(orderStatusFor('UNKNOWN'), 'PAYMENT_UNKNOWN');
  assert.equal(orderStatusFor('CONFIRMED'), 'PAID');
  assert.equal(orderStatusFor('DECLINED'), 'AWAITING_PAYMENT');
});

test('sanitizer drops sensitive or malformed fields', () => {
  const out = sanitizeResult({
    status: 'CONFIRMED', providerReference: 'NSU-123', resultCode: 'APPROVED',
    receipt: { maskedPan: '4111111111111111', brand: 'VISA', nsu: '000123', authorizationCode: 'A1B2C3' },
  });
  assert.equal(out.receipt?.maskedPan, undefined, 'full PAN must never pass');
  assert.equal(out.receipt?.brand, 'VISA');
  const masked = sanitizeResult({ status: 'CONFIRMED', providerReference: 'x', resultCode: null, receipt: { maskedPan: '411111******1111' } });
  assert.equal(masked.receipt?.maskedPan, '411111******1111');
  const injected = sanitizeResult({ status: 'CONFIRMED', providerReference: '<script>', resultCode: 'ok; drop', receipt: null });
  assert.equal(injected.providerReference, null);
  assert.equal(injected.resultCode, null);
  const bogus = sanitizeResult({ status: 'PAID' as never, providerReference: null, resultCode: null });
  assert.equal(bogus.status, 'UNKNOWN');
});

test('pending providers declare no capability and never fabricate results', async () => {
  for (const p of [new PayGoTefPending(), new PixPspPending()] as PaymentProvider[]) {
    assert.deepEqual(p.capabilities().methods, []);
    assert.equal((await p.checkHealth()).status, 'NOT_CONFIGURED');
    await assert.rejects(() => p.start({} as never), ProviderUnavailableError);
  }
});

test('simulated providers are refused in production', () => {
  const fake = { capabilities: () => ({ simulated: true }) } as unknown as PaymentProvider;
  assert.throws(() => assertProviderAllowed(fake, { production: true }), /FORBIDDEN_IN_PRODUCTION/);
  assert.doesNotThrow(() => assertProviderAllowed(fake, { production: false }));
});
