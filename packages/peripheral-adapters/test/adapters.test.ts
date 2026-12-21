import test from 'node:test';
import assert from 'node:assert/strict';
import { PinPadPending, PrinterPending, ScannerPending, sanitizeHealth, assertPeripheralAllowed } from '../src/index.js';

test('pending peripherals expose no assumed capability or protocol', async () => {
  for (const adapter of [new PinPadPending(), new PrinterPending(), new ScannerPending()]) {
    assert.deepEqual(adapter.capabilities().functions, []);
    const health = await adapter.checkHealth();
    assert.equal(health.status, 'NOT_CONFIGURED');
    assert.match(health.detail, /SDK|contrato|homologa/i);
  }
});

test('unhomologated hardware can never advertise ready functions', async () => {
  const adapters = [new PinPadPending(), new PrinterPending(), new ScannerPending()];
  for (const adapter of adapters) {
    const caps = adapter.capabilities();
    const health = await adapter.checkHealth();
    assert.equal(caps.simulated, false);
    assert.equal(caps.functions.length, 0);
    assert.notEqual(health.status, 'READY');
  }
});

test('health is sanitized and bounded', () => {
  const out = sanitizeHealth({ adapterId: '<script>', kind: 'PIN_PAD', status: 'READY', detail: 'ok\nsecret', checkedAt: '2026-12-20T00:00:00Z' });
  assert.equal(out.adapterId, 'UNKNOWN');
  assert.equal(out.detail, 'ok secret');
});

test('simulated peripherals cannot run in production', () => {
  const fake = { capabilities: () => ({ simulated: true }) } as never;
  assert.throws(() => assertPeripheralAllowed(fake, { production: true }), /FORBIDDEN_IN_PRODUCTION/);
});
