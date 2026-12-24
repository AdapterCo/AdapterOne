// DEV-008: modo manutenção — bloqueio remoto autorizado que nunca interrompe um pedido existente.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { adminSession, buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
type Dev = { token: string; operator?: string };
const call = (method: string, path: string, d: Dev, body?: unknown, k = key()) =>
  a.http(method, path, { token: d.token, body, headers: { ...(d.operator ? { 'x-operator-token': d.operator } : {}), 'idempotency-key': k } });
const set = (id: string, on: boolean, token = A.admin, body: unknown = {}) =>
  a.http('POST', `/v1/admin/devices/${id}/maintenance${on ? '' : '/end'}`, { token, body });
const device = async (id: string) => (await a.http('GET', '/v1/admin/devices', { token: A.admin })).body.find((d: any) => d.id === id);
const beat = (d: Dev) => call('POST', '/v1/device/heartbeat', d, {
  appVersion: '0.2.0', pinpad: 'NOT_CONFIGURED', printer: 'NOT_CONFIGURED', scanner: 'NOT_CONFIGURED', connectivity: 'ONLINE', pendingLocalEvents: 0 });
const cart = () => ({ items: [{ variantId: A.variant, quantity: 1 }] });

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'MA');
  B = await buildTenant(a, 'MB');
});
after(async () => { await a.close(); });

test('only OWNER and MANAGER of the tenant; valid reason; repeat changes nothing; audited', async () => {
  const user = await a.prov.createUser('sup.ma@example.test', 'Sup', 'Senha-de-teste-supervisor1');
  await a.prov.addMembership(A.tenantId, user.id, 'SUPERVISOR');
  const sup = await adminSession(a.http, 'sup.ma@example.test', 'Senha-de-teste-supervisor1', user.totpSecret);
  assert.equal((await set(A.kiosk.id, true, sup.accessToken)).status, 403);
  assert.equal((await set(A.kiosk.id, true, B.admin)).status, 404);
  assert.equal((await set(A.kiosk.id, true, A.kiosk.token)).status, 401);
  for (const reason of ['x', 'a'.repeat(121), 'linha\u0007x']) assert.equal((await set(A.kiosk.id, true, A.admin, { reason })).status, 400);
  assert.equal((await device(A.kiosk.id)).maintenanceSince, null);

  const on = await set(A.kiosk.id, true, A.admin, { reason: 'Troca da impressora' });
  assert.deepEqual([on.status, on.body.maintenanceReason, on.body.openOrder], [200, 'Troca da impressora', false]);
  const again = await set(A.kiosk.id, true, A.admin, { reason: 'Outro motivo' });
  assert.deepEqual([again.body.maintenanceSince, again.body.maintenanceReason], [on.body.maintenanceSince, 'Troca da impressora']);
  const off = await set(A.kiosk.id, false);
  assert.deepEqual([off.body.maintenanceSince, off.body.maintenanceReason], [null, null]);
  await set(A.kiosk.id, false);
  const su = new pg.Client({ connectionString: a.db.superuserUrl });
  await su.connect();
  try {
    const audit = (await su.query("SELECT action, detail FROM audit_events WHERE entity_id = $1 AND action LIKE 'DEVICE_MAINTENANCE%' ORDER BY created_at", [A.kiosk.id])).rows;
    assert.deepEqual(audit, [{ action: 'DEVICE_MAINTENANCE_STARTED', detail: { reason: 'Troca da impressora' } }, { action: 'DEVICE_MAINTENANCE_ENDED', detail: {} }]);
  } finally { await su.end(); }
});

test('kiosk: new sales are refused, the order that exists is paid and finished, other devices keep selling', async () => {
  const k = key();
  const o = await call('POST', '/v1/orders', A.kiosk, cart(), k);
  assert.equal(o.status, 201);
  assert.equal((await set(A.kiosk.id, true)).body.openOrder, true);
  assert.equal((await call('POST', '/v1/orders', A.kiosk, cart(), k)).body.id, o.body.id, 'a lost response is still replayed');
  assert.equal((await call('POST', '/v1/orders', A.kiosk, cart())).body.error, 'ACTIVE_ORDER_EXISTS', 'the open order is recovered first');
  assert.equal((await call('POST', `/v1/orders/${o.body.id}/payment-intents`, A.kiosk, { method: 'PIX' })).body.status, 'CONFIRMED');
  assert.equal((await device(A.kiosk.id)).openOrder, true, 'paid but not finished');
  assert.equal((await call('POST', `/v1/orders/${o.body.id}/acknowledge`, A.kiosk)).status, 200);
  assert.equal((await device(A.kiosk.id)).openOrder, false);

  for (const path of ['/v1/orders', '/v1/orders/quote']) {
    const r = await call('POST', path, A.kiosk, cart());
    assert.deepEqual([r.status, r.body.error], [409, 'DEVICE_MAINTENANCE'], path);
  }
  const b = await beat(A.kiosk);
  assert.equal(b.body.maintenance, true);
  assert.equal(JSON.stringify(b.body).includes('reason'), false);
  assert.equal((await call('GET', '/v1/device/config', A.kiosk)).body.maintenance, true);
  assert.equal((await beat({ token: A.pdv.token })).body.maintenance, false);

  await set(A.kiosk.id, false);
  const after = await call('POST', '/v1/orders', A.kiosk, cart());
  assert.equal(after.status, 201);
  assert.equal((await call('POST', `/v1/orders/${after.body.id}/cancel`, A.kiosk)).status, 200);
});

test('POS: the operator can put the sale aside and close the shift, not sell, resume or open a shift', async () => {
  assert.equal((await call('POST', '/v1/device/shift/open', A.pdv)).status, 201);
  await set(A.pdv.id, true);
  assert.equal((await call('POST', '/v1/orders', A.pdv, cart())).body.error, 'DEVICE_MAINTENANCE');
  const s = await call('POST', '/v1/device/suspended-sales', A.pdv, { sale: cart() });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  assert.equal((await call('POST', `/v1/device/suspended-sales/${s.body.id}/resume`, A.pdv)).body.error, 'DEVICE_MAINTENANCE');
  assert.equal((await call('GET', '/v1/device/suspended-sales', A.pdv)).body.length, 1, 'still there for another POS');
  assert.equal((await call('POST', '/v1/device/shift/close', A.pdv)).status, 200);
  assert.equal((await call('POST', '/v1/device/shift/open', A.pdv)).body.error, 'DEVICE_MAINTENANCE');
  await set(A.pdv.id, false);
  assert.equal((await call('POST', '/v1/device/shift/open', A.pdv)).status, 201);
  assert.equal((await call('POST', `/v1/device/suspended-sales/${s.body.id}/resume`, A.pdv)).status, 200);
});

test('a revoked device cannot enter maintenance', async () => {
  await a.http('POST', `/v1/admin/devices/${A.pdv.id}/revoke`, { token: A.admin });
  assert.equal((await set(A.pdv.id, true)).status, 409);
});
