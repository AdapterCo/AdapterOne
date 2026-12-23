// KSEL-006 / CAT-008: combos. A COMBO product has its own price; its required choices point at catalog items, whose
// stock is reserved, released and consumed in place of the combo's own.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
let combo: { id: string; variant: string };
let soda: { id: string; variant: string };
const opt: Record<string, string> = {};

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'CA');
  B = await buildTenant(a, 'CB');
});
after(async () => { await a.close(); });

const req = (method: string, path: string, body?: unknown, token = A.admin) => a.http(method, path, { token, body });
const expect = async (p: Promise<{ status: number; body: any }>, status: number) => {
  const r = await p;
  assert.equal(r.status, status, JSON.stringify(r.body));
  return r.body;
};
const stock = async (variantId: string) => {
  const products = await expect(req('GET', '/v1/admin/products'), 200);
  const v = products.flatMap((p: any) => p.variants).find((x: any) => x.id === variantId);
  const s = v.stock.find((x: any) => x.branchId === A.branchId) ?? { onHand: 0, reserved: 0 };
  return [s.onHand, s.reserved];
};
const comboLine = (options: string[], quantity = 1) => ({ variantId: combo.variant, quantity, modifierIds: options.map(n => opt[n]!) });
const quote = (items: unknown[]) => a.http('POST', '/v1/orders/quote', { token: A.kiosk.token, body: { items } });
const order = (items: unknown[]) => a.http('POST', '/v1/orders', { token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: { items } });
const catalogProduct = async (id: string) =>
  JSON.parse((await a.http('GET', '/v1/catalog', { token: A.kiosk.token })).body.payload).products.find((p: any) => p.id === id);

test('admin: a combo has its own price, no stock of its own, and component choices only from regular items', async () => {
  const s = await expect(req('POST', '/v1/admin/products', {
    categoryId: A.categoryId, name: 'Refrigerante', variants: [{ sku: 'REFRI-CA', barcode: null, name: 'Refrigerante' }],
  }), 201);
  soda = { id: s.id, variant: s.variants[0].id };
  await expect(req('PUT', '/v1/admin/prices', { branchId: A.branchId, variantId: soda.variant, amountMinor: 700 }), 200);
  await expect(req('POST', '/v1/admin/stock/adjustments', { branchId: A.branchId, variantId: soda.variant, delta: 5, reason: 'Carga' }), 201);

  const c = await expect(req('POST', '/v1/admin/products', {
    categoryId: A.categoryId, kind: 'COMBO', name: 'Combo Burger', variants: [{ sku: 'COMBO-CA', barcode: null, name: 'Combo Burger' }],
  }), 201);
  combo = { id: c.id, variant: c.variants[0].id };
  await expect(req('PUT', '/v1/admin/prices', { branchId: A.branchId, variantId: combo.variant, amountMinor: 3990 }), 200);
  const adj = await req('POST', '/v1/admin/stock/adjustments', { branchId: A.branchId, variantId: combo.variant, delta: 10, reason: 'Carga inicial' });
  assert.equal(adj.status, 409, 'a combo has no stock of its own');
  assert.equal((await expect(req('GET', '/v1/admin/products'), 200)).find((p: any) => p.id === combo.id).kind, 'COMBO');

  const group = async (name: string, minSelect: number, maxSelect: number, sortOrder: number) =>
    (await expect(req('POST', '/v1/admin/modifier-groups', { productId: combo.id, name, minSelect, maxSelect, sortOrder }), 201)).id as string;
  const main = await group('Lanche', 1, 1, 0);
  const drink = await group('Bebida', 1, 1, 1);
  const extras = await group('Pedido', 0, 1, 2);
  const option = async (groupId: string, name: string, componentVariantId: string | null, priceMinor = 0) => {
    opt[name] = (await expect(req('POST', '/v1/admin/modifiers', { groupId, name, priceMinor, componentVariantId }), 201)).id;
  };
  await option(main, 'Burger', A.variant);
  await option(main, 'Duplo', A.variant2, 500);
  await option(drink, 'Refrigerante', soda.variant);
  await option(extras, 'Sem gelo', null);

  assert.equal((await req('POST', '/v1/admin/modifiers', { groupId: main, name: 'Combo no combo', componentVariantId: combo.variant })).status, 409);
  assert.equal((await req('POST', '/v1/admin/modifiers', { groupId: main, name: 'De outra empresa', componentVariantId: B.variant })).status, 404);
  const plainGroup = await expect(req('POST', '/v1/admin/modifier-groups', { productId: A.productId, name: 'Acompanha', maxSelect: 1 }), 201);
  assert.equal((await req('POST', '/v1/admin/modifiers', { groupId: plainGroup.id, name: 'Refri', componentVariantId: soda.variant })).status, 409,
    'components only on combos');
  const listed = await expect(req('GET', `/v1/admin/products/${combo.id}/modifiers`), 200);
  assert.equal(listed[0].options.find((o: any) => o.name === 'Duplo').componentVariantId, A.variant2);

  const p = await catalogProduct(combo.id);
  assert.equal(p.kind, 'COMBO');
  assert.deepEqual(p.modifierGroups.map((g: any) => g.name), ['Lanche', 'Bebida', 'Pedido']);
  const refri = p.modifierGroups[1].options[0];
  assert.deepEqual([refri.componentVariantId, refri.available], [soda.variant, 5]);
  assert.equal(p.modifierGroups[2].options[0].componentVariantId, null);
  assert.equal(p.variants[0].available, 5, 'limited by the best-stocked drink');
  assert.equal(JSON.parse((await a.http('GET', '/v1/catalog', { token: B.kiosk.token })).body.payload).products.some((x: any) => x.id === combo.id), false);
});

