// KSEL-004: adicionais e retirada de ingredientes, validados e precificados pelo servidor, com snapshot no pedido.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
let extras: { id: string }, removals: { id: string }, doneness: { id: string };
const opt: Record<string, string> = {};

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'MA');
  B = await buildTenant(a, 'MB');
});
after(async () => { await a.close(); });

const post = (path: string, body: unknown, token = A.admin) => a.http('POST', path, { token, body });
const group = (body: Record<string, unknown>, token = A.admin) => post('/v1/admin/modifier-groups', { productId: A.productId, ...body }, token);
const option = async (groupId: string, name: string, priceMinor = 0) => {
  const r = await post('/v1/admin/modifiers', { groupId, name, priceMinor });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  opt[name] = r.body.id;
  return r.body;
};
const line = (modifierIds?: string[], quantity = 1, variantId = A.variant) => ({ variantId, quantity, ...(modifierIds ? { modifierIds } : {}) });
const quote = (items: unknown[]) => a.http('POST', '/v1/orders/quote', { token: A.kiosk.token, body: { items } });

test('admin: groups and options are validated, scoped to the tenant and published in the signed catalog', async () => {
  assert.equal((await group({ name: 'X', minSelect: 3, maxSelect: 1 })).status, 400, 'min above max');
  assert.equal((await group({ name: 'X', maxSelect: 11 })).status, 400, 'max above 10');
  assert.equal((await group({ name: 'a\u0007b', maxSelect: 1 })).status, 400, 'control character');
  assert.equal((await group({ name: 'X', maxSelect: 1 }, B.admin)).status, 404, 'another tenant\'s product');

  extras = (await group({ name: 'Adicionais', minSelect: 0, maxSelect: 2, sortOrder: 1 })).body;
  removals = (await group({ name: 'Retirar', minSelect: 0, maxSelect: 3, sortOrder: 2 })).body;
  doneness = (await group({ name: 'Ponto da carne', minSelect: 1, maxSelect: 1, sortOrder: 0 })).body;
  assert.equal((await group({ name: 'adicionais', maxSelect: 1 })).status, 409, 'same name, any case');

  await option(extras.id, 'Bacon', 400);
  await option(extras.id, 'Queijo extra', 300);
  await option(extras.id, 'Ovo', 250);
  await option(removals.id, 'Sem cebola');
  await option(removals.id, 'Sem picles');
  await option(doneness.id, 'Ao ponto');
  await option(doneness.id, 'Bem passado');
  assert.equal((await post('/v1/admin/modifiers', { groupId: extras.id, name: 'Bacon', priceMinor: 100 })).status, 409, 'duplicate option');
  assert.equal((await post('/v1/admin/modifiers', { groupId: extras.id, name: 'Caro', priceMinor: 100001 })).status, 400, 'price cap');
  assert.equal((await post('/v1/admin/modifiers', { groupId: extras.id, name: 'Frac', priceMinor: 1.5 })).status, 400, 'integer cents');
  assert.equal((await post('/v1/admin/modifiers', { groupId: extras.id, name: 'Intruso' }, B.admin)).status, 404, 'another tenant\'s group');

  const list = (await a.http('GET', `/v1/admin/products/${A.productId}/modifiers`, { token: A.admin })).body;
  assert.deepEqual(list.map((g: any) => [g.name, g.options.length]), [['Ponto da carne', 2], ['Adicionais', 3], ['Retirar', 2]]);
  assert.equal((await a.http('GET', `/v1/admin/products/${A.productId}/modifiers`, { token: B.admin })).status, 404, 'tenant isolation');

  const cat = JSON.parse((await a.http('GET', '/v1/catalog', { token: A.kiosk.token })).body.payload);
  const p = cat.products.find((x: any) => x.id === A.productId);
  assert.deepEqual(p.modifierGroups.map((g: any) => [g.name, g.minSelect, g.maxSelect]), [['Ponto da carne', 1, 1], ['Adicionais', 0, 2], ['Retirar', 0, 3]]);
  assert.deepEqual(p.modifierGroups[1].options.map((o: any) => [o.name, o.priceMinor]), [['Bacon', 400], ['Ovo', 250], ['Queijo extra', 300]]);
  const catB = JSON.parse((await a.http('GET', '/v1/catalog', { token: B.kiosk.token })).body.payload);
  assert.deepEqual(catB.products[0].modifierGroups, [], 'B sees nothing of A');
});

