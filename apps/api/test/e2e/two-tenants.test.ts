/**
 * Phase 2 acceptance: two companies end to end through the public HTTP API.
 * No cross-tenant read/write, no client-controlled price, tenant, device or status.
 */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import pg from 'pg';
import { buildTenant, key, startApi, type Api } from '../helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'A');
  B = await buildTenant(a, 'B');
});
after(async () => { await a.close(); });

test('full kiosk sale in A with authoritative price and signed catalog', async () => {
  const cfg = await a.http('GET', '/v1/device/config', { token: A.kiosk.token });
  assert.equal(cfg.status, 200);
  assert.equal(cfg.body.mode, 'KIOSK');
  assert.equal(cfg.body.simulation, true);
  const cat = await a.http('GET', '/v1/catalog', { token: A.kiosk.token });
  assert.equal(cat.status, 200);
  // Verify the Ed25519 signature with the public key from config (what the terminal does offline).
  const raw = Buffer.from(cfg.body.catalogPublicKey, 'base64');
  const pub = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), raw]), format: 'der', type: 'spki' });
  const sig = Buffer.from(cat.body.signature, 'base64');
  assert.equal(verify(null, Buffer.from(cat.body.payload), pub, sig), true);
  assert.equal(verify(null, Buffer.from(cat.body.payload.replace('2290', '1')), pub, sig), false);
  const payload = JSON.parse(cat.body.payload);
  assert.equal(payload.tenantId, A.tenantId);
  assert.ok(payload.products.every((p: { variants: { id: string }[] }) => p.variants.every(v => v.id !== B.variant)));

  const order = await a.http('POST', '/v1/orders', { token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: { items: [{ variantId: A.variant, quantity: 2 }] } });
  assert.equal(order.status, 201, JSON.stringify(order.body));
  assert.equal(order.body.totalMinor, 4580);
  assert.equal(order.body.serviceNumber, 1);
  const pay = await a.http('POST', `/v1/orders/${order.body.id}/payment-intents`, { token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: { method: 'PIX', simulation: { scenario: 'approved' } } });
  assert.equal(pay.status, 201);
  assert.equal(pay.body.status, 'CONFIRMED');
  assert.equal(pay.body.simulated, true);
  const done = await a.http('POST', `/v1/orders/${order.body.id}/acknowledge`, { token: A.kiosk.token });
  assert.equal(done.body.status, 'PAID');
  assert.equal(done.body.acknowledged, true);
});

