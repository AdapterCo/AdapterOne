import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/index.js';

test('order request rejects client-supplied price, tenant and total', () => {
  const variantId = '6f1c1d4e-8a6b-4c3e-9f1a-2b3c4d5e6f70';
  assert.equal(C.OrderCreateRequest.safeParse({ items: [{ variantId, quantity: 1 }] }).success, true);
  for (const bad of [
    { items: [{ variantId, quantity: 1, priceMinor: 1 }] },
    { items: [{ variantId, quantity: 1 }], totalMinor: 1 },
    { items: [{ variantId, quantity: 1 }], tenantId: variantId },
    { items: [{ variantId, quantity: 0 }] },
    { items: [{ variantId, quantity: 1.5 }] },
    { items: [{ variantId: "' OR 1=1", quantity: 1 }] },
    { items: [] },
  ]) assert.equal(C.OrderCreateRequest.safeParse(bad).success, false, JSON.stringify(bad));
});

test('CNPJ: check digits, numeric and alphanumeric', () => {
  for (const ok of ['11222333000181', '12ABC34501DE35']) assert.equal(C.isCnpj(ok), true, ok);
  for (const bad of ['11222333000182', '12ABC34501DE36', '00000000000000', '1122233300018', '12abc34501de35', '12ABC34501DEAB']) assert.equal(C.isCnpj(bad), false, bad);
});

test('payment intent cannot carry amount or status', () => {
  assert.equal(C.PaymentIntentRequest.safeParse({ method: 'PIX' }).success, true);
  assert.equal(C.PaymentIntentRequest.safeParse({ method: 'PIX', amountMinor: 1 }).success, false);
  assert.equal(C.PaymentIntentRequest.safeParse({ method: 'PIX', status: 'CONFIRMED' }).success, false);
  assert.equal(C.PaymentIntentRequest.safeParse({ method: 'CASH' }).success, false);
});

test('money is integer minor units', () => {
  assert.equal(C.PositiveMoneyMinor.safeParse(1990).success, true);
  assert.equal(C.PositiveMoneyMinor.safeParse(19.9).success, false);
  assert.equal(C.PositiveMoneyMinor.safeParse(0).success, false);
});

test('idempotency key format', () => {
  assert.equal(C.IdempotencyKey.safeParse('a'.repeat(15)).success, false);
  assert.equal(C.IdempotencyKey.safeParse('order-2026-12-20-0001').success, true);
  assert.equal(C.IdempotencyKey.safeParse('bad key with spaces!').success, false);
});

test('device heartbeat accepts only sanitized health fields', () => {
  const valid = {
    appVersion: '0.2.0', pinpad: 'NOT_CONFIGURED', printer: 'NOT_CONFIGURED',
    scanner: 'UNKNOWN', connectivity: 'ONLINE', pendingLocalEvents: 0,
  };
  assert.equal(C.DeviceHeartbeatRequest.safeParse(valid).success, true);
  assert.equal(C.DeviceHeartbeatRequest.safeParse({ ...valid, tenantId: 'attacker' }).success, false);
  assert.equal(C.DeviceHeartbeatRequest.safeParse({ ...valid, connectivity: 'CONNECTED' }).success, false);
  assert.equal(C.DeviceHeartbeatRequest.safeParse({ ...valid, pendingLocalEvents: -1 }).success, false);
});

test('shift contract and required error are explicit', () => {
  const id = '6f1c1d4e-8a6b-4c3e-9f1a-2b3c4d5e6f70';
  const shift = {
    id, branchId: id, deviceId: id, operatorId: id, status: 'OPEN',
    openedAt: '2026-12-20T12:00:00.000Z', closedAt: null,
  };
  assert.equal(C.Shift.safeParse(shift).success, true);
  assert.equal(C.Shift.safeParse({ ...shift, status: 'PENDING' }).success, false);
  assert.equal(C.ApiError.safeParse({ error: 'SHIFT_REQUIRED', correlationId: id }).success, true);
});
