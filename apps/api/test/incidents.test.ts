/** PAY-016 and ANA-001/PLAT-011: incidents end, without ever changing a payment; the overview uses the store's day. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { PaymentsService } from '../src/payments/payments.service.js';
import { adminSession, buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
before(async () => { a = await startApi(); A = await buildTenant(a, 'IA'); B = await buildTenant(a, 'IB'); });
after(async () => { await a.close(); });

async function sale(T: typeof A, name: string, scenario: string) {
  const token = (await T.enroll('KIOSK', name)).token.accessToken as string;
  const o = await a.http('POST', '/v1/orders', { token, headers: { 'idempotency-key': key() }, body: { items: [{ variantId: T.variant, quantity: 1 }] } });
  const p = await a.http('POST', `/v1/orders/${o.body.id}/payment-intents`, { token, headers: { 'idempotency-key': key() }, body: { method: 'PIX', simulation: { scenario } } });
  return { token, orderId: o.body.id as string, paymentId: p.body.id as string };
}
const incidents = async (T: typeof A, paymentId: string) =>
  (await a.http('GET', '/v1/admin/incidents', { token: T.admin })).body.filter((i: any) => i.paymentId === paymentId) as any[];
const resolve = (T: typeof A, id: string, note: unknown = 'Conferido com o provedor') =>
  a.http('POST', `/v1/admin/incidents/${id}/resolve`, { token: T.admin, body: { note } });

test('an unknown payment cannot be closed by hand; the provider answer closes it', async () => {
  const s = await sale(A, 'Unk', 'timeout');
  const [i] = await incidents(A, s.paymentId);
  assert.equal(i.status, 'OPEN');
  assert.equal((await resolve(A, i.id)).body.error, 'PAYMENT_BLOCKED');
  assert.equal((await a.http('POST', `/v1/admin/payments/${s.paymentId}/query`, { token: A.admin })).body.status, 'CONFIRMED');
  const all = await incidents(A, s.paymentId);
  assert.equal(all.length, 1);
  assert.equal(all[0].status, 'RESOLVED');
  assert.ok(all[0].resolvedAt);
  assert.equal(all[0].resolvedBy, null);
});

test('late payment: closed once, with a note, by an owner or manager of the same company; nothing else changes', async () => {
  const s = await sale(A, 'Late', 'declined');
  assert.equal((await a.http('POST', `/v1/orders/${s.orderId}/cancel`, { token: s.token })).status, 200);
  // The provider contradicts its earlier refusal: a conflict for a human to decide.
  await a.api.app.get(PaymentsService).apply(A.tenantId, s.paymentId, { status: 'CONFIRMED', providerReference: null, resultCode: 'LATE' }, 'TEST', { type: 'SYSTEM', id: null }, null);
  const [i] = await incidents(A, s.paymentId);
  assert.equal(i.kind, 'PAYMENT_STATE_CONFLICT');
  assert.equal(i.status, 'OPEN');
  for (const bad of ['', '    ', 'abc', 'x'.repeat(301), 'linha\nnova', null]) assert.equal((await resolve(A, i.id, bad)).status, 400);
  assert.equal((await resolve(B, i.id)).status, 404);
  const u = await a.prov.createUser('sup-incidents@example.test', 'Sup', 'senha-de-teste-123');
  await a.prov.addMembership(A.tenantId, u.id, 'SUPERVISOR');
  const sup = await adminSession(a.http, 'sup-incidents@example.test', 'senha-de-teste-123', u.totpSecret);
  assert.equal((await a.http('POST', `/v1/admin/incidents/${i.id}/resolve`, { token: sup.accessToken, body: { note: 'Conferido' } })).status, 403);
  const [r1, r2] = await Promise.all([resolve(A, i.id), resolve(A, i.id)]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
  const [done] = await incidents(A, s.paymentId);
  assert.equal(done.status, 'RESOLVED');
  assert.equal(done.note, 'Conferido com o provedor');
  assert.ok(done.resolvedBy);
  assert.equal(done.paymentStatus, 'DECLINED');
  assert.equal((await a.http('GET', `/v1/orders/${s.orderId}`, { token: s.token })).body.status, 'CANCELLED');
});

test('overview: every paid order of the store day, not of the UTC day, and only of the company', async () => {
  const get = async (T: typeof A) => (await a.http('GET', '/v1/admin/overview', { token: T.admin })).body;
  assert.deepEqual(await get(B), { paidOrders: 0, revenueMinor: 0, averageTicketMinor: null, openIncidents: 0, hasSimulatedPayments: false });
  const one = await sale(B, 'O1', 'approved');
  await sale(B, 'O2', 'approved');
  await sale(B, 'O3', 'declined');
  const today = await get(B);
  assert.equal(today.paidOrders, 2);
  assert.equal(today.revenueMinor, 2 * 2290);
  assert.equal(today.averageTicketMinor, 2290);
  // Same instant, previous business day at the store.
  await a.prov.query(`UPDATE orders SET business_date = business_date - 1 WHERE id = $1`, [one.orderId]);
  assert.equal((await get(B)).paidOrders, 1);
  await sale(B, 'O4', 'timeout');
  assert.equal((await get(B)).openIncidents, 1);
});
