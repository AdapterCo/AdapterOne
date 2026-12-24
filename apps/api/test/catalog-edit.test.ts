// CAT-001/002/003/007/010: editar produto, categorias e variações sem apagar histórico.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { adminSession, buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
const adm = (method: string, path: string, body?: unknown, token = A.admin) => a.http(method, `/v1/admin/${path}`, { token, body });
const dev = (method: string, path: string, body?: unknown) => a.http(method, path, { token: A.kiosk.token, body, headers: { 'idempotency-key': key() } });
const catalog = async () => JSON.parse((await dev('GET', '/v1/catalog')).body.payload);
const product = async () => (await adm('GET', 'products')).body.find((p: any) => p.id === A.productId);
const quote = (variantId: string) => dev('POST', '/v1/orders/quote', { items: [{ variantId, quantity: 1 }] });

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'EA');
  B = await buildTenant(a, 'EB');
});
after(async () => { await a.close(); });

test('roles, tenant isolation and invalid input', async () => {
  const user = await a.prov.createUser('sup.ea@example.test', 'Sup', 'Senha-de-teste-supervisor1');
  await a.prov.addMembership(A.tenantId, user.id, 'SUPERVISOR');
  const sup = (await adminSession(a.http, 'sup.ea@example.test', 'Senha-de-teste-supervisor1', user.totpSecret)).accessToken;
  const sku = { sku: 'NEW-1', name: 'Nova' };
  for (const [m, path, body] of [['PATCH', `categories/${A.categoryId}`, { name: 'Outro' }], ['POST', `products/${A.productId}/variants`, sku], ['PATCH', `variants/${A.variant}`, { name: 'Outro' }]] as const) {
    assert.equal((await adm(m, path, body, sup)).status, 403, path);
    assert.equal((await adm(m, path, body, B.admin)).status, 404, path);
    assert.equal((await adm(m, path, body, A.kiosk.token)).status, 401, path);
    assert.equal((await adm(m, path, {})).status, 400, path);
  }
  assert.equal((await adm('PATCH', `variants/${A.variant}`, { sku: 'OUTRO' })).status, 400, 'the SKU is fixed');
  assert.equal((await adm('PATCH', `variants/${A.variant}`, { barcode: '12' })).status, 400);
  // The same SKU in another company is not a conflict.
  assert.equal((await adm('POST', `products/${A.productId}/variants`, { sku: 'BURGER-EA', name: 'X' })).status, 409);
  assert.equal((await adm('POST', `products/${B.productId}/variants`, { sku: 'BURGER-EA', name: 'X' }, B.admin)).status, 201);
});

test('category: rename and order reach the terminal; inactive hides and refuses its products; duplicates refused', async () => {
  const other = (await adm('POST', 'categories', { name: 'Bebidas', sortOrder: 5 })).body;
  assert.equal((await adm('PATCH', `categories/${other.id}`, { name: 'Lanches' })).status, 409);
  assert.deepEqual((await adm('PATCH', `categories/${A.categoryId}`, { name: 'Burgers', sortOrder: 9 })).body, { id: A.categoryId, name: 'Burgers', sortOrder: 9, active: true });
  const v = (await catalog()).version;
  assert.equal((await catalog()).categories.find((c: any) => c.id === A.categoryId).name, 'Burgers');
  await adm('PATCH', `categories/${A.categoryId}`, { name: 'Burgers' });
  assert.equal((await catalog()).version, v, 'no change, no new catalog');

  await adm('PATCH', `categories/${A.categoryId}`, { active: false });
  assert.equal((await catalog()).products.length, 0);
  assert.equal((await quote(A.variant)).body.error, 'PRODUCT_UNAVAILABLE');
  await adm('PATCH', `categories/${A.categoryId}`, { active: true });
  assert.equal((await quote(A.variant)).status, 200);
});

test('variant: created without price is not sold; barcode; inactive is refused; past orders keep their data', async () => {
  const o = await dev('POST', '/v1/orders', { items: [{ variantId: A.variant2, quantity: 1 }] });
  assert.equal(o.status, 201);
  const v = await adm('POST', `products/${A.productId}/variants`, { sku: 'BURGER-TRI', barcode: '7891234567895', name: 'Triplo' });
  assert.deepEqual([v.status, v.body.active], [201, true]);
  const shown = async () => (await catalog()).products[0].variants.map((x: any) => x.name).sort();
  assert.deepEqual(await shown(), ['Burger', 'Duplo']);
  await adm('PUT', 'prices', { branchId: A.branchId, variantId: v.body.id, amountMinor: 4290 });
  assert.deepEqual(await shown(), ['Burger', 'Duplo', 'Triplo']);
  assert.equal((await adm('PATCH', `variants/${A.variant}`, { barcode: '7891234567895' })).status, 409);
  assert.equal((await adm('PATCH', `variants/${v.body.id}`, { barcode: null })).body.barcode, null);
  assert.equal((await adm('PATCH', `variants/${A.variant}`, { barcode: '7891234567895' })).body.barcode, '7891234567895');

  await adm('PATCH', `variants/${A.variant2}`, { name: 'Dobro', active: false });
  assert.deepEqual(await shown(), ['Burger', 'Triplo']);
  const before = o.body.items;
  assert.equal((await dev('POST', `/v1/orders/${o.body.id}/payment-intents`, { method: 'PIX' })).body.status, 'CONFIRMED', 'an existing order is still paid');
  assert.deepEqual((await dev('GET', `/v1/orders/${o.body.id}`)).body.items, before);
  await dev('POST', `/v1/orders/${o.body.id}/acknowledge`);
  assert.equal((await quote(A.variant2)).body.error, 'PRODUCT_UNAVAILABLE');
});

test('product: details; a single variant follows the name, several do not; stale version refused; audited', async () => {
  const p = await product();
  const r = await adm('PATCH', `products/${p.id}`, { expectedVersion: p.version, name: 'Super Burger', description: 'Novo' });
  assert.equal(r.status, 200);
  assert.equal((await adm('PATCH', `products/${p.id}`, { expectedVersion: p.version, name: 'Antigo' })).status, 409);
  assert.deepEqual((await product()).variants.map((v: any) => v.name).sort(), ['Burger', 'Dobro', 'Triplo']);
  const one = (await adm('POST', 'products', { categoryId: A.categoryId, name: 'Suco', variants: [{ sku: 'SUCO', name: 'Suco' }] })).body;
  await adm('PATCH', `products/${one.id}`, { expectedVersion: 1, name: 'Suco de uva' });
  assert.equal((await adm('GET', 'products')).body.find((x: any) => x.id === one.id).variants[0].name, 'Suco de uva');
  const su = new pg.Client({ connectionString: a.db.superuserUrl });
  await su.connect();
  try {
    const rows = (await su.query("SELECT detail FROM audit_events WHERE entity_id = $1 AND action = 'VARIANT_UPDATED'", [A.variant2])).rows;
    assert.deepEqual(rows, [{ detail: { name: 'Dobro', fields: 'name,active', status: 'INACTIVE' } }]);
  } finally { await su.end(); }
});

test('at most 30 variants, also when created at the same time', async () => {
  const id = (await adm('POST', 'products', { categoryId: A.categoryId, name: 'Camiseta', variants: Array.from({ length: 28 }, (_, i) => ({ sku: `CAM-${i}`, name: `T${i}` })) })).body.id;
  const rs = await Promise.all([1, 2, 3, 4].map(i => adm('POST', `products/${id}/variants`, { sku: `CAM-X${i}`, name: `X${i}` })));
  assert.deepEqual(rs.map(r => r.status).sort(), [201, 201, 409, 409]);
});
