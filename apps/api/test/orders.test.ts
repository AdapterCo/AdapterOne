/** Orders: authoritative price snapshot, idempotency, one open order per device, no oversell, release-once. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { OrdersService } from '../src/orders/orders.service.js';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let T: Awaited<ReturnType<typeof buildTenant>>;

before(async () => {
  a = await startApi();
  T = await buildTenant(a, 'O', { stock: 5 });
});
after(async () => { await a.close(); });

const create = (token: string, items: unknown, k = key(), headers: Record<string, string> = {}) =>
  a.http('POST', '/v1/orders', { token, headers: { 'idempotency-key': k, ...headers }, body: { items } });
const stock = async (variant = T.variant) => {
  const ps = await a.http('GET', '/v1/admin/products', { token: T.admin });
  const v = ps.body.flatMap((p: any) => p.variants).find((x: any) => x.id === variant);
  return v.stock.find((s: any) => s.branchId === T.branchId) as { onHand: number; reserved: number };
};

test('quote and order use server prices; duplicate lines are merged; snapshot survives price change', async () => {
  const q = await a.http('POST', '/v1/orders/quote', { token: T.kiosk.token, body: { items: [{ variantId: T.variant, quantity: 1 }, { variantId: T.variant, quantity: 1 }, { variantId: T.variant2, quantity: 1 }] } });
  assert.equal(q.status, 200, JSON.stringify(q.body));
  assert.equal(q.body.totalMinor, 2290 * 2 + 3290);
  const o = await create(T.kiosk.token, [{ variantId: T.variant2, quantity: 1 }]);
  assert.equal(o.status, 201);
  assert.equal(o.body.items[0].unitPriceMinor, 3290);
  await a.http('PUT', '/v1/admin/prices', { token: T.admin, body: { branchId: T.branchId, variantId: T.variant2, amountMinor: 9990 } });
  const again = await a.http('GET', `/v1/orders/${o.body.id}`, { token: T.kiosk.token });
  assert.equal(again.body.totalMinor, 3290);
  assert.equal(again.body.items[0].unitPriceMinor, 3290);
  await a.http('PUT', '/v1/admin/prices', { token: T.admin, body: { branchId: T.branchId, variantId: T.variant2, amountMinor: 3290 } });
  assert.equal((await a.http('POST', `/v1/orders/${o.body.id}/cancel`, { token: T.kiosk.token })).body.status, 'CANCELLED');
});

test('idempotent create: replay returns same order, different body conflicts, missing key rejected', async () => {
  const k = key();
  const r1 = await create(T.kiosk.token, [{ variantId: T.variant, quantity: 1 }], k);
  const r2 = await create(T.kiosk.token, [{ variantId: T.variant, quantity: 1 }], k);
  assert.equal(r1.body.id, r2.body.id);
  assert.equal((await create(T.kiosk.token, [{ variantId: T.variant, quantity: 2 }], k)).body.error, 'IDEMPOTENCY_CONFLICT');
  const nokey = await a.http('POST', '/v1/orders', { token: T.kiosk.token, body: { items: [{ variantId: T.variant, quantity: 1 }] } });
  assert.equal(nokey.status, 400);
  // One open order per device.
  assert.equal((await create(T.kiosk.token, [{ variantId: T.variant, quantity: 1 }])).body.error, 'ACTIVE_ORDER_EXISTS');
  const before = await stock();
  // Cancel twice concurrently: stock released exactly once.
  const [c1, c2] = await Promise.all([
    a.http('POST', `/v1/orders/${r1.body.id}/cancel`, { token: T.kiosk.token }),
    a.http('POST', `/v1/orders/${r1.body.id}/cancel`, { token: T.kiosk.token }),
  ]);
  assert.ok([c1, c2].some(r => r.body.status === 'CANCELLED'));
  const after = await stock();
  assert.equal(after.reserved, before.reserved - 1);
  assert.equal(after.onHand, before.onHand);
});

test('concurrent orders from many devices never oversell', async () => {
  const s0 = await stock();
  const available = s0.onHand - s0.reserved;
  const devs: string[] = [];
  for (let i = 0; i < 4; i++) devs.push((await T.enroll('KIOSK', `Conc ${i}`)).token.accessToken as string);
  const rs = await Promise.all(devs.map(t => create(t, [{ variantId: T.variant, quantity: 2 }])));
  const ok = rs.filter(r => r.status === 201).length;
  assert.equal(ok, Math.floor(available / 2), JSON.stringify(rs.map(r => r.body.error ?? r.body.status)));
  assert.ok(rs.filter(r => r.status !== 201).every(r => r.body.error === 'INSUFFICIENT_STOCK'));
  const s1 = await stock();
  assert.ok(s1.reserved <= s1.onHand);
  assert.equal(s1.reserved, s0.reserved + ok * 2);
  // Stock cannot be adjusted below what is reserved.
  const adj = await a.http('POST', '/v1/admin/stock/adjustments', { token: T.admin, body: { branchId: T.branchId, variantId: T.variant, delta: -s1.onHand, reason: 'teste' } });
  assert.equal(adj.body.error, 'INSUFFICIENT_STOCK');
  // Expiry releases reservations of unpaid orders.
  await a.api.app.get(OrdersService).expireStale(0);
  assert.equal((await stock()).reserved, 0);
  for (let i = 0; i < rs.length; i++) {
    if (rs[i]!.status !== 201) continue;
    assert.equal((await a.http('GET', `/v1/orders/${rs[i]!.body.id}`, { token: devs[i]! })).body.status, 'CANCELLED');
  }
  const audit = await a.http('GET', '/v1/admin/audit', { token: T.admin });
  assert.ok(audit.body.some((e: any) => e.action === 'ORDER_CANCELLED' && e.actorType === 'SYSTEM'), JSON.stringify(audit.body[0]));
});

test('PDV requires an operator session; kiosk cannot open one; operator lockout after repeated failures', async () => {
  const items = [{ variantId: T.variant, quantity: 1 }];
  assert.equal((await create(T.pdv.token, items)).body.error, 'OPERATOR_REQUIRED');
  assert.equal((await create(T.pdv.token, items, key(), { 'x-operator-token': 'x'.repeat(43) })).body.error, 'OPERATOR_REQUIRED');
  const shift = await a.http('POST', '/v1/device/shift/open', { token: T.pdv.token, headers: { 'x-operator-token': T.pdv.operator } });
  assert.equal(shift.status, 201, JSON.stringify(shift.body));
  const ok = await create(T.pdv.token, items, key(), { 'x-operator-token': T.pdv.operator });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  await a.http('POST', `/v1/orders/${ok.body.id}/cancel`, { token: T.pdv.token, headers: { 'x-operator-token': T.pdv.operator } });
  assert.equal((await a.http('POST', '/v1/device/operator-sessions', { token: T.kiosk.token, body: { accessCode: T.accessCode } })).status, 403);
  const pdv2 = await T.enroll('PDV', 'Caixa lock');
  const tok = pdv2.token.accessToken as string;
  const wrong = T.accessCode === '999999' ? '888888' : '999999';
  for (let i = 0; i < 5; i++) {
    assert.equal((await a.http('POST', '/v1/device/operator-sessions', { token: tok, body: { accessCode: wrong } })).status, 401);
  }
  const locked = await a.http('POST', '/v1/device/operator-sessions', { token: tok, body: { accessCode: T.accessCode } });
  assert.equal(locked.status, 429);
  assert.equal(locked.body.error, 'TOO_MANY_ATTEMPTS');
});

test('POS shift opens once, is queryable, closes, and kiosk is forbidden', async () => {
  const open = await a.http('POST', '/v1/device/shift/open', { token: T.pdv.token, headers: { 'x-operator-token': T.pdv.operator } });
  assert.equal(open.status, 201, JSON.stringify(open.body));
  assert.equal(open.body.status, 'OPEN');
  const replay = await a.http('POST', '/v1/device/shift/open', { token: T.pdv.token, headers: { 'x-operator-token': T.pdv.operator } });
  assert.equal(replay.status, 201);
  assert.equal(replay.body.id, open.body.id);
  const current = await a.http('GET', '/v1/device/shift', { token: T.pdv.token, headers: { 'x-operator-token': T.pdv.operator } });
  assert.equal(current.body.id, open.body.id);
  const adminShifts = await a.http('GET', '/v1/admin/shifts', { token: T.admin });
  assert.equal(adminShifts.status, 200, JSON.stringify(adminShifts.body));
  assert.ok(adminShifts.body.some((item: any) => item.id === open.body.id));
  const filtered = await a.http('GET', `/v1/admin/shifts?branchId=${T.branchId}`, { token: T.admin });
  assert.equal(filtered.status, 200, JSON.stringify(filtered.body));
  assert.ok(filtered.body.every((item: any) => item.branchId === T.branchId));
  assert.equal((await a.http('GET', '/v1/admin/shifts?branchId=invalid', { token: T.admin })).status, 404);
  const kiosk = await a.http('POST', '/v1/device/shift/open', { token: T.kiosk.token });
  assert.equal(kiosk.status, 403);
  const closed = await a.http('POST', '/v1/device/shift/close', { token: T.pdv.token, headers: { 'x-operator-token': T.pdv.operator } });
  assert.equal(closed.status, 200);
  assert.equal(closed.body.status, 'CLOSED');
  assert.ok(closed.body.closedAt);
  const none = await a.http('GET', '/v1/device/shift', { token: T.pdv.token, headers: { 'x-operator-token': T.pdv.operator } });
  assert.equal(none.body, null);
  const reopen = await a.http('POST', '/v1/device/shift/open', { token: T.pdv.token, headers: { 'x-operator-token': T.pdv.operator } });
  assert.equal(reopen.status, 201);
  const order = await create(T.pdv.token, [{ variantId: T.variant, quantity: 1 }], key(), { 'x-operator-token': T.pdv.operator });
  assert.equal(order.status, 201, JSON.stringify(order.body));
  assert.equal((await a.http('POST', '/v1/device/shift/close', { token: T.pdv.token, headers: { 'x-operator-token': T.pdv.operator } })).status, 200);
  const payment = await a.http('POST', `/v1/orders/${order.body.id}/payment-intents`, {
    token: T.pdv.token,
    headers: { 'x-operator-token': T.pdv.operator, 'idempotency-key': key() },
    body: { method: 'PIX', simulation: { scenario: 'approved' } },
  });
  assert.equal(payment.body.error, 'SHIFT_REQUIRED');
});

test('POS shift cannot close while a payment is uncertain', async () => {
  const device = await T.enroll('PDV', 'Uncertain shift');
  const token = device.token.accessToken as string;
  const signIn = await a.http('POST', '/v1/device/operator-sessions', { token, body: { accessCode: T.accessCode } });
  assert.equal(signIn.status, 201, JSON.stringify(signIn.body));
  const operator = signIn.body.operatorToken as string;
  const headers = { 'x-operator-token': operator };
  const open = await a.http('POST', '/v1/device/shift/open', { token, headers });
  assert.equal(open.status, 201, JSON.stringify(open.body));
  const order = await create(token, [{ variantId: T.variant2, quantity: 1 }], key(), headers);
  assert.equal(order.status, 201, JSON.stringify(order.body));
  const payment = await a.http('POST', `/v1/orders/${order.body.id}/payment-intents`, {
    token,
    headers: { ...headers, 'idempotency-key': key() },
    body: { method: 'PIX', simulation: { scenario: 'timeout' } },
  });
  assert.equal(payment.body.status, 'UNKNOWN', JSON.stringify(payment.body));
  const close = await a.http('POST', '/v1/device/shift/close', { token, headers });
  assert.equal(close.status, 409, JSON.stringify(close.body));
  assert.equal(close.body.error, 'PAYMENT_BLOCKED');
});

test('concurrent shift close and payment start never leave a closed shift with an uncertain payment', async () => {
  const device = await T.enroll('PDV', 'Race');
  const token = device.token.accessToken as string;
  const signIn = await a.http('POST', '/v1/device/operator-sessions', { token, body: { accessCode: T.accessCode } });
  const headers = { 'x-operator-token': signIn.body.operatorToken as string };
  assert.equal((await a.http('POST', '/v1/device/shift/open', { token, headers })).status, 201);
  const order = await create(token, [{ variantId: T.variant2, quantity: 1 }], key(), headers);
  assert.equal(order.status, 201, JSON.stringify(order.body));
  for (let round = 0; round < 8; round++) {
    if (round > 0) assert.equal((await a.http('POST', '/v1/device/shift/open', { token, headers })).status, 201);
    const [payment, close] = await Promise.all([
      a.http('POST', `/v1/orders/${order.body.id}/payment-intents`, {
        token, headers: { ...headers, 'idempotency-key': key() }, body: { method: 'PIX', simulation: { scenario: 'unknown' } },
      }),
      a.http('POST', '/v1/device/shift/close', { token, headers }),
    ]);
    const paymentStarted = payment.status === 201 || payment.status === 200;
    // Exactly one side may win: either the shift closed and the payment was refused, or the payment
    // started (and is UNKNOWN) and the close was blocked until reconciliation.
    if (close.status === 200) assert.equal(payment.body.error, 'SHIFT_REQUIRED', JSON.stringify(payment.body));
    else {
      assert.equal(close.body.error, 'PAYMENT_BLOCKED', JSON.stringify(close.body));
      assert.ok(paymentStarted, JSON.stringify(payment.body));
      break; // the UNKNOWN payment now blocks this POS until reconciliation, as intended
    }
  }
});

test('a new operator cannot inherit another operator shift on the same POS', async () => {
  const code = '654321';
  const created = await a.http('POST', '/v1/admin/operators', {
    token: T.admin,
    body: { name: 'Segundo operador', branchId: T.branchId, accessCode: code },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const opened = await a.http('POST', '/v1/device/shift/open', { token: T.pdv.token, headers: { 'x-operator-token': T.pdv.operator } });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const logout = await a.http('POST', '/v1/device/operator-sessions/end', { token: T.pdv.token, headers: { 'x-operator-token': T.pdv.operator } });
  assert.equal(logout.status, 409, JSON.stringify(logout.body));
  const signIn = await a.http('POST', '/v1/device/operator-sessions', { token: T.pdv.token, body: { accessCode: code } });
  assert.equal(signIn.status, 409, JSON.stringify(signIn.body));
  assert.equal(signIn.body.error, 'CONFLICT');
  const closed = await a.http('POST', '/v1/device/shift/close', { token: T.pdv.token, headers: { 'x-operator-token': T.pdv.operator } });
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
});
