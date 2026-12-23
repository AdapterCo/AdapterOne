// PRICE-006: "leve X, pague Y" por produto, calculado pelo servidor, com snapshot no item do pedido.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'MA');
  B = await buildTenant(a, 'MB');
});
after(async () => { await a.close(); });

const create = (body: Record<string, unknown>, token = A.admin) =>
  a.http('POST', '/v1/admin/multibuy-offers', { token, body: { productId: A.productId, ...body } });
const disable = (id: string, token = A.admin) => a.http('POST', `/v1/admin/multibuy-offers/${id}/disable`, { token });
const quote = (items: unknown[], extra: Record<string, unknown> = {}) =>
  a.http('POST', '/v1/orders/quote', { token: A.kiosk.token, body: { items, ...extra } });
const v1 = (quantity: number) => ({ variantId: A.variant, quantity }); // R$ 22,90
const v2 = (quantity: number) => ({ variantId: A.variant2, quantity }); // R$ 32,90
const byVariant = (r: any, v: string) => r.body.items.find((i: any) => i.variantId === v);
const free = (r: any, v: string) => [byVariant(r, v).multibuyFreeUnits, byVariant(r, v).multibuyDiscountMinor];

test('admin: offers are validated, one per product, exclusive with quantity tiers, tenant-scoped and in the signed catalog', async () => {
  assert.equal((await create({ buyQuantity: 1, payQuantity: 1 })).status, 400, 'buy at least 2');
  assert.equal((await create({ buyQuantity: 3, payQuantity: 3 })).status, 400, 'pay less than buy');
  assert.equal((await create({ buyQuantity: 3, payQuantity: 0 })).status, 400, 'pay at least 1');
  assert.equal((await create({ buyQuantity: 21, payQuantity: 2 })).status, 400, 'at most 20');
  assert.equal((await create({ buyQuantity: 3, payQuantity: 2, percentBp: 10 })).status, 400, 'unknown field');
  assert.equal((await create({ buyQuantity: 3, payQuantity: 2 }, B.admin)).status, 404, 'another tenant\'s product');

  // Concurrent creations: the product lock (and the partial unique index) let exactly one through.
  const races = await Promise.all([0, 1, 2].map(() => create({ buyQuantity: 3, payQuantity: 2 })));
  assert.deepEqual(races.map(r => r.status).sort(), [201, 409, 409], JSON.stringify(races.map(r => r.body)));
  const offer = races.find(r => r.status === 201)!.body;
  assert.deepEqual([offer.buyQuantity, offer.payQuantity, offer.active], [3, 2, true]);

  // Never together with quantity tiers on the same product, in either order.
  const tierWhileOffer = await a.http('POST', '/v1/admin/quantity-discounts', { token: A.admin, body: { productId: A.productId, minQuantity: 3, percentBp: 1000 } });
  assert.equal(tierWhileOffer.status, 409);
  assert.equal((await disable(offer.id, B.admin)).status, 404, 'B cannot disable A\'s offer');
  assert.equal((await disable(offer.id)).status, 200);
  assert.equal((await disable(offer.id)).status, 404, 'already disabled');
  const tier = await a.http('POST', '/v1/admin/quantity-discounts', { token: A.admin, body: { productId: A.productId, minQuantity: 3, percentBp: 1000 } });
  assert.equal(tier.status, 201);
  assert.equal((await create({ buyQuantity: 3, payQuantity: 2 })).status, 409, 'tiers active: offer refused');
  assert.equal((await a.http('POST', `/v1/admin/quantity-discounts/${tier.body.id}/disable`, { token: A.admin })).status, 200);

  const active = await create({ buyQuantity: 3, payQuantity: 2 });
  assert.equal(active.status, 201);
  const list = (await a.http('GET', `/v1/admin/products/${A.productId}/multibuy-offers`, { token: A.admin })).body;
  assert.deepEqual(list.map((o: any) => [o.buyQuantity, o.payQuantity, o.active]), [[3, 2, true], [3, 2, false]]);
  assert.equal((await a.http('GET', `/v1/admin/products/${A.productId}/multibuy-offers`, { token: B.admin })).status, 404, 'tenant isolation');

  const cat = JSON.parse((await a.http('GET', '/v1/catalog', { token: A.kiosk.token })).body.payload);
  const p = cat.products.find((x: any) => x.id === A.productId);
  assert.deepEqual([p.multibuy, p.quantityDiscounts], [{ buyQuantity: 3, payQuantity: 2 }, []]);
  const catB = JSON.parse((await a.http('GET', '/v1/catalog', { token: B.kiosk.token })).body.payload);
  assert.equal(catB.products[0].multibuy, null, 'B sees nothing of A');

  const audit = (await a.http('GET', '/v1/admin/audit', { token: A.admin })).body;
  const events = Array.isArray(audit) ? audit : (audit.items ?? audit.events ?? []);
  assert.ok(events.some((e: any) => e.action === 'MULTIBUY_OFFER_CREATED'), 'creation audited');
});