test('pricing: the server checks group rules, prices options and keeps a snapshot; same options merge, others split', async () => {
  assert.equal((await quote([line()])).status, 400, 'required group left out');
  assert.equal((await quote([line([opt['Ao ponto']!, opt['Bem passado']!])])).status, 400, 'more than max in a group');
  assert.equal((await quote([line([opt['Ao ponto']!, opt['Bacon']!, opt['Ovo']!, opt['Queijo extra']!])])).status, 400, 'three add-ons, max 2');
  assert.equal((await quote([line([opt['Ao ponto']!, opt['Ao ponto']!])])).status, 400, 'same option twice');
  const foreign = (await a.http('POST', '/v1/admin/modifier-groups', { token: B.admin, body: { productId: B.productId, name: 'Molhos', maxSelect: 1 } })).body;
  const foreignOpt = (await a.http('POST', '/v1/admin/modifiers', { token: B.admin, body: { groupId: foreign.id, name: 'Barbecue', priceMinor: 1 } })).body;
  const r = await quote([line([opt['Ao ponto']!, foreignOpt.id])]);
  assert.deepEqual([r.status, r.body.error], [409, 'PRODUCT_UNAVAILABLE'], 'another tenant\'s option is unknown here');

  const q = await quote([
    line([opt['Bacon']!, opt['Ao ponto']!, opt['Sem cebola']!], 2),
    line([opt['Sem cebola']!, opt['Ao ponto']!, opt['Bacon']!], 1), // same options, other order: merged
    line([opt['Bem passado']!], 1),
  ]);
  assert.equal(q.status, 200, JSON.stringify(q.body));
  assert.equal(q.body.items.length, 2);
  const [withBacon, plain] = [q.body.items.find((i: any) => i.quantity === 3), q.body.items.find((i: any) => i.quantity === 1)];
  assert.deepEqual([withBacon.unitPriceMinor, withBacon.subtotalMinor], [2690, 8070]);
  assert.deepEqual(withBacon.modifiers.map((m: any) => [m.group, m.name, m.priceMinor]),
    [['Ponto da carne', 'Ao ponto', 0], ['Adicionais', 'Bacon', 400], ['Retirar', 'Sem cebola', 0]]);
  assert.deepEqual([plain.unitPriceMinor, plain.modifiers.map((m: any) => m.name)], [2290, ['Bem passado']]);
  assert.equal(q.body.totalMinor, 8070 + 2290);

  // Groups are per product: the other variant of the same product needs the same choice.
  assert.equal((await quote([line(undefined, 1, A.variant2)])).status, 400);

  const o = await a.http('POST', '/v1/orders', { token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: { items: [line([opt['Queijo extra']!, opt['Ao ponto']!])] } });
  assert.equal(o.status, 201, JSON.stringify(o.body));
  assert.equal(o.body.totalMinor, 2590);

  // Price and availability changes after the order do not touch its snapshot.
  assert.equal((await post(`/v1/admin/modifiers/${opt['Queijo extra']}/disable`, undefined)).status, 200);
  const again = await a.http('GET', `/v1/orders/${o.body.id}`, { token: A.kiosk.token });
  assert.deepEqual([again.body.totalMinor, again.body.items[0].modifiers.map((m: any) => m.name)], [2590, ['Ao ponto', 'Queijo extra']]);
  assert.equal((await a.http('POST', `/v1/orders/${o.body.id}/cancel`, { token: A.kiosk.token })).status, 200);

  const stale = await quote([line([opt['Queijo extra']!, opt['Ao ponto']!])]);
  assert.deepEqual([stale.status, stale.body.error], [409, 'PRODUCT_UNAVAILABLE'], 'disabled option, stale terminal catalog');
  assert.equal((await post(`/v1/admin/modifiers/${opt['Queijo extra']}/enable`, undefined)).status, 200);
  assert.equal((await post(`/v1/admin/modifiers/${opt['Queijo extra']}/explode`, undefined)).status, 404, 'unknown action');
});

test('a disabled required group stops being required; a promotion keeps the add-on price on top', async () => {
  assert.equal((await post(`/v1/admin/modifier-groups/${doneness.id}/disable`, undefined)).status, 200);
  let q = await quote([line()]);
  assert.deepEqual([q.status, q.body.totalMinor], [200, 2290]);
  assert.deepEqual((await quote([line([opt['Ao ponto']!])])).body.error, 'PRODUCT_UNAVAILABLE', 'its options are gone too');

  const now = Date.now();
  const promo = await a.http('POST', '/v1/admin/promotions', { token: A.admin, body: {
    branchId: A.branchId, variantId: A.variant, amountMinor: 1990, startsAt: new Date(now - 60_000).toISOString(), endsAt: new Date(now + 600_000).toISOString(),
  } });
  assert.equal(promo.status, 201);
  q = await quote([line([opt['Bacon']!])]);
  assert.deepEqual([q.body.items[0].unitPriceMinor, q.body.items[0].regularUnitPriceMinor], [2390, 2690]);
  await a.http('POST', `/v1/admin/promotions/${promo.body.id}/cancel`, { token: A.admin });
  await post(`/v1/admin/modifier-groups/${doneness.id}/enable`, undefined);
});
