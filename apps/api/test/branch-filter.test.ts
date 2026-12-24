/** MORG-005/PLAT-001: the store filter of the panel narrows the company's own data and never reaches another company. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
let second: string;
before(async () => {
  a = await startApi(); A = await buildTenant(a, 'FA'); B = await buildTenant(a, 'FB');
  second = (await a.http('POST', '/v1/admin/branches', { token: A.admin, body: { name: 'Loja Dois', code: 'FA-2' } })).body.id;
});
after(async () => { await a.close(); });

const get = async (path: string, branchId?: string, token = A.admin) => {
  const r = await a.http('GET', `/v1/admin/${path}${branchId ? `?branchId=${branchId}` : ''}`, { token });
  assert.equal(r.status, 200, path);
  return path === 'orders' ? r.body.orders : r.body;
};
const post = async (path: string, body: unknown) => {
  const r = await a.http('POST', `/v1/admin/${path}`, { token: A.admin, body });
  assert.ok(r.status < 300, `${path}: ${JSON.stringify(r.body)}`);
  return r.body;
};
async function sale(token: string, scenario: string) {
  const o = await a.http('POST', '/v1/orders', { token, headers: { 'idempotency-key': key() }, body: { items: [{ variantId: A.variant, quantity: 1 }] } });
  assert.ok(o.status < 300, JSON.stringify(o.body));
  await a.http('POST', `/v1/orders/${o.body.id}/payment-intents`, { token, headers: { 'idempotency-key': key() }, body: { method: 'PIX', simulation: { scenario } } });
}

test('each listing and the overview show only the chosen store', async () => {
  await a.http('PUT', '/v1/admin/prices', { token: A.admin, body: { branchId: second, variantId: A.variant, amountMinor: 1500 } });
  await post('stock/adjustments', { branchId: second, variantId: A.variant, delta: 10, reason: 'Carga' });
  const code = await post('devices/enrollment-codes', { branchId: second, mode: 'KIOSK', name: 'Totem Dois' });
  const two = (await a.http('POST', '/v1/devices/enroll', { body: { code: code.code, platform: 'WINDOWS', appVersion: '0.2.0' } })).body.token.accessToken;
  const one = (await A.enroll('KIOSK', 'Totem Um')).token.accessToken as string;
  await sale(one, 'approved');
  await sale(two, 'approved');
  await sale((await A.enroll('KIOSK', 'Totem Incerto')).token.accessToken as string, 'timeout');

  const all = await get('orders');
  assert.equal(all.length, 3);
  assert.equal((await get('orders', A.branchId)).length, 2);
  assert.deepEqual((await get('orders', second)).map((o: any) => o.branchId), [second]);
  assert.equal((await a.http('GET', `/v1/admin/orders?branchId=${second}&status=PAYMENT_UNKNOWN`, { token: A.admin })).body.orders.length, 0);

  const [t, t1, t2] = [await get('overview'), await get('overview', A.branchId), await get('overview', second)];
  assert.equal(t.paidOrders, 2);
  assert.equal(t2.revenueMinor, 1500);
  assert.equal(t1.revenueMinor + t2.revenueMinor, t.revenueMinor);
  assert.deepEqual([t.openIncidents, t1.openIncidents, t2.openIncidents], [1, 1, 0]);
  assert.equal((await get('incidents', A.branchId))[0].branchId, A.branchId);
  assert.equal((await get('incidents', second)).length, 0);
  assert.deepEqual((await get('devices', second)).map((d: any) => d.name), ['Totem Dois']);
});

test('operators and coupons of every store stay visible in each one', async () => {
  await post('operators', { name: 'Volante', branchId: null, accessCode: '734512' });
  await post('operators', { name: 'Fixo Dois', branchId: second, accessCode: '845623' });
  const names = async (b?: string) => (await get('operators', b)).map((o: any) => o.name).sort();
  assert.deepEqual(await names(second), ['Fixo Dois', 'Volante']);
  assert.deepEqual(await names(A.branchId), ['Operador', 'Volante']);
  await post('coupons', { code: 'GERAL10', kind: 'PERCENT', channels: ['KIOSK', 'PDV'], percentBp: 1000 });
  await post('coupons', { code: 'SODOIS', kind: 'PERCENT', channels: ['KIOSK', 'PDV'], percentBp: 1000, branchId: second });
  assert.equal((await get('coupons', second)).length, 2);
  assert.deepEqual((await get('coupons', A.branchId)).map((c: any) => c.code), ['GERAL10']);
});

test('promotions and scheduled prices follow the store', async () => {
  const day = 86_400_000, at = (n: number) => new Date(Date.now() + n * day).toISOString();
  await post('promotions', { branchId: second, variantId: A.variant, amountMinor: 1000, label: 'Oferta', startsAt: at(1), endsAt: at(2) });
  await post('price-changes', { branchId: second, variantId: A.variant, amountMinor: 1700, effectiveAt: at(3) });
  for (const path of ['promotions', 'price-changes']) {
    assert.equal((await get(path, second)).length, 1, path);
    assert.equal((await get(path, A.branchId)).length, 0, path);
  }
});

test("another company's store returns nothing, and a malformed id is refused", async () => {
  for (const path of ['incidents', 'devices', 'shifts', 'promotions', 'price-changes']) {
    assert.equal((await get(path, B.branchId)).length, 0, path);
    assert.equal((await a.http('GET', `/v1/admin/${path}?branchId=x`, { token: A.admin })).status, 404, path);
  }
  assert.equal((await get('orders', B.branchId)).length, 0);
  assert.equal((await get('overview', B.branchId)).paidOrders, 0);
  assert.equal((await get('devices', second, B.admin)).length, 0);
});
