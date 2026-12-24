// POS-008: suspender e recuperar venda no caixa, sem suspender pagamento incerto.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
type Pos = { token: string; operator: string };
const call = (method: string, path: string, d: Pos, body?: unknown, k = key()) =>
  a.http(method, path, { token: d.token, body, headers: { 'x-operator-token': d.operator, 'idempotency-key': k } });
const S = '/v1/device/suspended-sales';
const cart = (T = A, quantity = 2) => ({ items: [{ variantId: T.variant, quantity, note: 'sem cebola' }, { variantId: T.variant2, quantity: 1 }], fulfillment: 'TAKEAWAY' });
const suspend = (d: Pos, label?: string, k?: string, sale: unknown = cart()) => call('POST', S, d, { ...(label ? { label } : {}), sale }, k);
const list = async (d: Pos) => (await call('GET', S, d)).body as any[];
let pos2: Pos;

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'SA');
  B = await buildTenant(a, 'SB');
  const d = await A.enroll('PDV', 'Caixa 2');
  const accessCode = '735519';
  await a.http('POST', '/v1/admin/operators', { token: A.admin, body: { name: 'Segundo', branchId: A.branchId, accessCode } });
  const op = await a.http('POST', '/v1/device/operator-sessions', { token: d.token.accessToken, body: { accessCode } });
  pos2 = { token: d.token.accessToken, operator: op.body.operatorToken };
});
after(async () => { await a.close(); });

test('suspend needs a POS, an operator and an open shift; a repeated request creates one sale', async () => {
  assert.equal((await suspend(A.pdv)).body.error, 'SHIFT_REQUIRED');
  for (const d of [A.pdv, pos2, B.pdv]) assert.equal((await call('POST', '/v1/device/shift/open', d)).status, 201);
  assert.equal((await a.http('POST', S, { token: A.kiosk.token, body: { sale: cart() }, headers: { 'idempotency-key': key() } })).status, 403);
  assert.equal((await a.http('GET', S, { token: A.pdv.token })).body.error, 'OPERATOR_REQUIRED');

  const k = key();
  const [x, y] = await Promise.all([suspend(A.pdv, ' Mesa 4 ', k), suspend(A.pdv, ' Mesa 4 ', k)]);
  assert.deepEqual([x!.status, y!.status], [201, 201], JSON.stringify([x!.body, y!.body]));
  assert.equal(x!.body.id, y!.body.id);
  assert.equal((await suspend(A.pdv, 'Outra', k)).body.error, 'IDEMPOTENCY_CONFLICT');
  const l = await list(A.pdv);
  assert.equal(l.length, 1);
  assert.deepEqual([l[0].label, l[0].units, l[0].operatorName, l[0].summary], ['Mesa 4', 3, 'Operador', '2× Burger, 1× Burger (Duplo)']);

  assert.equal((await suspend(A.pdv, 'x'.repeat(41))).status, 400);
  assert.equal((await suspend(A.pdv, undefined, undefined, { items: [] })).status, 400);
  assert.equal((await suspend(A.pdv, undefined, undefined, { ...cart(), totalMinor: 1 })).status, 400, 'no price from the client');
  assert.equal((await suspend(A.pdv, undefined, undefined, cart(B))).body.error, 'PRODUCT_UNAVAILABLE', "another tenant's item");
});

test('no stock is held; only one POS resumes it; the winner can repeat; prices are computed again', async () => {
  const stock = async () => (await a.http('GET', '/v1/admin/products', { token: A.admin })).body[0].variants.map((v: any) => v.stock[0].reserved);
  assert.deepEqual(await stock(), [0, 0]);
  const [s] = await list(pos2);
  const ks = [key(), key()];
  const r = await Promise.all([call('POST', `${S}/${s.id}/resume`, A.pdv, undefined, ks[0]), call('POST', `${S}/${s.id}/resume`, pos2, undefined, ks[1])]);
  assert.deepEqual(r.map(x => x.status).sort(), [200, 409]);
  const w = r[0]!.status === 200 ? 0 : 1;
  const winner = [A.pdv, pos2][w]!;
  assert.deepEqual(r[w]!.body.sale, cart());
  assert.deepEqual((await call('POST', `${S}/${s.id}/resume`, winner, undefined, ks[w])).body, r[w]!.body, 'lost response');
  assert.equal((await call('POST', `${S}/${s.id}/resume`, winner)).status, 409, 'new attempt');
  assert.equal((await call('POST', `${S}/${s.id}/discard`, winner, undefined, ks[w])).status, 409);
  assert.deepEqual(await list(A.pdv), []);

  await a.http('PUT', '/v1/admin/prices', { token: A.admin, body: { branchId: A.branchId, variantId: A.variant, amountMinor: 1000 } });
  const o = await call('POST', '/v1/orders', winner, r[w]!.body.sale);
  assert.equal(o.status, 201, JSON.stringify(o.body));
  assert.equal(o.body.totalMinor, 2 * 1000 + 3290);

  // With an order open on this device nothing can be suspended or resumed on it.
  assert.equal((await suspend(winner)).body.error, 'ACTIVE_ORDER_EXISTS');
  const other = [pos2, A.pdv][w]!;
  const s2 = (await suspend(other)).body;
  assert.equal((await call('POST', `${S}/${s2.id}/resume`, winner)).body.error, 'ACTIVE_ORDER_EXISTS');
  const pay = await call('POST', `/v1/orders/${o.body.id}/payment-intents`, winner, { method: 'PIX', simulation: { scenario: 'timeout' } });
  assert.equal(pay.status, 201, JSON.stringify(pay.body));
  assert.equal((await suspend(winner)).body.error, 'ACTIVE_ORDER_EXISTS', 'uncertain payment');
  assert.equal((await call('POST', `${S}/${s2.id}/discard`, other)).status, 200);
  const actions = (await a.http('GET', '/v1/admin/audit', { token: A.admin })).body.map((e: any) => e.action).filter((x: string) => x.startsWith('SALE_'));
  assert.deepEqual(actions.sort(), ['SALE_DISCARDED', 'SALE_RESUMED', 'SALE_SUSPENDED', 'SALE_SUSPENDED']);
});

test('isolation between tenants and branches; expires after 24 hours', async () => {
  const s = (await suspend(B.pdv, 'B', undefined, cart(B))).body;
  assert.equal((await call('POST', `${S}/${s.id}/resume`, pos2)).status, 404);
  assert.equal((await call('POST', `${S}/${s.id}/discard`, pos2)).status, 404);
  assert.deepEqual(await list(pos2), []);

  const branch = (await a.http('POST', '/v1/admin/branches', { token: B.admin, body: { name: 'Loja 2', code: 'L-B2' } })).body;
  const su = new pg.Client({ connectionString: a.db.superuserUrl });
  await su.connect();
  try {
    await su.query('UPDATE suspended_sales SET branch_id = $1 WHERE id = $2', [branch.id, s.id]);
    assert.deepEqual(await list(B.pdv), []);
    assert.equal((await call('POST', `${S}/${s.id}/resume`, B.pdv)).status, 404, 'other branch');
    await su.query(`UPDATE suspended_sales SET branch_id = $1, created_at = now() - interval '25 hours' WHERE id = $2`, [B.branchId, s.id]);
    assert.deepEqual(await list(B.pdv), []);
    assert.equal((await call('POST', `${S}/${s.id}/resume`, B.pdv)).status, 409, 'expired');
  } finally { await su.end(); }
});