test('pricing: every 3 units across variants give 1 free, the cheapest ones, and the order keeps the snapshot', async () => {
  let q = await quote([v1(2)]);
  assert.deepEqual([...free(q, A.variant), q.body.totalMinor], [0, 0, 4580], 'below 3 units');

  q = await quote([v1(3)]);
  assert.deepEqual([...free(q, A.variant), q.body.totalMinor], [1, 2290, 4580]);

  q = await quote([v2(1), v1(2)]); // 3 units: the free one is the cheaper variant
  assert.deepEqual([free(q, A.variant), free(q, A.variant2)], [[1, 2290], [0, 0]]);
  assert.equal(q.body.totalMinor, 4580 + 3290 - 2290);

  q = await quote([v1(1), v2(5)]); // 6 units: 2 free, 1 x 22,90 then 1 x 32,90
  assert.deepEqual([free(q, A.variant), free(q, A.variant2)], [[1, 2290], [1, 3290]]);
  assert.deepEqual([q.body.subtotalMinor, q.body.totalMinor], [2290 + 16450 - 5580, 2290 + 16450 - 5580]);

  q = await quote([v2(8)]); // 8 units: 2 free (the 8th unit is paid)
  assert.deepEqual(free(q, A.variant2), [2, 6580]);

  const o = await a.http('POST', '/v1/orders', { token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: { items: [v1(1), v2(5)] } });
  assert.equal(o.status, 201, JSON.stringify(o.body));
  assert.equal(o.body.totalMinor, 13160);
  const offers = (await a.http('GET', `/v1/admin/products/${A.productId}/multibuy-offers`, { token: A.admin })).body;
  const activeId = offers.find((x: any) => x.active).id;
  assert.equal((await disable(activeId)).status, 200);
  const again = await a.http('GET', `/v1/orders/${o.body.id}`, { token: A.kiosk.token });
  assert.deepEqual([again.body.totalMinor, free(again, A.variant2)], [13160, [1, 3290]], 'snapshot unchanged');
  assert.equal((await a.http('POST', `/v1/orders/${o.body.id}/cancel`, { token: A.kiosk.token })).status, 200);

  q = await quote([v1(1), v2(5)]);
  assert.deepEqual([free(q, A.variant2), q.body.totalMinor], [[0, 0], 2290 + 16450], 'offer disabled: nothing free');

  const qb = await a.http('POST', '/v1/orders/quote', { token: B.kiosk.token, body: { items: [{ variantId: B.variant, quantity: 3 }] } });
  assert.deepEqual([qb.body.items[0].multibuyFreeUnits, qb.body.totalMinor], [0, 6870], 'another tenant is unaffected');
});

test('promoted lines neither count nor get free units; options stay charged; a coupon applies on the net subtotal', async () => {
  assert.equal((await create({ buyQuantity: 3, payQuantity: 2 })).status, 201);
  const now = Date.now();
  const promo = await a.http('POST', '/v1/admin/promotions', { token: A.admin, body: {
    branchId: A.branchId, variantId: A.variant, amountMinor: 1990, startsAt: new Date(now - 60_000).toISOString(), endsAt: new Date(now + 600_000).toISOString(),
  } });
  assert.equal(promo.status, 201, JSON.stringify(promo.body));
  let q = await quote([v1(2), v2(2)]); // only 2 eligible units
  assert.deepEqual([free(q, A.variant), free(q, A.variant2), q.body.totalMinor], [[0, 0], [0, 0], 2 * 1990 + 2 * 3290]);
  q = await quote([v1(1), v2(3)]);
  assert.deepEqual([free(q, A.variant), free(q, A.variant2)], [[0, 0], [1, 3290]]);
  await a.http('POST', `/v1/admin/promotions/${promo.body.id}/cancel`, { token: A.admin });

  const g = (await a.http('POST', '/v1/admin/modifier-groups', { token: A.admin, body: { productId: A.productId, name: 'Adicionais', maxSelect: 1 } })).body;
  const bacon = (await a.http('POST', '/v1/admin/modifiers', { token: A.admin, body: { groupId: g.id, name: 'Bacon', priceMinor: 400 } })).body;
  q = await quote([{ ...v1(3), modifierIds: [bacon.id] }]);
  assert.deepEqual([q.body.items[0].unitPriceMinor, ...free(q, A.variant), q.body.totalMinor], [2690, 1, 2290, 3 * 2690 - 2290], 'the bacon of the free unit is charged');

  const coupon = await a.http('POST', '/v1/admin/coupons', { token: A.admin, body: { code: 'LEVE3', kind: 'FIXED', amountMinor: 1000, channels: ['KIOSK'] } });
  assert.equal(coupon.status, 201, JSON.stringify(coupon.body));
  q = await quote([v1(3)], { couponCode: 'LEVE3' });
  assert.deepEqual([q.body.subtotalMinor, q.body.discountMinor, q.body.totalMinor], [4580, 1000, 3580]);
});
