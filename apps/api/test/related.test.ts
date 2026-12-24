// KUI-008 / CAT-009: produtos sugeridos pelo estabelecimento.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
const adm = (method: string, path: string, body?: unknown, token = A.admin) => a.http(method, `/v1/admin/${path}`, { token, body });
const product = async (id = A.productId) => (await adm('GET', 'products')).body.find((p: any) => p.id === id);
const catalog = async (d: { token: string } = A.kiosk) => JSON.parse((await a.http('GET', '/v1/catalog', { token: d.token, headers: { 'idempotency-key': key() } })).body.payload);
const relate = async (relatedProductIds: string[]) => adm('PATCH', `products/${A.productId}`, { expectedVersion: (await product()).version, relatedProductIds });
const extra = async (sku: string, price: boolean, more = {}) => {
  const p = (await adm('POST', 'products', { categoryId: A.categoryId, name: 'Item ' + sku, description: '', variants: [{ sku, barcode: null, name: 'Item ' + sku }], ...more })).body;
  if (price) assert.equal((await adm('PUT', 'prices', { branchId: A.branchId, variantId: p.variants[0].id, amountMinor: 500 })).status, 200);
  return p.id as string;
};

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'RA');
  B = await buildTenant(a, 'RB');
});
after(async () => { await a.close(); });

test('refuses itself, repeats, more than four, unknown and other-tenant products, and keeps what was saved', async () => {
  const x = await extra('X1', true);
  assert.equal((await relate([x])).status, 200);
  assert.equal((await relate([A.productId])).status, 400);
  assert.equal((await relate([x, x])).status, 400);
  assert.equal((await relate(Array.from({ length: 5 }, () => randomUUID()))).status, 400);
  assert.equal((await relate([randomUUID()])).status, 404);
  assert.equal((await relate([x, B.productId])).status, 404);
  assert.equal((await adm('PATCH', `products/${A.productId}`, { expectedVersion: 1, relatedProductIds: [] })).status, 409);
  assert.equal((await adm('PATCH', `products/${A.productId}`, { expectedVersion: 1, relatedProductIds: [] }, B.admin)).status, 404);
  assert.deepEqual((await product()).relatedProductIds, [x]);
  // Another edit does not touch the list; it is one-way.
  await adm('PATCH', `products/${A.productId}`, { expectedVersion: (await product()).version, description: 'Outra' });
  assert.deepEqual((await product()).relatedProductIds, [x]);
  assert.deepEqual((await product(x)).relatedProductIds, []);
});

test('the terminal gets the order chosen, only with products it can sell, and a new catalog version', async () => {
  const first = await extra('Y1', true), second = await extra('Y2', true);
  const noPrice = await extra('Y3', false), pdvOnly = await extra('Y4', true, { channels: ['PDV'] });
  const v = (await catalog()).version;
  assert.equal((await relate([second, noPrice, pdvOnly, first])).status, 200);
  const seen = async (d?: { token: string }) => (await catalog(d)).products.find((p: any) => p.id === A.productId).relatedProductIds;
  assert.ok((await catalog()).version > v);
  assert.deepEqual(await seen(), [second, first]);
  assert.deepEqual(await seen(A.pdv), [second, pdvOnly, first]);
  assert.equal((await adm('PATCH', `products/${second}`, { expectedVersion: (await product(second)).version, active: false })).status, 200);
  assert.deepEqual(await seen(), [first]);
  assert.equal((await relate([])).status, 200);
  assert.deepEqual(await seen(), []);
});
