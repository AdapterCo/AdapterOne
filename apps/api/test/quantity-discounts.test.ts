// PRICE-003: descontos por quantidade e progressivos, calculados pelo servidor, com snapshot no item do pedido.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
const tier: Record<number, string> = {};

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'QA');
  B = await buildTenant(a, 'QB');
});
after(async () => { await a.close(); });

const create = (body: Record<string, unknown>, token = A.admin) =>
  a.http('POST', '/v1/admin/quantity-discounts', { token, body: { productId: A.productId, ...body } });
const quote = (items: unknown[], extra: Record<string, unknown> = {}) =>
  a.http('POST', '/v1/orders/quote', { token: A.kiosk.token, body: { items, ...extra } });
const v1 = (quantity: number) => ({ variantId: A.variant, quantity }); // R$ 22,90
const v2 = (quantity: number) => ({ variantId: A.variant2, quantity }); // R$ 32,90
const byVariant = (r: any, v: string) => r.body.items.find((i: any) => i.variantId === v);

test('admin: tiers are validated, progressive, scoped to the tenant and published in the signed catalog', async () => {
  assert.equal((await create({ minQuantity: 1, percentBp: 1000 })).status, 400, 'minimum quantity is 2');
  assert.equal((await create({ minQuantity: 3, percentBp: 9001 })).status, 400, 'at most 90%');
  assert.equal((await create({ minQuantity: 3, percentBp: 10.5 })).status, 400, 'integer basis points');
  assert.equal((await create({ minQuantity: 3, percentBp: 1000, amountMinor: 5 })).status, 400, 'unknown field');
  assert.equal((await create({ minQuantity: 3, percentBp: 1000 }, B.admin)).status, 404, 'another tenant\'s product');

  for (const [minQuantity, percentBp] of [[3, 1000], [5, 1500]] as const) {
    const r = await create({ minQuantity, percentBp });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    tier[minQuantity] = r.body.id;
  }
  assert.equal((await create({ minQuantity: 3, percentBp: 1200 })).status, 409, 'same quantity twice');
  assert.equal((await create({ minQuantity: 4, percentBp: 800 })).status, 400, 'larger quantity, smaller percent');
  assert.equal((await create({ minQuantity: 6, percentBp: 1500 })).status, 400, 'larger quantity, same percent');
  assert.equal((await create({ minQuantity: 2, percentBp: 1200 })).status, 400, 'smaller quantity, larger percent');

  // Concurrent creations of the same tier: the product lock lets exactly one through.
  const races = await Promise.all([0, 1, 2].map(() => create({ minQuantity: 10, percentBp: 2500 })));
  assert.deepEqual(races.map(r => r.status).sort(), [201, 409, 409]);
  tier[10] = races.find(r => r.status === 201)!.body.id;

  const list = (await a.http('GET', `/v1/admin/products/${A.productId}/quantity-discounts`, { token: A.admin })).body;
  assert.deepEqual(list.map((t: any) => [t.minQuantity, t.percentBp, t.active]), [[3, 1000, true], [5, 1500, true], [10, 2500, true]]);
  assert.equal((await a.http('GET', `/v1/admin/products/${A.productId}/quantity-discounts`, { token: B.admin })).status, 404, 'tenant isolation');
  assert.equal((await a.http('POST', `/v1/admin/quantity-discounts/${tier[3]}/disable`, { token: B.admin })).status, 404, 'B cannot disable A\'s tier');

  const cat = JSON.parse((await a.http('GET', '/v1/catalog', { token: A.kiosk.token })).body.payload);
  assert.deepEqual(cat.products.find((p: any) => p.id === A.productId).quantityDiscounts,
    [{ minQuantity: 3, percentBp: 1000 }, { minQuantity: 5, percentBp: 1500 }, { minQuantity: 10, percentBp: 2500 }]);
  const catB = JSON.parse((await a.http('GET', '/v1/catalog', { token: B.kiosk.token })).body.payload);
  assert.deepEqual(catB.products[0].quantityDiscounts, [], 'B sees nothing of A');

  assert.equal((await a.http('POST', `/v1/admin/quantity-discounts/${tier[10]}/disable`, { token: A.admin })).status, 200);
  assert.equal((await a.http('POST', `/v1/admin/quantity-discounts/${tier[10]}/disable`, { token: A.admin })).status, 404, 'already disabled');
});

