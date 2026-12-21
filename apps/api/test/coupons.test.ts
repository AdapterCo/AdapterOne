// KEND-002 / PRICE-005 / PRICE-009 / PRICE-010: coupons are validated and priced only by the API.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { computeDiscount } from '../src/coupons/coupons.service.js';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'CA', { stock: 50 });
  B = await buildTenant(a, 'CB', { stock: 50 });
});
after(async () => { await a.close(); });

const coupon = async (t: typeof A, body: Record<string, unknown>) => {
  const r = await a.http('POST', '/v1/admin/coupons', { token: t.admin, body: { channels: ['KIOSK', 'PDV'], ...body } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body as { id: string; code: string; usesCount: number };
};
const order = (token: string, items: unknown, couponCode?: string, k = key()) =>
  a.http('POST', '/v1/orders', { token, headers: { 'idempotency-key': k }, body: { items, ...(couponCode ? { couponCode } : {}) } });
const cancel = (token: string, id: string) => a.http('POST', `/v1/orders/${id}/cancel`, { token });
const one = (t: typeof A, quantity = 1) => [{ variantId: t.variant, quantity }];

test('percent discount rounds down to the centavo and respects the cap', () => {
  const pct = { kind: 'PERCENT', percent_bp: 1000, amount_minor: null, max_discount_minor: null };
  assert.equal(computeDiscount(pct, 1995), 199); // 199,5 -> 199
  assert.equal(computeDiscount({ ...pct, percent_bp: 333 }, 2290), 76); // 76,257 -> 76
  assert.equal(computeDiscount({ ...pct, max_discount_minor: 500 }, 10_000), 500);
  assert.equal(computeDiscount({ kind: 'FIXED', percent_bp: null, amount_minor: 700, max_discount_minor: null }, 2290), 700);
});

test('quote and order apply the coupon on the server and keep a snapshot; payment charges the discounted total', async () => {
  await coupon(A, { code: 'DESC10', kind: 'PERCENT', percentBp: 1000, description: '10% de desconto' });
  const q = await a.http('POST', '/v1/orders/quote', { token: A.kiosk.token, body: { items: one(A, 2), couponCode: ' desc10 ' } });
  assert.equal(q.status, 200, JSON.stringify(q.body));
  assert.deepEqual([q.body.subtotalMinor, q.body.discountMinor, q.body.totalMinor], [4580, 458, 4122]);
  assert.deepEqual(q.body.coupon, { code: 'DESC10', description: '10% de desconto', discountMinor: 458 });

  const o = await order(A.kiosk.token, one(A, 2), 'desc10');
  assert.equal(o.status, 201, JSON.stringify(o.body));
  assert.deepEqual([o.body.subtotalMinor, o.body.discountMinor, o.body.totalMinor, o.body.couponCode], [4580, 458, 4122, 'DESC10']);

  // The client cannot send its own discount or total.
  const forged = await a.http('POST', '/v1/orders/quote', { token: A.kiosk.token, body: { items: one(A), couponCode: 'DESC10', discountMinor: 2000 } });
  assert.equal(forged.status, 400);

  const pay = await a.http('POST', `/v1/orders/${o.body.id}/payment-intents`, {
    token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: { method: 'PIX', simulation: { scenario: 'approved' } },
  });
  assert.equal(pay.body.status, 'CONFIRMED', JSON.stringify(pay.body));
  assert.equal(pay.body.amountMinor, 4122);
  assert.equal((await a.http('POST', `/v1/orders/${o.body.id}/acknowledge`, { token: A.kiosk.token })).status, 200);

  // Orders without a coupon are unchanged.
  const plain = await order(A.kiosk.token, one(A));
  assert.deepEqual([plain.body.subtotalMinor, plain.body.discountMinor, plain.body.totalMinor, plain.body.couponCode], [2290, 0, 2290, null]);
  assert.equal((await cancel(A.kiosk.token, plain.body.id)).body.status, 'CANCELLED');
});

test('invalid coupons are refused with a reason and never change the price', async () => {
  await coupon(A, { code: 'SOPDV', kind: 'FIXED', amountMinor: 500, channels: ['PDV'] });
  await coupon(A, { code: 'MIN50', kind: 'FIXED', amountMinor: 500, minSubtotalMinor: 5000 });
  await coupon(A, { code: 'ACABOU', kind: 'FIXED', amountMinor: 500, startsAt: '2020-01-01T00:00:00Z', endsAt: '2020-02-01T00:00:00Z' });
  await coupon(A, { code: 'FUTURO', kind: 'FIXED', amountMinor: 500, startsAt: '2099-01-01T00:00:00Z' });
  await coupon(A, { code: 'GRATIS', kind: 'FIXED', amountMinor: 5000 });
  const off = await coupon(A, { code: 'DESLIGADO', kind: 'FIXED', amountMinor: 500 });
  assert.equal((await a.http('POST', `/v1/admin/coupons/${off.id}/disable`, { token: A.admin })).body.active, false);

  for (const [code, reason] of [
    ['NAOEXISTE', 'NOT_FOUND'], ['DESLIGADO', 'NOT_FOUND'], ['SOPDV', 'CHANNEL'], ['MIN50', 'MIN_SUBTOTAL'],
    ['ACABOU', 'EXPIRED'], ['FUTURO', 'NOT_STARTED'], ['GRATIS', 'ZERO_TOTAL'],
  ]) {
    const r = await order(A.kiosk.token, one(A), code);
    assert.equal(r.status, 422, `${code}: ${JSON.stringify(r.body)}`);
    assert.deepEqual([r.body.error, r.body.message], ['COUPON_INVALID', reason], code);
  }
  assert.equal((await a.http('POST', '/v1/orders/quote', { token: A.kiosk.token, body: { items: one(A), couponCode: 'x' } })).status, 400);

  // Validation of the admin payload: a percent coupon cannot carry a fixed amount, codes are unique per tenant.
  assert.equal((await a.http('POST', '/v1/admin/coupons', { token: A.admin, body: { code: 'MISTO', kind: 'PERCENT', percentBp: 1000, amountMinor: 100, channels: ['KIOSK'] } })).status, 400);
  assert.equal((await a.http('POST', '/v1/admin/coupons', { token: A.admin, body: { code: 'DESC10', kind: 'FIXED', amountMinor: 100, channels: ['KIOSK'] } })).status, 409);
});

test('use limit holds under concurrency and a cancelled order gives the use back', async () => {
  const c = await coupon(A, { code: 'UNICO', kind: 'FIXED', amountMinor: 300, maxUses: 1 });
  const k2 = await A.enroll('KIOSK', 'Totem 2');
  const k3 = await A.enroll('KIOSK', 'Totem 3');
  const tokens = [A.kiosk.token, k2.token.accessToken as string, k3.token.accessToken as string];

  const results = await Promise.all(tokens.map(t => order(t, one(A), 'UNICO')));
  const won = results.filter(r => r.status === 201);
  const lost = results.filter(r => r.status !== 201);
  assert.equal(won.length, 1, JSON.stringify(results.map(r => [r.status, r.body.error, r.body.message])));
  for (const r of lost) assert.deepEqual([r.status, r.body.message], [422, 'EXHAUSTED']);

  const list = async () => (await a.http('GET', '/v1/admin/coupons', { token: A.admin })).body.find((x: any) => x.id === c.id);
  assert.equal((await list()).usesCount, 1);

  const winner = tokens[results.indexOf(won[0]!)]!;
  assert.equal((await cancel(winner, won[0]!.body.id)).body.status, 'CANCELLED');
  assert.equal((await list()).usesCount, 0, 'cancelling returns the use');
  assert.equal((await cancel(winner, won[0]!.body.id)).body.status, 'CANCELLED', 'idempotent cancel');
  assert.equal((await list()).usesCount, 0, 'a second cancel does not give the use back twice');

  const again = await order(tokens[2]!, one(A), 'UNICO');
  assert.equal(again.status, 201, JSON.stringify(again.body));
  assert.equal((await cancel(tokens[2]!, again.body.id)).status, 200);
});

test('idempotency covers the coupon: same key with another coupon conflicts, replay returns the same order', async () => {
  await coupon(A, { code: 'CINCO', kind: 'FIXED', amountMinor: 500 });
  const k = key();
  const first = await order(A.kiosk.token, one(A), 'CINCO', k);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const replay = await order(A.kiosk.token, one(A), 'cinco', k);
  assert.equal(replay.body.id, first.body.id);
  assert.equal((await order(A.kiosk.token, one(A), 'DESC10', k)).body.error, 'IDEMPOTENCY_CONFLICT');
  assert.equal((await order(A.kiosk.token, one(A), undefined, k)).body.error, 'IDEMPOTENCY_CONFLICT');
  assert.equal((await cancel(A.kiosk.token, first.body.id)).status, 200);
});

test('coupons are isolated per tenant', async () => {
  const mine = await coupon(A, { code: 'SOA', kind: 'FIXED', amountMinor: 500 });
  const r = await order(B.kiosk.token, one(B), 'SOA');
  assert.deepEqual([r.status, r.body.message], [422, 'NOT_FOUND']);
  assert.equal((await a.http('POST', `/v1/admin/coupons/${mine.id}/disable`, { token: B.admin })).status, 404);
  assert.equal((await a.http('GET', '/v1/admin/coupons', { token: B.admin })).body.some((x: any) => x.id === mine.id), false);
  // The same code may exist independently in another tenant.
  await coupon(B, { code: 'SOA', kind: 'FIXED', amountMinor: 100 });
  const b = await order(B.kiosk.token, one(B), 'SOA');
  assert.equal(b.body.discountMinor, 100);
  assert.equal((await cancel(B.kiosk.token, b.body.id)).status, 200);
});
