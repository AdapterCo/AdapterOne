// KUI-007: destaques (marcados pelo estabelecimento) e mais pedidos (pedidos pagos, agregados, por loja).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
let fries: { productId: string; variant: string };

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'FA');
  B = await buildTenant(a, 'FB');
  const p = await a.http('POST', '/v1/admin/products', { token: A.admin, body: {
    categoryId: A.categoryId, name: 'Batata', variants: [{ sku: 'FA-FRIES', name: 'Batata' }],
  } });
  fries = { productId: p.body.id, variant: p.body.variants[0].id };
  await a.http('PUT', '/v1/admin/prices', { token: A.admin, body: { branchId: A.branchId, variantId: fries.variant, amountMinor: 1190 } });
  await a.http('POST', '/v1/admin/stock/adjustments', { token: A.admin, body: { branchId: A.branchId, variantId: fries.variant, delta: 50, reason: 'Carga' } });
});
after(async () => { await a.close(); });

const catalog = async (T = A) => JSON.parse((await a.http('GET', '/v1/catalog', { token: T.kiosk.token })).body.payload);
const product = async (id: string) => (await a.http('GET', '/v1/admin/products', { token: A.admin })).body.find((p: any) => p.id === id);

/** Creates and pays (simulated) a kiosk order. */
async function sell(items: { variantId: string; quantity: number }[], pay = true) {
  const o = await a.http('POST', '/v1/orders', { token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: { items } });
  assert.equal(o.status, 201, JSON.stringify(o.body));
  if (!pay) {
    // A kiosk holds one active order: cancel it (a cancelled order never counts either).
    assert.equal((await a.http('POST', `/v1/orders/${o.body.id}/cancel`, { token: A.kiosk.token })).status, 200);
    return o.body;
  }
  const p = await a.http('POST', `/v1/orders/${o.body.id}/payment-intents`, {
    token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: { method: 'PIX', simulation: { scenario: 'approved' } },
  });
  assert.equal(p.body.status, 'CONFIRMED', JSON.stringify(p.body));
  assert.equal((await a.http('POST', `/v1/orders/${o.body.id}/acknowledge`, { token: A.kiosk.token })).status, 200);
  return o.body;
}

test('featured is set by the establishment and travels in the signed catalog', async () => {
  assert.equal((await product(A.productId)).featured, false);
  const r = await a.http('PATCH', `/v1/admin/products/${A.productId}`, { token: A.admin, body: { expectedVersion: (await product(A.productId)).version, featured: true } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await product(A.productId)).featured, true);
  const c = await catalog();
  assert.equal(c.products.find((p: any) => p.id === A.productId).featured, true);
  assert.equal(c.products.find((p: any) => p.id === fries.productId).featured, false);
});

test('best sellers count only paid units at this branch, need 3 units, rank by units, and stay per tenant', async () => {
  assert.deepEqual((await catalog()).bestSellers, [], 'no sales yet');

  await sell([{ variantId: A.variant, quantity: 1 }, { variantId: A.variant2, quantity: 1 }]); // Burger: 2 units (two variants)
  await sell([{ variantId: fries.variant, quantity: 9 }], false); // unpaid: never counts
  assert.deepEqual((await catalog()).bestSellers, [], 'below the minimum and unpaid ignored');

  await sell([{ variantId: A.variant, quantity: 1 }]); // Burger: 3
  assert.deepEqual((await catalog()).bestSellers, [A.productId]);

  await sell([{ variantId: fries.variant, quantity: 4 }]); // Batata: 4
  assert.deepEqual((await catalog()).bestSellers, [fries.productId, A.productId], 'ranked by units');

  // A product the device cannot see is not suggested.
  const v = (await product(fries.productId)).version;
  assert.equal((await a.http('PATCH', `/v1/admin/products/${fries.productId}`, { token: A.admin, body: { expectedVersion: v, channels: ['PDV'] } })).status, 200);
  assert.deepEqual((await catalog()).bestSellers, [A.productId]);

  assert.deepEqual((await catalog(B)).bestSellers, [], 'another tenant never sees A\'s sales');
});
