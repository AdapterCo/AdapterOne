// MORG-001/003: dados cadastrais da empresa e das lojas.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { adminSession, buildTenant, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
const EMPTY = { legalName: null, taxId: null, phone: null, email: null, postalCode: null, street: null, number: null, complement: null, district: null, city: null, state: null };
const FULL = { legalName: 'Empresa Teste Ltda', taxId: '12.ABC.345/01DE-35', phone: '(11) 98765-4321', email: 'Contato@Example.test', postalCode: '01310-100', street: 'Avenida Teste', number: '100', complement: null, district: 'Centro', city: 'São Paulo', state: 'SP' };
const SAVED = { ...FULL, taxId: '12ABC34501DE35', phone: '11987654321', email: 'contato@example.test', postalCode: '01310100' };
const get = async (token = A.admin) => (await a.http('GET', '/v1/admin/company', { token })).body;
const put = (body: unknown, token = A.admin) => a.http('PATCH', '/v1/admin/company', { token, body });
const branch = (body: unknown, token = A.admin, id = A.branchId) => a.http('PATCH', `/v1/admin/branches/${id}`, { token, body });
const su = async (sql: string, args: unknown[]) => {
  const c = new pg.Client({ connectionString: a.db.superuserUrl });
  await c.connect();
  try { return (await c.query(sql, args)).rows; } finally { await c.end(); }
};

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'CA');
  B = await buildTenant(a, 'CB');
});
after(async () => { await a.close(); });

test('only the owner of the company changes it; the others read', async () => {
  const user = await a.prov.createUser('ger.ca@example.test', 'Ger', 'Senha-de-teste-gerente1');
  await a.prov.addMembership(A.tenantId, user.id, 'MANAGER');
  const mgr = (await adminSession(a.http, 'ger.ca@example.test', 'Senha-de-teste-gerente1', user.totpSecret)).accessToken;
  assert.equal((await get(mgr)).name, 'Empresa CA');
  assert.equal((await put({ name: 'Outra' }, mgr)).status, 403);
  assert.equal((await branch({ name: 'Outra' }, mgr)).status, 403);
  assert.equal((await put({ name: 'Outra' }, A.kiosk.token)).status, 401);
  assert.equal((await branch({ name: 'Outra' }, B.admin)).status, 404);
  assert.deepEqual((await get()).details, EMPTY);
});

test('details are cleaned, replaced as a whole, separate per store and isolated between companies', async () => {
  const r = await put({ name: 'Empresa Nova', details: FULL });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.name, 'Empresa Nova');
  assert.deepEqual(r.body.details, SAVED);
  assert.deepEqual(r.body.branches[0].details, EMPTY, 'the store does not inherit silently');
  assert.deepEqual((await branch({ name: 'Loja Nova', details: { ...EMPTY, city: 'Santos' } })).body, { id: A.branchId, name: 'Loja Nova', code: 'L-CA', details: { ...EMPTY, city: 'Santos' } });
  assert.deepEqual((await put({ details: { ...FULL, phone: null } })).body.details, { ...SAVED, phone: null });
  const b = await get(B.admin);
  assert.equal(b.name, 'Empresa CB');
  assert.deepEqual([b.details, b.branches[0].details], [EMPTY, EMPTY]);
  // The terminal shows the new names.
  const cfg = (await a.http('GET', '/v1/device/config', { token: A.kiosk.token })).body;
  assert.deepEqual([cfg.tenantName, cfg.branchName], ['Empresa Nova', 'Loja Nova']);
});

test('invalid data is refused naming the field, and nothing is saved', async () => {
  const before = await get();
  for (const [k, v] of [['taxId', '12ABC34501DE36'], ['taxId', '11111111111111'], ['phone', '123'], ['postalCode', '123'], ['state', 'XX'], ['email', 'x'], ['legalName', '']] as const) {
    const r = await put({ name: 'Não salvar', details: { ...FULL, [k]: v } });
    assert.equal(r.status, 400, `${k} ${v}`);
    assert.equal(r.body.issues[0].path, `details.${k}`);
  }
  assert.equal((await put({ status: 'SUSPENDED' })).status, 400);
  assert.equal((await put({})).status, 400);
  assert.equal((await branch({ code: 'OUTRO' })).status, 400, 'the code is fixed');
  assert.deepEqual(await get(), before);
});

test('audit records the changed fields without the values; saving the same thing records nothing', async () => {
  const rows = () => su(`SELECT action, detail FROM audit_events WHERE tenant_id = $1 AND action IN ('COMPANY_UPDATED','BRANCH_UPDATED') ORDER BY created_at`, [A.tenantId]);
  const first = await rows();
  assert.deepEqual(first.map(r => [r.action, r.detail.fields]), [
    ['COMPANY_UPDATED', 'name,legalName,taxId,phone,email,postalCode,street,number,district,city,state'], ['BRANCH_UPDATED', 'name,city'], ['COMPANY_UPDATED', 'phone']]);
  assert.ok(!JSON.stringify(first).includes('Avenida'));
  await put({ name: 'Empresa Nova', details: { ...FULL, phone: null } });
  assert.equal((await rows()).length, first.length);
});

test('the database lets the API change only the name of the company in context', async () => {
  const c = new pg.Client({ connectionString: a.db.superuserUrl });
  await c.connect();
  try {
    await c.query('SET ROLE adapter_app');
    await c.query(`SELECT set_config('app.tenant_id', $1, false)`, [A.tenantId]);
    assert.equal((await c.query(`UPDATE tenants SET name = 'Invadida' WHERE id = $1`, [B.tenantId])).rowCount, 0);
    await assert.rejects(c.query(`UPDATE tenants SET status = 'SUSPENDED' WHERE id = $1`, [A.tenantId]), /permission denied/);
    await assert.rejects(c.query('INSERT INTO business_details(tenant_id) VALUES ($1)', [B.tenantId]), /row-level security/);
  } finally { await c.end(); }
});
