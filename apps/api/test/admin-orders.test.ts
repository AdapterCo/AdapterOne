/** One Manager order search: filters, pages that neither repeat nor skip, and one order with its history. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
let kiosk: string;
const ids: string[] = [];
const order = async () => {
  const o = await a.http('POST', '/v1/orders', { token: kiosk, headers: { 'idempotency-key': key() }, body: { items: [{ variantId: A.variant, quantity: 1 }], note: 'Sem gelo' } });
  assert.ok(o.status < 300, JSON.stringify(o.body));
  return o.body;
};
const list = async (q = '', token = A.admin) => (await a.http('GET', `/v1/admin/orders${q}`, { token }));

before(async () => {
  a = await startApi(); A = await buildTenant(a, 'OA'); B = await buildTenant(a, 'OB');
  kiosk = (await A.enroll('KIOSK', 'Totem Busca')).token.accessToken;
  for (let i = 0; i < 5; i++) {
    const o = await order();
    ids.unshift(o.id);
    assert.equal((await a.http('POST', `/v1/orders/${o.id}/cancel`, { token: kiosk })).status, 200);
  }
});
after(async () => { await a.close(); });

test('pages follow the last order seen, even when a sale happens in between', async () => {
  const p1 = (await list('?limit=2')).body;
  assert.deepEqual([p1.orders.map((o: any) => o.id), p1.hasMore], [ids.slice(0, 2), true]);
  const late = await order();
  await a.http('POST', `/v1/orders/${late.id}/cancel`, { token: kiosk });
  const p2 = (await list(`?limit=2&before=${ids[1]}`)).body;
  const p3 = (await list(`?limit=2&before=${ids[3]}`)).body;
  assert.deepEqual(p2.orders.map((o: any) => o.id), ids.slice(2, 4));
  assert.deepEqual([p3.orders.map((o: any) => o.id), p3.hasMore], [ids.slice(4), false]);
  ids.unshift(late.id);
});

test('period, channel, status and number narrow the list; invalid values are refused', async () => {
  const o = (await list('?limit=1')).body.orders[0];
  const n = async (q: string) => (await list(q)).body.orders.length;
  assert.equal(await n(`?from=${o.businessDate}&to=${o.businessDate}`), ids.length);
  assert.equal(await n('?to=2020-01-01'), 0);
  assert.equal(await n('?from=2999-01-01'), 0);
  assert.equal(await n('?channel=PDV'), 0);
  assert.equal(await n('?channel=KIOSK&status=CANCELLED'), ids.length);
  assert.equal(await n('?status=PAID'), 0);
  assert.deepEqual((await list(`?number=${o.serviceNumber}`)).body.orders.map((x: any) => x.id), [o.id]);
  for (const q of ['?from=2026-02-31', '?from=2026-12-02&to=2026-12-01', '?limit=51', '?number=0', '?status=X', '?before=1', '?branchId=x', '?tenantId=1']) {
    assert.equal((await list(q)).status, 400, q);
  }
});

test('the detail tells who sold, how it was paid and what happened, and stays inside the company', async () => {
  const o = await order();
  const pay = await a.http('POST', `/v1/orders/${o.id}/payment-intents`, { token: kiosk, headers: { 'idempotency-key': key() }, body: { method: 'PIX', simulation: { scenario: 'timeout' } } });
  await a.http('POST', `/v1/admin/payments/${pay.body.id}/query`, { token: A.admin });
  const d = await a.http('GET', `/v1/admin/orders/${o.id}`, { token: A.admin });
  assert.equal(d.status, 200);
  assert.deepEqual([d.body.status, d.body.deviceName, d.body.operatorName, d.body.note], ['PAID', 'Totem Busca', null, 'Sem gelo']);
  assert.equal(d.body.payments[0].status, 'CONFIRMED');
  assert.deepEqual(d.body.incidents.map((i: any) => i.status), ['RESOLVED']);
  const actions = d.body.timeline.map((e: any) => e.action);
  assert.deepEqual([actions[0], actions[1]], ['ORDER_CREATED', 'PAYMENT_STARTED']);
  assert.ok(actions.includes('PAYMENT_CONFIRMED') && actions.includes('INCIDENT_RESOLVED'));
  assert.equal(d.body.timeline[0].actorName, 'Totem Busca');
  assert.equal(d.body.timeline[0].detail.amountMinor, o.totalMinor);
  assert.doesNotMatch(JSON.stringify(d.body), /fingerprint|idempotency|receipt/i);

  assert.equal((await a.http('GET', `/v1/admin/orders/${o.id}`, { token: B.admin })).status, 404);
  assert.equal((await a.http('GET', '/v1/admin/orders/x', { token: A.admin })).status, 404);
  assert.equal((await a.http('GET', `/v1/admin/orders/${o.id}`, { token: kiosk })).status, 401);
  assert.equal((await list(`?before=${o.id}`, B.admin)).body.orders.length, 0);
});
