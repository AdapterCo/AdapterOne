// MORG-002: horário de funcionamento — fora dele o totem não inicia vendas; quem decide é o servidor.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { acceptsOrders, isOpen, nextOpening } from '../src/common/opening-hours.js';
import { adminSession, buildTenant, key, startApi, type Api } from './helpers.js';

const w = (weekday: number, startMinute: number, endMinute: number) => ({ weekday, startMinute, endMinute });

test('rule: open, 10 minutes to finish after closing (also past midnight), next opening', () => {
  assert.equal(isOpen([], 3, 0), true, 'no hours = always open');
  const ws = [w(1, 660, 900), w(1, 1080, 1440), w(6, 1200, 1440)];
  assert.deepEqual([659, 660, 899, 900].map(m => isOpen(ws, 1, m)), [false, true, true, false]);
  assert.deepEqual([900, 909, 910].map(m => acceptsOrders(ws, 1, m)), [true, true, false]);
  assert.deepEqual([[2, 9], [2, 10], [0, 9], [0, 10]].map(([d, m]) => acceptsOrders(ws, d!, m!)), [true, false, true, false]);
  assert.equal(acceptsOrders(ws, 1, 655), false, 'no tolerance before opening');
  assert.deepEqual(nextOpening(ws, 1, 950), { daysAhead: 0, weekday: 1, startMinute: 1080 });
  assert.deepEqual(nextOpening(ws, 0, 100), { daysAhead: 1, weekday: 1, startMinute: 660 });
  assert.deepEqual(nextOpening([w(1, 660, 900)], 1, 950), { daysAhead: 7, weekday: 1, startMinute: 660 });
});

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
type Dev = { token: string; operator?: string };
const call = (method: string, path: string, d: Dev, body?: unknown, k = key()) =>
  a.http(method, path, { token: d.token, body, headers: { ...(d.operator ? { 'x-operator-token': d.operator } : {}), 'idempotency-key': k } });
const set = (id: string, hours: unknown, token = A.admin) => a.http('PUT', `/v1/admin/branches/${id}/hours`, { token, body: { hours } });
const beat = (d: Dev) => call('POST', '/v1/device/heartbeat', d, {
  appVersion: '0.2.0', pinpad: 'NOT_CONFIGURED', printer: 'NOT_CONFIGURED', scanner: 'NOT_CONFIGURED', connectivity: 'ONLINE', pendingLocalEvents: 0 });
const cart = () => ({ items: [{ variantId: A.variant, quantity: 1 }] });
let branch: string;
let otherDay: number;
const su = async (sql: string, args: unknown[]) => {
  const c = new pg.Client({ connectionString: a.db.superuserUrl });
  await c.connect();
  try { return (await c.query(sql, args)).rows; } finally { await c.end(); }
};

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'HA');
  B = await buildTenant(a, 'HB');
  branch = (await a.http('GET', '/v1/admin/branches', { token: A.admin })).body[0].id;
  // Three days from now in the branch: closed at any time the test runs.
  otherDay = ((await su('SELECT extract(dow FROM now() AT TIME ZONE timezone)::int AS d FROM branches WHERE id = $1', [branch]))[0].d + 3) % 7;
});
after(async () => { await a.close(); });

test('only OWNER and MANAGER of the tenant; invalid hours refused; repeat not audited', async () => {
  const user = await a.prov.createUser('sup.ha@example.test', 'Sup', 'Senha-de-teste-supervisor1');
  await a.prov.addMembership(A.tenantId, user.id, 'SUPERVISOR');
  const sup = await adminSession(a.http, 'sup.ha@example.test', 'Senha-de-teste-supervisor1', user.totpSecret);
  const ok = [w(1, 660, 900)];
  assert.equal((await set(branch, ok, sup.accessToken)).status, 403);
  assert.equal((await set(branch, ok, B.admin)).status, 404);
  assert.equal((await set(branch, ok, A.kiosk.token)).status, 401);
  for (const bad of [[w(7, 0, 60)], [w(1, 900, 660)], [w(1, 0, 1441)], [w(1, 600, 800), w(1, 700, 900)], 'x']) {
    assert.equal((await set(branch, bad)).status, 400, JSON.stringify(bad));
  }
  assert.deepEqual((await a.http('GET', '/v1/admin/branches', { token: A.admin })).body[0].hours, []);

  const r = await set(branch, [w(2, 0, 120), w(1, 1080, 1440)]);
  assert.deepEqual([r.status, r.body.hours], [200, [w(1, 1080, 1440), w(2, 0, 120)]]);
  await set(branch, [w(1, 1080, 1440), w(2, 0, 120)]);
  assert.deepEqual((await a.http('GET', '/v1/admin/branches', { token: A.admin })).body[0].hours, r.body.hours);
  assert.deepEqual((await a.http('GET', '/v1/admin/branches', { token: B.admin })).body.flatMap((b: any) => b.hours), []);
  await set(branch, []);
  assert.deepEqual(await su("SELECT detail FROM audit_events WHERE entity_id = $1 AND action = 'BRANCH_HOURS_CHANGED' ORDER BY created_at", [branch]),
    [{ detail: { hours: '1 1080-1440;2 0-120' } }, { detail: { hours: '' } }]);
});

test('closed: kiosk starts no sale but finishes the existing order; POS keeps selling; reopening is immediate', async () => {
  const k = key();
  const o = await call('POST', '/v1/orders', A.kiosk, cart(), k);
  assert.equal(o.status, 201);
  assert.equal((await set(branch, [w(otherDay, 600, 1200)])).status, 200);
  assert.equal((await call('POST', '/v1/orders', A.kiosk, cart(), k)).body.id, o.body.id, 'a lost response is still replayed');
  assert.equal((await call('POST', `/v1/orders/${o.body.id}/payment-intents`, A.kiosk, { method: 'PIX' })).body.status, 'CONFIRMED');
  assert.equal((await call('POST', `/v1/orders/${o.body.id}/acknowledge`, A.kiosk)).status, 200);
  for (const path of ['/v1/orders', '/v1/orders/quote']) {
    const r = await call('POST', path, A.kiosk, cart());
    assert.deepEqual([r.status, r.body.error], [409, 'STORE_CLOSED'], path);
  }
  const closed = { open: false, nextOpening: { daysAhead: 3, weekday: otherDay, startMinute: 600 } };
  assert.deepEqual((await beat(A.kiosk)).body.store, closed);
  assert.deepEqual((await call('GET', '/v1/device/config', A.kiosk)).body.store, closed);

  assert.equal((await call('POST', '/v1/device/shift/open', A.pdv)).status, 201);
  const pos = await call('POST', '/v1/orders', A.pdv, cart());
  assert.equal(pos.status, 201, JSON.stringify(pos.body));
  assert.equal((await call('POST', `/v1/orders/${pos.body.id}/cancel`, A.pdv)).status, 200);

  await set(branch, Array.from({ length: 7 }, (_, d) => w(d, 0, 1440)));
  assert.deepEqual((await beat(A.kiosk)).body.store, { open: true, nextOpening: null });
  assert.equal((await call('POST', '/v1/orders/quote', A.kiosk, cart())).status, 200);
});
