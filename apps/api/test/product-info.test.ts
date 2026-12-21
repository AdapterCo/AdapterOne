// KSEL-007 (informação nutricional cadastrada) and KSEL-008 (alergênicos cadastrados).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildTenant, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'PIA');
  B = await buildTenant(a, 'PIB');
});
after(async () => { await a.close(); });

const product = async (T = A) => (await a.http('GET', '/v1/admin/products', { token: T.admin })).body.find((p: any) => p.id === T.productId);
const patch = async (body: Record<string, unknown>, T = A) =>
  a.http('PATCH', `/v1/admin/products/${T.productId}`, { token: T.admin, body: { expectedVersion: (await product(T)).version, ...body } });
const catalogProduct = async (T = A) =>
  JSON.parse((await a.http('GET', '/v1/catalog', { token: T.kiosk.token })).body.payload).products.find((p: any) => p.id === T.productId);

test('products start with nothing declared, and the signed catalog says so (never inferred)', async () => {
  const p = await product();
  assert.deepEqual([p.allergens, p.mayContain, p.nutrition], [[], [], null]);
  const c = await catalogProduct();
  assert.deepEqual([c.allergens, c.mayContain, c.nutrition], [[], [], null]);
});

test('declared allergens and nutrition are stored as sent, deduplicated, and reach the signed catalog', async () => {
  const before = JSON.parse((await a.http('GET', '/v1/catalog', { token: A.kiosk.token })).body.payload).version;
  const r = await patch({
    allergens: ['MILK', 'WHEAT', 'GLUTEN', 'MILK'],
    mayContain: ['PEANUTS'],
    nutrition: { portion: '1 unidade (180 g)', energyKcal: 520, proteinsDg: 285, sodiumMg: 980, transFatDg: 0 },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = await product();
  assert.deepEqual(p.allergens, ['GLUTEN', 'MILK', 'WHEAT']);
  assert.deepEqual(p.mayContain, ['PEANUTS']);
  // Only informed nutrients are present; 0 is a real declared value, absent means not informed.
  assert.deepEqual(p.nutrition, { portion: '1 unidade (180 g)', energyKcal: 520, proteinsDg: 285, transFatDg: 0, sodiumMg: 980 });

  const cat = JSON.parse((await a.http('GET', '/v1/catalog', { token: A.kiosk.token })).body.payload);
  assert.ok(cat.version > before, 'catalog version bumps so terminals refresh');
  const c = cat.products.find((x: any) => x.id === A.productId);
  assert.deepEqual([c.allergens, c.mayContain, c.nutrition], [p.allergens, p.mayContain, p.nutrition]);

  // A plain rename keeps the declared info.
  assert.equal((await patch({ name: 'Burger da casa' })).status, 200);
  assert.deepEqual((await product()).nutrition, p.nutrition);

  // Clearing: empty lists and nutrition null.
  assert.equal((await patch({ allergens: [], mayContain: [], nutrition: null })).status, 200);
  const cleared = await product();
  assert.deepEqual([cleared.allergens, cleared.mayContain, cleared.nutrition], [[], [], null]);
});

test('invalid declarations are refused', async () => {
  const bad = async (body: Record<string, unknown>) => (await patch(body)).status;
  assert.equal(await bad({ allergens: ['MUSTARD'] }), 400, 'unknown allergen');
  assert.equal(await bad({ allergens: ['MILK'], mayContain: ['MILK'] }), 400, 'contains and may contain at once');
  assert.equal(await bad({ nutrition: { portion: '100 g' } }), 400, 'portion without any nutrient');
  assert.equal(await bad({ nutrition: { energyKcal: 100 } }), 400, 'nutrient without portion');
  assert.equal(await bad({ nutrition: { portion: '100 g', proteinsDg: 12.5 } }), 400, 'decimal instead of decigrams');
  assert.equal(await bad({ nutrition: { portion: '100 g', sodiumMg: -1 } }), 400, 'negative');
  assert.equal(await bad({ nutrition: { portion: '100 g', energyKcal: 1, fat: 3 } }), 400, 'unknown field');

  // Overlap with the stored list when only one list is sent: refused by the database constraint.
  assert.equal((await patch({ allergens: ['EGGS'] })).status, 200);
  const overlap = await patch({ mayContain: ['EGGS'] });
  assert.equal(overlap.status, 400, JSON.stringify(overlap.body));
  assert.deepEqual((await product()).mayContain, [], 'nothing changed');
  assert.equal((await patch({ allergens: [] })).status, 200);
});

test('create accepts declarations; another tenant cannot change or see them', async () => {
  const cr = await a.http('POST', '/v1/admin/products', { token: A.admin, body: {
    categoryId: A.categoryId, name: 'Pão de queijo', variants: [{ sku: 'PIA-PDQ', name: 'Unidade' }],
    allergens: ['MILK', 'EGGS'], nutrition: { portion: '1 unidade (40 g)', energyKcal: 130 },
  } });
  assert.equal(cr.status, 201, JSON.stringify(cr.body));
  const created = (await a.http('GET', '/v1/admin/products', { token: A.admin })).body.find((p: any) => p.id === cr.body.id);
  assert.deepEqual([created.allergens, created.nutrition], [['EGGS', 'MILK'], { portion: '1 unidade (40 g)', energyKcal: 130 }]);

  const cross = await a.http('PATCH', `/v1/admin/products/${cr.body.id}`, { token: B.admin, body: { expectedVersion: 1, allergens: [] } });
  assert.equal(cross.status, 404);
  assert.ok(!(await a.http('GET', '/v1/admin/products', { token: B.admin })).body.some((p: any) => p.id === cr.body.id));
  assert.deepEqual((await a.http('GET', '/v1/admin/products', { token: A.admin })).body.find((p: any) => p.id === cr.body.id).allergens, ['EGGS', 'MILK']);
});