test('pricing: units of the product add up across variants, the highest tier reached applies, rounded down per line', async () => {
  let q = await quote([v1(2)]);
  assert.deepEqual([q.body.items[0].quantityDiscountMinor, q.body.items[0].quantityDiscountPercentBp, q.body.totalMinor], [0, null, 4580], 'below the first tier');

  q = await quote([v1(2), v2(1)]); // 3 units: 10%
  assert.equal(q.status, 200, JSON.stringify(q.body));
  assert.deepEqual([byVariant(q, A.variant).quantityDiscountMinor, byVariant(q, A.variant2).quantityDiscountMinor], [458, 329]);
  assert.deepEqual([q.body.subtotalMinor, q.body.totalMinor], [4580 + 3290 - 787, 4580 + 3290 - 787]);

  q = await quote([v1(4), v2(1)]); // 5 units: 15%; 3290 x 15% = 493.5, rounded down to 493
  assert.deepEqual([byVariant(q, A.variant).quantityDiscountMinor, byVariant(q, A.variant2).quantityDiscountMinor, byVariant(q, A.variant2).quantityDiscountPercentBp], [1374, 493, 1500]);
  assert.equal(q.body.totalMinor, 9160 + 3290 - 1374 - 493);

  // The order keeps the discount as it was; disabling the tier later does not change it.
  const o = await a.http('POST', '/v1/orders', { token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: { items: [v1(4), v2(1)] } });
  assert.equal(o.status, 201, JSON.stringify(o.body));
  assert.equal(o.body.totalMinor, 10583);
  assert.equal((await a.http('POST', `/v1/admin/quantity-discounts/${tier[5]}/disable`, { token: A.admin })).status, 200);
  const again = await a.http('GET', `/v1/orders/${o.body.id}`, { token: A.kiosk.token });
  assert.deepEqual([again.body.totalMinor, byVariant(again, A.variant2).quantityDiscountMinor], [10583, 493]);
  assert.equal((await a.http('POST', `/v1/orders/${o.body.id}/cancel`, { token: A.kiosk.token })).status, 200);

  q = await quote([v1(4), v2(1)]); // 5 units now fall back to the 3+ tier
  assert.equal(q.body.items.every((i: any) => i.quantityDiscountPercentBp === 1000), true);

  // Another tenant's product with the same quantities gets nothing from A's tiers.
  const qb = await a.http('POST', '/v1/orders/quote', { token: B.kiosk.token, body: { items: [{ variantId: B.variant, quantity: 5 }] } });
  assert.deepEqual([qb.body.items[0].quantityDiscountMinor, qb.body.totalMinor], [0, 11450]);
});

test('a promotion takes precedence (no stacking); options are not discounted; a coupon applies on the net subtotal', async () => {
  const now = Date.now();
  const promo = await a.http('POST', '/v1/admin/promotions', { token: A.admin, body: {
    branchId: A.branchId, variantId: A.variant, amountMinor: 1990, startsAt: new Date(now - 60_000).toISOString(), endsAt: new Date(now + 600_000).toISOString(),
  } });
  assert.equal(promo.status, 201, JSON.stringify(promo.body));
  let q = await quote([v1(2), v2(1)]); // 3 units reach the tier, but the promoted line is not discounted again
  assert.deepEqual([byVariant(q, A.variant).quantityDiscountMinor, byVariant(q, A.variant).unitPriceMinor], [0, 1990]);
  assert.equal(byVariant(q, A.variant2).quantityDiscountMinor, 329);
  assert.equal(q.body.totalMinor, 2 * 1990 + 3290 - 329);
  await a.http('POST', `/v1/admin/promotions/${promo.body.id}/cancel`, { token: A.admin });

  const g = (await a.http('POST', '/v1/admin/modifier-groups', { token: A.admin, body: { productId: A.productId, name: 'Adicionais', maxSelect: 1 } })).body;
  const bacon = (await a.http('POST', '/v1/admin/modifiers', { token: A.admin, body: { groupId: g.id, name: 'Bacon', priceMinor: 400 } })).body;
  q = await quote([{ ...v1(3), modifierIds: [bacon.id] }]);
  assert.deepEqual([q.body.items[0].unitPriceMinor, q.body.items[0].quantityDiscountMinor], [2690, 687], '10% of 3 x 22,90, not of the bacon');

  const coupon = await a.http('POST', '/v1/admin/coupons', { token: A.admin, body: { code: 'QTD10', kind: 'FIXED', amountMinor: 1000, channels: ['KIOSK'] } });
  assert.equal(coupon.status, 201, JSON.stringify(coupon.body));
  q = await quote([v1(3)], { couponCode: 'QTD10' });
  assert.deepEqual([q.body.subtotalMinor, q.body.discountMinor, q.body.totalMinor], [6870 - 687, 1000, 6870 - 687 - 1000]);
});
