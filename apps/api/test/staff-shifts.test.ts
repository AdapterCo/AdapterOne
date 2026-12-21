// SHIFT-002 (per-shift sales summary) and STAFF-003 (block/unblock operators, revoke sessions,
// administrative shift close) — including cross-tenant negatives.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'SA', { stock: 50 });
  B = await buildTenant(a, 'SB', { stock: 50 });
});
after(async () => { await a.close(); });

const op = (t: typeof A) => ({ 'x-operator-token': t.pdv.operator });

async function sell(t: typeof A, token: string, headers: Record<string, string>, method: string, scenario = 'approved', variant = t.variant) {
  const o = await a.http('POST', '/v1/orders', { token, headers: { ...headers, 'idempotency-key': key() }, body: { items: [{ variantId: variant, quantity: 1 }] } });
  assert.equal(o.status, 201, JSON.stringify(o.body));
  const pay = await a.http('POST', `/v1/orders/${o.body.id}/payment-intents`, {
    token, headers: { ...headers, 'idempotency-key': key() }, body: { method, simulation: { scenario } },
  });
  if (scenario === 'approved') {
    assert.equal(pay.body.status, 'CONFIRMED', JSON.stringify(pay.body));
    assert.equal((await a.http('POST', `/v1/orders/${o.body.id}/acknowledge`, { token, headers })).status, 200);
  }
  return o.body as { id: string; totalMinor: number };
}

test('shift summary totals only confirmed money per method, links orders to the shift and ignores kiosk sales', async () => {
  const open = await a.http('POST', '/v1/device/shift/open', { token: A.pdv.token, headers: op(A) });
  assert.equal(open.status, 201, JSON.stringify(open.body));
  const shiftId = open.body.id as string;

  const pix = await sell(A, A.pdv.token, op(A), 'PIX');
  const debit = await sell(A, A.pdv.token, op(A), 'DEBIT', 'approved', A.variant2);
  const declined = await sell(A, A.pdv.token, op(A), 'CREDIT', 'declined');
  assert.equal((await a.http('POST', `/v1/orders/${declined.id}/cancel`, { token: A.pdv.token, headers: op(A) })).body.status, 'CANCELLED');
  await sell(A, A.kiosk.token, {}, 'PIX'); // kiosk sale: never part of a POS shift

  const s = await a.http('GET', `/v1/admin/shifts/${shiftId}/summary`, { token: A.admin });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.deepEqual(s.body.orders, { paid: 2, cancelled: 1, uncertain: 0, open: 0, refunds: 0 });
  assert.deepEqual(s.body.payments.map((m: any) => [m.method, m.count, m.amountMinor]), [['DEBIT', 1, debit.totalMinor], ['PIX', 1, pix.totalMinor]]);
  assert.equal(s.body.receivedMinor, pix.totalMinor + debit.totalMinor);
  assert.ok(Number.isInteger(s.body.receivedMinor));
  assert.equal(s.body.includesSimulated, true);
  assert.equal(s.body.shift.status, 'OPEN');

  // Tenant B can neither read A's summary nor close A's shift.
  assert.equal((await a.http('GET', `/v1/admin/shifts/${shiftId}/summary`, { token: B.admin })).status, 404);
  assert.equal((await a.http('POST', `/v1/admin/shifts/${shiftId}/close`, { token: B.admin })).status, 404);
  assert.equal((await a.http('GET', '/v1/admin/shifts/not-a-uuid/summary', { token: A.admin })).status, 404);

  assert.equal((await a.http('POST', '/v1/device/shift/close', { token: A.pdv.token, headers: op(A) })).status, 200);
});

