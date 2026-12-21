// KEND-004 (consumo no local / retirada) and KSEL-005 (observações por item e por pedido).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let T: Awaited<ReturnType<typeof buildTenant>>;

before(async () => {
  a = await startApi();
  T = await buildTenant(a, 'N', { stock: 3 });
});
after(async () => { await a.close(); });

const order = (body: Record<string, unknown>, k = key()) =>
  a.http('POST', '/v1/orders', { token: T.kiosk.token, headers: { 'idempotency-key': k }, body });
const cancel = (id: string) => a.http('POST', `/v1/orders/${id}/cancel`, { token: T.kiosk.token });
const stock = async () => {
  const ps = await a.http('GET', '/v1/admin/products', { token: T.admin });
  const v = ps.body.flatMap((p: any) => p.variants).find((x: any) => x.id === T.variant);
  return v.stock.find((s: any) => s.branchId === T.branchId) as { onHand: number; reserved: number };
};

test('notes split lines of the same product, equal notes merge, and the snapshot keeps them', async () => {
  const o = await order({
    fulfillment: 'TAKEAWAY',
    note: '  Entregar no balcão 2  ',
    items: [
      { variantId: T.variant, quantity: 1, note: 'sem cebola' },
      { variantId: T.variant, quantity: 1 },
      { variantId: T.variant, quantity: 1, note: ' sem cebola ' },
    ],
  });
  assert.equal(o.status, 201, JSON.stringify(o.body));
  assert.equal(o.body.fulfillment, 'TAKEAWAY');
  assert.equal(o.body.note, 'Entregar no balcão 2');
  assert.deepEqual(o.body.items.map((i: any) => [i.quantity, i.note]), [[1, null], [2, 'sem cebola']]);
  assert.equal(o.body.totalMinor, 3 * 2290);
  assert.equal((await stock()).reserved, 3, 'both lines reserve the same stock position');

  const r = await a.http('GET', `/v1/orders/${o.body.id}`, { token: T.kiosk.token });
  assert.deepEqual([r.body.fulfillment, r.body.note, r.body.items[1].note], ['TAKEAWAY', 'Entregar no balcão 2', 'sem cebola']);

  assert.equal((await cancel(o.body.id)).body.status, 'CANCELLED');
  assert.equal((await stock()).reserved, 0, 'cancel releases every line');
});

test('stock is checked per product across lines with different notes', async () => {
  const items = [
    { variantId: T.variant, quantity: 2, note: 'sem cebola' },
    { variantId: T.variant, quantity: 2, note: 'bem passado' },
  ];
  const q = await a.http('POST', '/v1/orders/quote', { token: T.kiosk.token, body: { items } });
  assert.equal(q.body.error, 'INSUFFICIENT_STOCK', JSON.stringify(q.body));
  assert.equal((await order({ items })).body.error, 'INSUFFICIENT_STOCK');
  assert.equal((await stock()).reserved, 0);
});

test('free text is validated: length, control characters, blank means absent, unknown fulfillment refused', async () => {
  const one = (extra: Record<string, unknown>, lineNote?: unknown) =>
    a.http('POST', '/v1/orders/quote', { token: T.kiosk.token, body: { items: [{ variantId: T.variant, quantity: 1, ...(lineNote !== undefined ? { note: lineNote } : {}) }], ...extra } });
  assert.equal((await one({}, 'x'.repeat(141))).status, 400);
  assert.equal((await one({ note: 'y'.repeat(201) })).status, 400);
  assert.equal((await one({}, 'linha1\nlinha2')).status, 400);
  assert.equal((await one({ note: 'a\u0000b' })).status, 400);
  assert.equal((await one({ fulfillment: 'DELIVERY' })).status, 400);
  const blank = await one({ note: '   ', fulfillment: 'DINE_IN' }, '  ');
  assert.equal(blank.status, 200, JSON.stringify(blank.body));
  assert.deepEqual([blank.body.note, blank.body.fulfillment, blank.body.items[0].note], [null, 'DINE_IN', null]);
});

test('idempotency covers notes and fulfillment; orders without them keep replaying', async () => {
  const k = key();
  const base = { items: [{ variantId: T.variant, quantity: 1, note: 'sem gelo' }], fulfillment: 'DINE_IN' };
  const first = await order(base, k);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal((await order(base, k)).body.id, first.body.id);
  assert.equal((await order({ ...base, fulfillment: 'TAKEAWAY' }, k)).body.error, 'IDEMPOTENCY_CONFLICT');
  assert.equal((await order({ ...base, items: [{ variantId: T.variant, quantity: 1, note: 'com gelo' }] }, k)).body.error, 'IDEMPOTENCY_CONFLICT');
  assert.equal((await cancel(first.body.id)).status, 200);

  const k2 = key();
  const plain = await order({ items: [{ variantId: T.variant, quantity: 1 }] }, k2);
  assert.deepEqual([plain.body.fulfillment, plain.body.note, plain.body.items[0].note], [null, null, null]);
  assert.equal((await order({ items: [{ variantId: T.variant, quantity: 1 }] }, k2)).body.id, plain.body.id);
  assert.equal((await cancel(plain.body.id)).status, 200);
});
