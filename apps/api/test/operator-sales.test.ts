// POS-012: consultar vendas anteriores conforme permissão (operador: só as próprias, na loja, até 30 dias).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
type Pos = { token: string; operator: string };
let pos2Ana: Pos; // same operator as A.pdv, on another POS
let pos2Bia: Pos; // another operator
const call = (method: string, path: string, d: Pos, body?: unknown) =>
  a.http(method, path, { token: d.token, body, headers: { 'x-operator-token': d.operator, 'idempotency-key': key() } });
const S = '/v1/device/sales';
const signIn = async (token: string, accessCode: string): Promise<Pos> =>
  ({ token, operator: (await a.http('POST', '/v1/device/operator-sessions', { token, body: { accessCode } })).body.operatorToken });
const sell = async (d: Pos, T: { variant: string }, quantity = 1, pay = true) => {
  const o = await call('POST', '/v1/orders', d, { items: [{ variantId: T.variant, quantity }] });
  assert.equal(o.status, 201, JSON.stringify(o.body));
  if (pay) {
    const p = await call('POST', `/v1/orders/${o.body.id}/payment-intents`, d, { method: 'PIX' });
    assert.equal(p.body.status, 'CONFIRMED', JSON.stringify(p.body));
    assert.equal((await call('POST', `/v1/orders/${o.body.id}/acknowledge`, d)).status, 200);
  }
  return o.body;
};

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'OA');
  B = await buildTenant(a, 'OB');
  const d = await A.enroll('PDV', 'Caixa 2');
  await a.http('POST', '/v1/admin/operators', { token: A.admin, body: { name: 'Bia', branchId: A.branchId, accessCode: '918273' } });
  pos2Ana = await signIn(d.token.accessToken, A.accessCode);
  pos2Bia = { token: pos2Ana.token, operator: '' };
});
after(async () => { await a.close(); });

test('an operator sees only their own sales, from every POS of the branch', async () => {
  assert.equal((await a.http('GET', S, { token: A.kiosk.token })).status, 403);
  assert.equal((await a.http('GET', S, { token: A.pdv.token })).body.error, 'OPERATOR_REQUIRED');
  const empty = await call('GET', S, A.pdv);
  assert.deepEqual([empty.status, empty.body.sales, empty.body.hasMore], [200, [], false], 'no open shift needed');

  await call('POST', '/v1/device/shift/open', A.pdv);
  const s1 = await sell(A.pdv, A, 2);
  assert.equal((await call('POST', '/v1/device/shift/open', pos2Ana)).status, 201);
  const s2 = await sell(pos2Ana, A);
  assert.equal((await call('POST', '/v1/device/shift/close', pos2Ana)).status, 200);
  pos2Bia = await signIn(pos2Ana.token, '918273');
  assert.equal((await call('POST', '/v1/device/shift/open', pos2Bia)).status, 201);
  const s3 = await sell(pos2Bia, A);
  // The sales of a kiosk belong to no operator.
  assert.equal((await a.http('POST', '/v1/orders', { token: A.kiosk.token, body: { items: [{ variantId: A.variant, quantity: 1 }] }, headers: { 'idempotency-key': key() } })).status, 201);

  const ana = (await call('GET', S, A.pdv)).body;
  assert.deepEqual(ana.sales.map((x: any) => x.id), [s2.id, s1.id]);
  assert.deepEqual([ana.sales[1].units, ana.sales[1].totalMinor, ana.sales[1].status, ana.sales[1].deviceName, ana.sales[0].deviceName], [2, 4580, 'PAID', 'Caixa 1', 'Caixa 2']);
  assert.deepEqual((await call('GET', S, pos2Bia)).body.sales.map((x: any) => x.id), [s3.id]);
  assert.deepEqual((await call('GET', `${S}?number=${s1.serviceNumber}`, A.pdv)).body.sales.map((x: any) => x.id), [s1.id]);
  assert.deepEqual((await call('GET', `${S}?number=${s3.serviceNumber}`, A.pdv)).body.sales, [], "another operator's number");

  const d = await call('GET', `${S}/${s2.id}`, A.pdv);
  assert.deepEqual([d.status, d.body.items.length, d.body.payments[0].method, d.body.payments[0].status], [200, 1, 'PIX', 'CONFIRMED']);
  assert.equal((await call('GET', `${S}/${s3.id}`, A.pdv)).status, 404);
  assert.equal((await call('GET', `${S}/x`, A.pdv)).status, 404);
  assert.deepEqual((await call('GET', '/v1/orders', pos2Bia)).body.map((x: any) => x.id), [s3.id], "the terminal's list hides the previous operator's closed sale");
});

test('an open order left by another operator is still recovered on that terminal', async () => {
  const o = await sell(pos2Bia, A, 1, false);
  assert.equal((await call('POST', '/v1/device/shift/close', pos2Bia)).status, 200);
  const ana = await signIn(pos2Bia.token, A.accessCode);
  const l = await call('GET', '/v1/orders', ana);
  assert.equal(l.body[0]?.id, o.id, JSON.stringify(l.body));
  assert.equal((await call('GET', S, ana)).body.sales.some((x: any) => x.id === o.id), false);
});

test('isolation, dates and limits', async () => {
  await call('POST', '/v1/device/shift/open', B.pdv);
  const b = await sell(B.pdv, B);
  assert.equal((await call('GET', `${S}/${b.id}`, A.pdv)).status, 404);
  assert.equal((await call('GET', S, { token: A.pdv.token, operator: B.pdv.operator })).body.error, 'OPERATOR_REQUIRED');

  const { today, oldest } = (await call('GET', S, B.pdv)).body;
  const shift = (d: string, n: number) => new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10);
  assert.equal(oldest, shift(today, -30));
  for (const q of [`date=${shift(today, 1)}`, `date=${shift(oldest, -1)}`, 'date=2026-02-31', 'date=x', 'number=0', 'number=1e3', 'operatorId=x'])
    assert.equal((await call('GET', `${S}?${q}`, B.pdv)).status, 400, q);

  const su = new pg.Client({ connectionString: a.db.superuserUrl });
  await su.connect();
  try {
    await su.query('UPDATE orders SET business_date = $1 WHERE id = $2', [oldest, b.id]);
    assert.deepEqual((await call('GET', S, B.pdv)).body.sales, []);
    assert.equal((await call('GET', `${S}?date=${oldest}`, B.pdv)).body.sales[0].id, b.id);
    await su.query('UPDATE orders SET business_date = $1 WHERE id = $2', [shift(oldest, -1), b.id]);
    assert.equal((await call('GET', `${S}/${b.id}`, B.pdv)).status, 404, 'older than the window');
  } finally { await su.end(); }
});
