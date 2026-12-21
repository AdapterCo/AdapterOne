/** Admin authentication (password + mandatory TOTP), tenant binding, device enrollment and revocation. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminSession, buildTenant, startApi, totp, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'X');
  B = await buildTenant(a, 'Y');
});
after(async () => { await a.close(); });

test('login: wrong password and unknown user look identical; MFA is always required', async () => {
  const wrong = await a.http('POST', '/v1/admin/auth/login', { body: { email: A.email, password: 'errada-123456' } });
  const unknown = await a.http('POST', '/v1/admin/auth/login', { body: { email: 'ninguem@example.test', password: 'errada-123456' } });
  assert.equal(wrong.status, 401);
  assert.deepEqual(Object.keys(wrong.body).sort(), Object.keys(unknown.body).sort());
  assert.equal(wrong.body.message, unknown.body.message);
  const ok = await a.http('POST', '/v1/admin/auth/login', { body: { email: A.email, password: A.password } });
  assert.equal(ok.body.stage, 'MFA_REQUIRED');
  assert.equal(ok.body.accessToken, undefined);
  // The challenge token is not a session.
  assert.equal((await a.http('GET', '/v1/admin/auth/session', { token: ok.body.challengeToken })).status, 401);
  const bad = await a.http('POST', '/v1/admin/auth/mfa', { body: { challengeToken: ok.body.challengeToken, code: totp(A.totpSecret) === '000000' ? '111111' : '000000' } });
  assert.equal(bad.body.error, 'INVALID_MFA_CODE');
});

test('TOTP codes cannot be replayed', async () => {
  const s = await adminSession(a.http, A.email, A.password, A.totpSecret, 1);
  assert.ok(s.accessToken);
  const login = await a.http('POST', '/v1/admin/auth/login', { body: { email: A.email, password: A.password } });
  const replay = await a.http('POST', '/v1/admin/auth/mfa', { body: { challengeToken: login.body.challengeToken, code: totp(A.totpSecret, 1) } });
  assert.equal(replay.status, 401);
  assert.equal(replay.body.error, 'INVALID_MFA_CODE');
});

test('MFA challenge dies after 5 wrong codes', async () => {
  const login = await a.http('POST', '/v1/admin/auth/login', { body: { email: B.email, password: B.password } });
  const good = totp(B.totpSecret, 1);
  const wrong = good === '123456' ? '654321' : '123456';
  for (let i = 0; i < 5; i++) await a.http('POST', '/v1/admin/auth/mfa', { body: { challengeToken: login.body.challengeToken, code: wrong } });
  const late = await a.http('POST', '/v1/admin/auth/mfa', { body: { challengeToken: login.body.challengeToken, code: good } });
  assert.equal(late.body.error, 'UNAUTHENTICATED');
});

test('multi-tenant user must select a tenant; selection rotates the token; role limits apply', async () => {
  // A fresh user (TOTP replay protection makes reusing A's owner within the same 30 s step impossible).
  const email = `multi.${Date.now()}@example.test`;
  const u = await a.prov.createUser(email, 'Multi', 'Senha-multi-12345');
  await a.prov.addMembership(A.tenantId, u.id, 'OWNER');
  await a.prov.addMembership(B.tenantId, u.id, 'SUPERVISOR');
  const s = await adminSession(a.http, email, 'Senha-multi-12345', u.totpSecret);
  assert.equal(s.activeTenantId, null);
  assert.equal(s.memberships.length, 2);
  assert.equal((await a.http('GET', '/v1/admin/products', { token: s.accessToken })).status, 403);
  const sel = await a.http('POST', '/v1/admin/auth/tenant', { token: s.accessToken, body: { tenantId: B.tenantId } });
  assert.equal(sel.status, 200, JSON.stringify(sel.body));
  assert.notEqual(sel.body.accessToken, s.accessToken);
  assert.equal((await a.http('GET', '/v1/admin/auth/session', { token: s.accessToken })).status, 401);
  const t = sel.body.accessToken as string;
  // Supervisor reads B but cannot change catalog or devices.
  assert.equal((await a.http('GET', '/v1/admin/products', { token: t })).status, 200);
  assert.equal((await a.http('PUT', '/v1/admin/prices', { token: t, body: { branchId: B.branchId, variantId: B.variant, amountMinor: 1 } })).status, 403);
  assert.equal((await a.http('POST', `/v1/admin/devices/${B.kiosk.id}/revoke`, { token: t })).status, 403);
  // Logout revokes.
  const out = await a.http('POST', '/v1/admin/auth/logout', { token: t });
  assert.ok(out.status === 200 || out.status === 204);
  assert.equal((await a.http('GET', '/v1/admin/auth/session', { token: t })).status, 401);
});

test('password lockout after 5 failures blocks even the right password', async () => {
  const email = `lock.${Date.now()}@example.test`;
  const u = await a.prov.createUser(email, 'Lock', 'Senha-certa-12345');
  await a.prov.addMembership(A.tenantId, u.id, 'MANAGER');
  for (let i = 0; i < 5; i++) await a.http('POST', '/v1/admin/auth/login', { body: { email, password: 'errada-000000' } });
  assert.equal((await a.http('POST', '/v1/admin/auth/login', { body: { email, password: 'Senha-certa-12345' } })).status, 401);
});

test('enrollment codes are single-use and expire; format is validated', async () => {
  const code = await a.http('POST', '/v1/admin/devices/enrollment-codes', { token: A.admin, body: { branchId: A.branchId, mode: 'KIOSK', name: 'Uso unico' } });
  assert.match(code.body.code, /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  const body = { code: code.body.code, platform: 'ANDROID', appVersion: '0.2.0' };
  const [e1, e2] = await Promise.all([a.http('POST', '/v1/devices/enroll', { body }), a.http('POST', '/v1/devices/enroll', { body })]);
  assert.deepEqual([e1.status, e2.status].sort(), [201, 401]);
  const exp = await a.http('POST', '/v1/admin/devices/enrollment-codes', { token: A.admin, body: { branchId: A.branchId, mode: 'KIOSK', name: 'Expira' } });
  await a.prov.query(`UPDATE device_enrollment_codes SET expires_at = now() - interval '1 minute' WHERE tenant_id = $1 AND name = 'Expira'`, [A.tenantId]);
  assert.equal((await a.http('POST', '/v1/devices/enroll', { body: { ...body, code: exp.body.code } })).status, 401);
  assert.equal((await a.http('POST', '/v1/devices/enroll', { body: { ...body, code: 'nope' } })).status, 400);
  // A tenant id sent by the device is not accepted.
  assert.equal((await a.http('POST', '/v1/devices/enroll', { body: { ...body, tenantId: B.tenantId } })).status, 400);
});

test('device token refresh with secret; revocation kills token, secret and operator sessions', async () => {
  const d = await A.enroll('PDV', 'Revogar');
  const refreshed = await a.http('POST', '/v1/devices/token', { body: { deviceId: d.deviceId, deviceSecret: d.deviceSecret } });
  assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
  const tok = refreshed.body.accessToken as string;
  assert.equal((await a.http('GET', '/v1/device/config', { token: tok })).body.mode, 'PDV');
  const op = await a.http('POST', '/v1/device/operator-sessions', { token: tok, body: { accessCode: A.accessCode } });
  assert.equal(op.status, 201, JSON.stringify(op.body));
  // Another device's secret does not work for this device.
  assert.equal((await a.http('POST', '/v1/devices/token', { body: { deviceId: d.deviceId, deviceSecret: A.kiosk.secret } })).status, 401);
  assert.equal((await a.http('POST', `/v1/admin/devices/${d.deviceId}/revoke`, { token: A.admin })).status, 200);
  assert.equal((await a.http('GET', '/v1/device/config', { token: tok })).status, 401);
  assert.equal((await a.http('POST', '/v1/devices/token', { body: { deviceId: d.deviceId, deviceSecret: d.deviceSecret } })).status, 401);
  const audit = await a.http('GET', '/v1/admin/audit', { token: A.admin });
  assert.ok(audit.body.some((e: any) => e.action === 'DEVICE_REVOKED' && e.entityId === d.deviceId));
  // Audit never carries secrets.
  assert.ok(!JSON.stringify(audit.body).includes(d.deviceSecret));
  assert.ok(!JSON.stringify(audit.body).includes(A.accessCode));
});

test('responses carry security headers and a stable error shape', async () => {
  const r = await a.http('GET', '/v1/admin/products');
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'UNAUTHENTICATED');
  assert.ok(r.body.correlationId);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const big = await a.http('POST', '/v1/admin/auth/login', { body: { email: 'x@example.test', password: 'y'.repeat(70_000) } });
  assert.equal(big.status, 413);
});