test('price, tenant, total and status cannot be injected by the client', async () => {
  for (const body of [
    { items: [{ variantId: A.variant, quantity: 1, unitPriceMinor: 1 }] },
    { items: [{ variantId: A.variant, quantity: 1 }], totalMinor: 1 },
    { items: [{ variantId: A.variant, quantity: 1 }], tenantId: B.tenantId },
    { items: [{ variantId: A.variant, quantity: 1 }], status: 'PAID' },
  ]) {
    const r = await a.http('POST', '/v1/orders', { token: A.kiosk.token, headers: { 'idempotency-key': key() }, body });
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  // Another tenant's product is simply not sellable here.
  const foreign = await a.http('POST', '/v1/orders', { token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: { items: [{ variantId: B.variant, quantity: 1 }] } });
  assert.equal(foreign.status, 409);
  assert.equal(foreign.body.error, 'PRODUCT_UNAVAILABLE');
});

test('devices of B cannot read or act on orders of A', async () => {
  const shift = await a.http('POST', '/v1/device/shift/open', { token: A.pdv.token, headers: { 'x-operator-token': A.pdv.operator } });
  assert.equal(shift.status, 201, JSON.stringify(shift.body));
  const o = await a.http('POST', '/v1/orders', { token: A.pdv.token, headers: { 'idempotency-key': key(), 'x-operator-token': A.pdv.operator }, body: { items: [{ variantId: A.variant2, quantity: 1 }] } });
  assert.equal(o.status, 201, JSON.stringify(o.body));
  for (const [m, path, body] of [
    ['GET', `/v1/orders/${o.body.id}`, undefined],
    ['POST', `/v1/orders/${o.body.id}/cancel`, undefined],
    ['POST', `/v1/orders/${o.body.id}/payment-intents`, { method: 'PIX' }],
  ] as const) {
    const r = await a.http(m, path, { token: B.kiosk.token, headers: { 'idempotency-key': key() }, body });
    assert.equal(r.status, 404, `${m} ${path}`);
  }
  // Same tenant, different device: also not visible (device-scoped sales).
  assert.equal((await a.http('GET', `/v1/orders/${o.body.id}`, { token: A.kiosk.token })).status, 404);
  // A's PDV operator token is useless on B's PDV.
  const r = await a.http('GET', '/v1/orders', { token: B.pdv.token, headers: { 'x-operator-token': A.pdv.operator } });
  assert.equal(r.status, 401);
  assert.equal((await a.http('POST', `/v1/orders/${o.body.id}/cancel`, { token: A.pdv.token, headers: { 'x-operator-token': A.pdv.operator } })).body.status, 'CANCELLED');
});

test('admins of B cannot see or change A objects', async () => {
  const products = await a.http('GET', '/v1/admin/products', { token: B.admin });
  assert.ok(products.body.every((p: { id: string }) => p.id !== A.productId));
  const devices = await a.http('GET', '/v1/admin/devices', { token: B.admin });
  assert.ok(devices.body.every((d: { id: string }) => d.id !== A.kiosk.id && d.id !== A.pdv.id));
  const orders = await a.http('GET', '/v1/admin/orders', { token: B.admin });
  assert.ok(orders.body.orders.every((o: { deviceId: string }) => o.deviceId !== A.kiosk.id));
  const audit = await a.http('GET', '/v1/admin/audit', { token: B.admin });
  assert.ok(audit.body.length > 0);
  assert.ok(audit.body.every((e: { entityId: string | null }) => e.entityId !== A.kiosk.id));

  const writes: [string, string, unknown][] = [
    ['POST', `/v1/admin/devices/${A.kiosk.id}/revoke`, undefined],
    ['PATCH', `/v1/admin/products/${A.productId}`, { expectedVersion: 1, name: 'Hacked' }],
    ['PUT', '/v1/admin/prices', { branchId: A.branchId, variantId: A.variant, amountMinor: 1 }],
    ['PUT', '/v1/admin/prices', { branchId: B.branchId, variantId: A.variant, amountMinor: 1 }],
    ['POST', '/v1/admin/stock/adjustments', { branchId: A.branchId, variantId: A.variant, delta: -5, reason: 'ataque' }],
    ['POST', '/v1/admin/devices/enrollment-codes', { branchId: A.branchId, mode: 'KIOSK', name: 'intruso' }],
  ];
  for (const [m, path, body] of writes) {
    const r = await a.http(m, path, { token: B.admin, body });
    assert.equal(r.status, 404, `${m} ${path} -> ${r.status}`);
  }
  // A's device still active and price unchanged.
  assert.equal((await a.http('GET', '/v1/device/config', { token: A.kiosk.token })).status, 200);
  const q = await a.http('POST', '/v1/orders/quote', { token: A.kiosk.token, body: { items: [{ variantId: A.variant, quantity: 1 }] } });
  assert.equal(q.body.totalMinor, 2290);
  // Selecting a tenant the user does not belong to is forbidden.
  assert.equal((await a.http('POST', '/v1/admin/auth/tenant', { token: B.admin, body: { tenantId: A.tenantId } })).status, 403);
});

test('row-level security holds even for raw queries by the application role', async () => {
  const c = new pg.Client({ connectionString: a.db.appUrl });
  await c.connect();
  try {
    // No tenant context: nothing is visible.
    for (const t of ['orders', 'products', 'devices', 'payments', 'audit_events', 'branch_prices']) {
      assert.equal((await c.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, 0, t);
    }
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.tenant_id', $1, true)", [B.tenantId]);
    assert.equal((await c.query('SELECT count(*)::int AS n FROM products WHERE tenant_id = $1', [A.tenantId])).rows[0].n, 0);
    assert.ok((await c.query('SELECT count(*)::int AS n FROM products')).rows[0].n > 0);
    // Writing a row for another tenant violates the policy.
    await assert.rejects(c.query(`INSERT INTO categories(tenant_id, name) VALUES ($1, 'x')`, [A.tenantId]), /row-level security/);
    await c.query('ROLLBACK');
    // Ledgers are append-only for the app role.
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.tenant_id', $1, true)", [A.tenantId]);
    await assert.rejects(c.query(`UPDATE audit_events SET action = 'x'`), /permission denied|append-only/);
    await c.query('ROLLBACK');
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.tenant_id', $1, true)", [A.tenantId]);
    await assert.rejects(c.query(`DELETE FROM payments`), /permission denied/);
    await c.query('ROLLBACK');
    // The role cannot create tenants or users either.
    await assert.rejects(c.query(`INSERT INTO tenants(name) VALUES ('rogue')`), /permission denied|row-level security/);
  } finally {
    await c.end();
  }
});
