/**
 * Payment orchestrator under the failure modes required by AGENTS.md:
 * double-click, concurrency, network failure/timeout, crash between commit and provider,
 * unknown, late payment, and the absence of any manual "mark as paid".
 */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { OrdersService } from '../src/orders/orders.service.js';
import { PaymentsService } from '../src/payments/payments.service.js';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let T: Awaited<ReturnType<typeof buildTenant>>;

before(async () => {
  a = await startApi();
  T = await buildTenant(a, 'P');
});
after(async () => { await a.close(); });

async function kiosk(name: string) {
  const d = await T.enroll('KIOSK', name);
  return d.token.accessToken as string;
}
async function order(token: string, qty = 1) {
  const r = await a.http('POST', '/v1/orders', { token, headers: { 'idempotency-key': key() }, body: { items: [{ variantId: T.variant, quantity: qty }] } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body as { id: string; totalMinor: number };
}
const pay = (token: string, orderId: string, scenario: string, k = key(), method = 'PIX') =>
  a.http('POST', `/v1/orders/${orderId}/payment-intents`, { token, headers: { 'idempotency-key': k }, body: { method, simulation: { scenario } } });
const stock = async () => {
  const ps = await a.http('GET', '/v1/admin/products', { token: T.admin });
  const v = ps.body.flatMap((p: any) => p.variants).find((x: any) => x.id === T.variant);
  return v.stock.find((s: any) => s.branchId === T.branchId) as { onHand: number; reserved: number };
};

test('declined leaves the order payable; a new attempt can then be approved', async () => {
  const t = await kiosk('Decline');
  const o = await order(t);
  const d = await pay(t, o.id, 'declined');
  assert.equal(d.status, 201);
  assert.equal(d.body.status, 'DECLINED');
  assert.equal((await a.http('GET', `/v1/orders/${o.id}`, { token: t })).body.status, 'AWAITING_PAYMENT');
  const ok = await pay(t, o.id, 'approved');
  assert.equal(ok.body.status, 'CONFIRMED');
  assert.equal(ok.body.amountMinor, 2290);
  assert.equal((await a.http('GET', `/v1/orders/${o.id}`, { token: t })).body.status, 'PAID');
  // A second charge on a paid order is impossible.
  assert.equal((await pay(t, o.id, 'approved')).body.error, 'PAYMENT_BLOCKED');
  await a.http('POST', `/v1/orders/${o.id}/acknowledge`, { token: t });
});

test('double click with the same key creates a single attempt', async () => {
  const t = await kiosk('Double');
  const o = await order(t);
  const k = key();
  const [r1, r2] = await Promise.all([pay(t, o.id, 'approved', k), pay(t, o.id, 'approved', k)]);
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  assert.equal(r2.status, 201, JSON.stringify(r2.body));
  assert.equal(r1.body.id, r2.body.id);
  const view = await a.http('GET', `/v1/orders/${o.id}`, { token: t });
  assert.equal(view.body.payments.length, 1);
  assert.equal(view.body.status, 'PAID');
  // Same key, different request = conflict, never a second charge.
  assert.equal((await pay(t, o.id, 'declined', k)).body.error, 'IDEMPOTENCY_CONFLICT');
  await a.http('POST', `/v1/orders/${o.id}/acknowledge`, { token: t });
});

test('concurrent attempts with different keys: only one reaches the provider', async () => {
  const t = await kiosk('Race');
  const o = await order(t);
  const rs = await Promise.all([1, 2, 3, 4].map(() => pay(t, o.id, 'approved')));
  const ok = rs.filter(r => r.status === 201);
  assert.equal(ok.length, 1, JSON.stringify(rs.map(r => r.body)));
  assert.ok(rs.filter(r => r.status !== 201).every(r => r.body.error === 'PAYMENT_BLOCKED'));
  const view = await a.http('GET', `/v1/orders/${o.id}`, { token: t });
  assert.equal(view.body.payments.length, 1);
  await a.http('POST', `/v1/orders/${o.id}/acknowledge`, { token: t });
});

test('timeout becomes UNKNOWN, blocks retry/cancel/new order; only the provider answer resolves it (late approval)', async () => {
  const t = await kiosk('Timeout');
  const o = await order(t, 2);
  const before = await stock();
  const r = await pay(t, o.id, 'timeout');
  assert.equal(r.status, 201);
  assert.equal(r.body.status, 'UNKNOWN');
  assert.equal((await a.http('GET', `/v1/orders/${o.id}`, { token: t })).body.status, 'PAYMENT_UNKNOWN');
  // Never retried automatically, never cancellable, no new order on this device.
  assert.equal((await pay(t, o.id, 'approved')).body.error, 'PAYMENT_BLOCKED');
  assert.equal((await a.http('POST', `/v1/orders/${o.id}/cancel`, { token: t })).body.error, 'CANNOT_CANCEL');
  const second = await a.http('POST', '/v1/orders', { token: t, headers: { 'idempotency-key': key() }, body: { items: [{ variantId: T.variant, quantity: 1 }] } });
  assert.equal(second.body.error, 'ACTIVE_ORDER_EXISTS');
  // The expiry job must not release stock of an uncertain order.
  await a.api.app.get(OrdersService).expireStale(0);
  assert.equal((await a.http('GET', `/v1/orders/${o.id}`, { token: t })).body.status, 'PAYMENT_UNKNOWN');
  // Incident opened for a human.
  const inc = await a.http('GET', '/v1/admin/incidents', { token: T.admin });
  assert.ok(inc.body.some((i: any) => i.paymentId === r.body.id && i.kind === 'PAYMENT_UNKNOWN'));
  // Supervisor asks the provider; the provider reports the charge went through.
  const q = await a.http('POST', `/v1/admin/payments/${r.body.id}/query`, { token: T.admin });
  assert.equal(q.status, 200);
  assert.equal(q.body.status, 'CONFIRMED');
  assert.equal(q.body.resultCode, 'SIM_APPROVED_AFTER_TIMEOUT');
  const after = await stock();
  assert.equal(after.onHand, before.onHand - 2);
  assert.equal(after.reserved, before.reserved - 2);
  assert.equal((await a.http('GET', `/v1/orders/${o.id}`, { token: t })).body.status, 'PAID');
  await a.http('POST', `/v1/orders/${o.id}/acknowledge`, { token: t });
});

test('unknown then declined: order returns to payable and can be cancelled', async () => {
  const t = await kiosk('UnkDecl');
  const o = await order(t);
  const r = await pay(t, o.id, 'unknown_then_declined');
  assert.equal(r.body.status, 'UNKNOWN');
  const q = await a.http('POST', `/v1/admin/payments/${r.body.id}/query`, { token: T.admin });
  assert.equal(q.body.status, 'DECLINED');
  assert.equal((await a.http('GET', `/v1/orders/${o.id}`, { token: t })).body.status, 'AWAITING_PAYMENT');
  assert.equal((await a.http('POST', `/v1/orders/${o.id}/cancel`, { token: t })).body.status, 'CANCELLED');
});

test('provider still uncertain: query keeps UNKNOWN; nobody can force approval', async () => {
  const t = await kiosk('Unknown');
  const o = await order(t);
  const r = await pay(t, o.id, 'unknown');
  const q = await a.http('POST', `/v1/admin/payments/${r.body.id}/query`, { token: T.admin });
  assert.equal(q.body.status, 'UNKNOWN');
  // No endpoint accepts a status from the panel or device.
  for (const [m, path, body] of [
    ['POST', `/v1/admin/payments/${r.body.id}/confirm`, {}],
    ['PATCH', `/v1/admin/payments/${r.body.id}`, { status: 'CONFIRMED' }],
    ['POST', `/v1/admin/orders/${o.id}/mark-paid`, {}],
    ['POST', `/v1/orders/${o.id}/payments/${r.body.id}/confirm`, {}],
  ] as const) {
    const res = await a.http(m, path, { token: path.startsWith('/v1/admin') ? T.admin : t, body });
    assert.equal(res.status, 404, `${m} ${path}`);
  }
  // Sending a status/amount in the intent itself is rejected by the schema.
  const forged = await a.http('POST', `/v1/orders/${o.id}/payment-intents`, { token: t, headers: { 'idempotency-key': key() }, body: { method: 'PIX', status: 'CONFIRMED', amountMinor: 1 } });
  assert.equal(forged.status, 400);
  assert.equal((await a.http('GET', `/v1/orders/${o.id}`, { token: t })).body.status, 'PAYMENT_UNKNOWN');
});

test('crash between commit and provider call: stale PENDING is recovered to UNKNOWN, never to declined', async () => {
  const t = await kiosk('Crash');
  const o = await order(t);
  // Simulates the process dying right after commit 1: a PENDING attempt the provider never saw.
  const row = (await a.prov.query(
    `INSERT INTO payments(tenant_id, order_id, device_id, provider, method, amount_minor, status, idempotency_key, request_fingerprint, simulated, created_at, updated_at)
     SELECT tenant_id, id, device_id, 'SIMULATOR', 'PIX', total_minor, 'PENDING', 'crash-key-0000000001', '\\x00'::bytea, true, now() - interval '10 minutes', now() - interval '10 minutes'
     FROM orders WHERE id = $1 RETURNING id`, [o.id])).rows[0];
  await a.prov.query(`UPDATE orders SET status = 'PAYMENT_PENDING' WHERE id = $1`, [o.id]);
  assert.equal((await pay(t, o.id, 'approved')).body.error, 'PAYMENT_BLOCKED');
  const n = await a.api.app.get(PaymentsService).recoverStale(60);
  assert.ok(n >= 1);
  const view = await a.http('GET', `/v1/orders/${o.id}`, { token: t });
  assert.equal(view.body.status, 'PAYMENT_UNKNOWN');
  assert.equal(view.body.payments.find((p: any) => p.id === row.id).status, 'UNKNOWN');
});

test('simulation is refused when the server runs without the simulator', async () => {
  const b = await startApi({ PAYMENT_PROVIDER: 'none' });
  try {
    const U = await buildTenant(b, 'N');
    const cfg = await b.http('GET', '/v1/device/config', { token: U.kiosk.token });
    assert.equal(cfg.body.simulation, false);
    assert.deepEqual(cfg.body.paymentMethods, []);
    const o = await b.http('POST', '/v1/orders', { token: U.kiosk.token, headers: { 'idempotency-key': key() }, body: { items: [{ variantId: U.variant, quantity: 1 }] } });
    const sim = await b.http('POST', `/v1/orders/${o.body.id}/payment-intents`, { token: U.kiosk.token, headers: { 'idempotency-key': key() }, body: { method: 'PIX', simulation: { scenario: 'approved' } } });
    assert.equal(sim.status, 400);
    const real = await b.http('POST', `/v1/orders/${o.body.id}/payment-intents`, { token: U.kiosk.token, headers: { 'idempotency-key': key() }, body: { method: 'PIX' } });
    assert.equal(real.body.error, 'PAYMENT_METHOD_UNAVAILABLE');
    assert.equal((await b.http('GET', `/v1/orders/${o.body.id}`, { token: U.kiosk.token })).body.status, 'AWAITING_PAYMENT');
  } finally {
    await b.close();
  }
});