test('blocking an operator revokes sessions immediately; admin closes the orphan shift; unblocking restores sign-in', async () => {
  const open = await a.http('POST', '/v1/device/shift/open', { token: B.pdv.token, headers: op(B) });
  assert.equal(open.status, 201, JSON.stringify(open.body));

  const list = await a.http('GET', '/v1/admin/operators', { token: B.admin });
  assert.equal(list.status, 200);
  const me = list.body.find((o: any) => o.name === 'Operador');
  assert.ok(me, JSON.stringify(list.body));
  assert.equal(me.status, 'ACTIVE');
  assert.ok(me.activeSessions >= 1);
  assert.equal(me.openShiftId, open.body.id);
  assert.equal(JSON.stringify(list.body).includes(B.accessCode), false, 'access codes are never returned');

  // Cross-tenant: A cannot see or block B's operator.
  assert.equal((await a.http('GET', '/v1/admin/operators', { token: A.admin })).body.some((o: any) => o.id === me.id), false);
  assert.equal((await a.http('POST', `/v1/admin/operators/${me.id}/disable`, { token: A.admin })).status, 404);

  const blocked = await a.http('POST', `/v1/admin/operators/${me.id}/disable`, { token: B.admin });
  assert.equal(blocked.status, 200, JSON.stringify(blocked.body));
  assert.equal(blocked.body.status, 'DISABLED');
  assert.ok(blocked.body.revokedSessions >= 1);

  // The live token stops working at once, and the access code no longer signs in.
  assert.equal((await a.http('GET', '/v1/device/shift', { token: B.pdv.token, headers: op(B) })).status, 401);
  const order = await a.http('POST', '/v1/orders', { token: B.pdv.token, headers: { ...op(B), 'idempotency-key': key() }, body: { items: [{ variantId: B.variant, quantity: 1 }] } });
  assert.equal(order.status, 401);
  assert.notEqual((await a.http('POST', '/v1/device/operator-sessions', { token: B.pdv.token, body: { accessCode: B.accessCode } })).status, 201);

  // The shift stays OPEN until a manager closes it; the close is attributed to the admin user.
  const closed = await a.http('POST', `/v1/admin/shifts/${open.body.id}/close`, { token: B.admin });
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
  assert.equal(closed.body.status, 'CLOSED');
  assert.equal((await a.http('POST', `/v1/admin/shifts/${open.body.id}/close`, { token: B.admin })).status, 409);
  const summary = await a.http('GET', `/v1/admin/shifts/${open.body.id}/summary`, { token: B.admin });
  assert.equal(summary.body.shift.closedByUserId, B.userId);

  const audit = await a.http('GET', '/v1/admin/audit', { token: B.admin });
  const actions = (audit.body.items ?? audit.body).map((e: any) => e.action);
  assert.ok(actions.includes('OPERATOR_DISABLED') && actions.includes('SHIFT_CLOSED_BY_ADMIN'), JSON.stringify(actions.slice(0, 10)));

  assert.equal((await a.http('POST', `/v1/admin/operators/${me.id}/enable`, { token: B.admin })).body.status, 'ACTIVE');
  assert.equal((await a.http('POST', '/v1/device/operator-sessions', { token: B.pdv.token, body: { accessCode: B.accessCode } })).status, 201);
});

test('an administrator cannot close a shift while a payment on that POS is uncertain', async () => {
  const device = await A.enroll('PDV', 'Caixa incerto');
  const token = device.token.accessToken as string;
  const signIn = await a.http('POST', '/v1/device/operator-sessions', { token, body: { accessCode: A.accessCode } });
  const headers = { 'x-operator-token': signIn.body.operatorToken as string };
  const open = await a.http('POST', '/v1/device/shift/open', { token, headers });
  assert.equal(open.status, 201, JSON.stringify(open.body));
  await sell(A, token, headers, 'PIX', 'unknown');

  const close = await a.http('POST', `/v1/admin/shifts/${open.body.id}/close`, { token: A.admin });
  assert.equal(close.status, 409);
  assert.equal(close.body.error, 'PAYMENT_BLOCKED');
  const s = await a.http('GET', `/v1/admin/shifts/${open.body.id}/summary`, { token: A.admin });
  assert.equal(s.body.orders.uncertain, 1);
  assert.equal(s.body.receivedMinor, 0, 'uncertain money is never counted as received');
});