test('orders: combo price plus upcharge; components reserved, released and consumed; shared stock is summed', async () => {
  const q = await quote([comboLine(['Duplo', 'Refrigerante'], 2)]);
  assert.equal(q.status, 200, JSON.stringify(q.body));
  assert.deepEqual([q.body.items[0].unitPriceMinor, q.body.totalMinor], [4490, 8980]);
  assert.equal('components' in q.body.items[0], false, 'internal stock fields are not in the response');
  assert.equal((await quote([comboLine(['Duplo'])])).status, 400, 'drink is required');
  assert.equal((await quote([comboLine(['Burger', 'Refrigerante'], 6)])).body.error, 'INSUFFICIENT_STOCK', '6 drinks, 5 in stock');
  const mixed = await quote([comboLine(['Burger', 'Refrigerante'], 3), { variantId: soda.variant, quantity: 3 }]);
  assert.equal(mixed.body.error, 'INSUFFICIENT_STOCK', 'combo drinks and loose drinks share the same stock');

  const [duploBefore] = await stock(A.variant2);
  const o = await order([comboLine(['Duplo', 'Refrigerante', 'Sem gelo'], 2)]);
  assert.equal(o.status, 201, JSON.stringify(o.body));
  assert.equal(o.body.totalMinor, 8980);
  assert.deepEqual(o.body.items[0].modifiers.map((m: any) => m.name), ['Duplo', 'Refrigerante', 'Sem gelo']);
  assert.deepEqual([await stock(A.variant2), await stock(soda.variant)], [[duploBefore, 2], [5, 2]]);
  assert.equal((await catalogProduct(combo.id)).variants[0].available, 3);
  await expect(a.http('POST', `/v1/orders/${o.body.id}/cancel`, { token: A.kiosk.token }), 200);
  assert.deepEqual([await stock(A.variant2), await stock(soda.variant)], [[duploBefore, 0], [5, 0]], 'released');

  const paid = await order([comboLine(['Burger', 'Refrigerante'])]);
  assert.equal(paid.status, 201, JSON.stringify(paid.body));
  const pay = await a.http('POST', `/v1/orders/${paid.body.id}/payment-intents`, {
    token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: { method: 'PIX', simulation: { scenario: 'approved' } },
  });
  assert.ok(pay.status < 300, JSON.stringify(pay.body));
  const [burgerOnHand] = await stock(A.variant);
  assert.deepEqual([await stock(soda.variant), burgerOnHand], [[4, 0], 19], 'consumed on payment');
});

test('a deactivated component disappears; with nothing left in a required group the combo is unavailable', async () => {
  const s = (await expect(req('GET', '/v1/admin/products'), 200)).find((p: any) => p.id === soda.id);
  await expect(req('PATCH', `/v1/admin/products/${soda.id}`, { expectedVersion: s.version, active: false }), 200);
  const p = await catalogProduct(combo.id);
  assert.deepEqual(p.modifierGroups.map((g: any) => g.name), ['Lanche', 'Pedido'], 'no drink left to offer');
  assert.equal(p.variants[0].available, 0, 'shown as sold out');
  assert.equal((await quote([comboLine(['Burger', 'Refrigerante'])])).body.error, 'PRODUCT_UNAVAILABLE');
  assert.equal((await quote([comboLine(['Burger'])])).body.error, 'PRODUCT_UNAVAILABLE');
});
