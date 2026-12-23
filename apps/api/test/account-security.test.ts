// GUAUTH-007: own password change (mandatory after an operator-issued password), MFA rotation and the emergency
// recovery CLI. Each change revokes the user's other sessions and is written to security_events.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { sha256 } from '../src/common/crypto.js';
import { adminSession, startApi, totp, type Api } from './helpers.js';

const run = promisify(execFile);
const accountCli = fileURLToPath(new URL('../src/platform/account-cli.js', import.meta.url));

async function owner(a: Api, label: string) {
  const tenantId = await a.prov.createTenant(`Empresa ${label}`);
  const email = `ana.${label}.${randomBytes(3).toString('hex')}@example.test`;
  const password = 'Senha-de-teste-' + randomBytes(6).toString('hex');
  const user = await a.prov.createUser(email, `Ana ${label}`, password);
  await a.prov.addMembership(tenantId, user.id, 'OWNER');
  return { tenantId, email, password, secret: user.totpSecret, userId: user.id };
}

const events = async (a: Api, userId: string) =>
  (await a.prov.query('SELECT event FROM security_events WHERE user_id = $1 ORDER BY created_at, event', [userId])).rows.map(r => r.event as string);

test('password change: current password required, policy, other sessions revoked, old password refused', async () => {
  const a = await startApi();
  try {
    const u = await owner(a, 'pw');
    const s1 = (await adminSession(a.http, u.email, u.password, u.secret)).accessToken;
    const s2 = (await adminSession(a.http, u.email, u.password, u.secret, 1)).accessToken;
    const info = await a.http('GET', '/v1/admin/auth/session', { token: s1 });
    assert.deepEqual([info.body.mustChangePassword, info.body.passwordChangedAt], [false, null]);

    const change = (body: unknown) => a.http('POST', '/v1/admin/auth/password', { token: s1, body });
    const next = 'Outra-senha-forte-' + randomBytes(4).toString('hex');
    assert.equal((await change({ currentPassword: u.password, newPassword: 'curta' })).status, 400, 'contract: at least 12');
    const wrong = await change({ currentPassword: 'nao-e-a-senha', newPassword: next });
    assert.deepEqual([wrong.status, wrong.body.error], [403, 'FORBIDDEN'], 'a wrong current password is not a logout (403, not 401)');
    assert.equal((await change({ currentPassword: u.password, newPassword: u.password })).status, 400, 'same password');
    const local = u.email.split('@')[0]!;
    assert.equal((await change({ currentPassword: u.password, newPassword: `X-${local}-2026` })).status, 400, 'contains the e-mail');
    assert.equal((await a.http('POST', '/v1/admin/auth/password', { body: { currentPassword: u.password, newPassword: next } })).status, 401);

    assert.equal((await change({ currentPassword: u.password, newPassword: next })).status, 200);
    assert.equal((await a.http('GET', '/v1/admin/auth/session', { token: s2 })).status, 401, 'other session revoked');
    const after = await a.http('GET', '/v1/admin/auth/session', { token: s1 });
    assert.equal(after.status, 200, 'the session that changed it stays');
    assert.ok(after.body.passwordChangedAt);
    assert.equal((await a.http('POST', '/v1/admin/auth/login', { body: { email: u.email, password: u.password } })).status, 401);
    assert.equal((await a.http('POST', '/v1/admin/auth/login', { body: { email: u.email, password: next } })).status, 200);
    const ev = await events(a, u.userId);
    assert.ok(ev.includes('PASSWORD_CHANGE_FAILED') && ev.includes('PASSWORD_CHANGED'), ev.join());
  } finally { await a.close(); }
});

test('operator-issued password: only session, tenant, logout and the password change until it is replaced', async () => {
  const a = await startApi();
  try {
    const u = await owner(a, 'must');
    await a.prov.query('UPDATE users SET password_must_change = true WHERE id = $1', [u.userId]);
    const s = await adminSession(a.http, u.email, u.password, u.secret);
    assert.equal((s as unknown as { mustChangePassword: boolean }).mustChangePassword, true);
    const blocked = await a.http('GET', '/v1/admin/branches', { token: s.accessToken });
    assert.deepEqual([blocked.status, blocked.body.error], [403, 'PASSWORD_CHANGE_REQUIRED']);
    const rotation = await a.http('POST', '/v1/admin/auth/mfa/rotation', { token: s.accessToken, body: { currentPassword: u.password, code: totp(u.secret, 1) } });
    assert.equal(rotation.body.error, 'PASSWORD_CHANGE_REQUIRED');
    assert.equal((await a.http('GET', '/v1/admin/auth/session', { token: s.accessToken })).body.mustChangePassword, true);
    // Binding a tenant is allowed (it rotates the token).
    const bound = await a.http('POST', '/v1/admin/auth/tenant', { token: s.accessToken, body: { tenantId: u.tenantId } });
    assert.deepEqual([bound.status, bound.body.mustChangePassword], [200, true]);
    const t = bound.body.accessToken as string;
    const next = 'Senha-definitiva-' + randomBytes(4).toString('hex');
    assert.equal((await a.http('POST', '/v1/admin/auth/password', { token: t, body: { currentPassword: u.password, newPassword: next } })).status, 200);
    assert.equal((await a.http('GET', '/v1/admin/branches', { token: t })).status, 200, 'the panel opens after the change');
    assert.equal((await a.http('GET', '/v1/admin/auth/session', { token: t })).body.mustChangePassword, false);
  } finally { await a.close(); }
});

test('MFA rotation: proves the current factor, stays pending until confirmed, then replaces it', async () => {
  const a = await startApi();
  try {
    const u = await owner(a, 'mfa');
    const s1 = (await adminSession(a.http, u.email, u.password, u.secret)).accessToken;
    const start = (body: unknown) => a.http('POST', '/v1/admin/auth/mfa/rotation', { token: s1, body });
    const confirm = (code: string) => a.http('POST', '/v1/admin/auth/mfa/rotation/confirm', { token: s1, body: { code } });

    const badCode = await start({ currentPassword: u.password, code: totp(u.secret, 1) === '000000' ? '111111' : '000000' });
    assert.deepEqual([badCode.status, badCode.body.error], [400, 'INVALID_MFA_CODE']);
    const ok = await start({ currentPassword: u.password, code: totp(u.secret, 1) });
    assert.equal(ok.status, 200);
    const fresh = ok.body.secret as string;
    assert.match(ok.body.otpauthUri, new RegExp(`secret=${fresh}&`));
    assert.notEqual(fresh, u.secret);
    // Another active session of the same user (e.g. another browser), created directly: TOTP steps are single-use.
    const s2token = randomBytes(32).toString('base64url');
    await a.prov.query(
      `INSERT INTO admin_sessions(token_hash, user_id, stage, tenant_id, expires_at, idle_expires_at)
       VALUES ($1, $2, 'ACTIVE', $3, now() + interval '1 hour', now() + interval '30 minutes')`, [sha256(s2token), u.userId, u.tenantId]);
    assert.equal((await a.http('GET', '/v1/admin/auth/session', { token: s2token })).status, 200);

    const wrong = await confirm(totp(u.secret, 0));
    assert.deepEqual([wrong.status, wrong.body.error], [400, 'INVALID_MFA_CODE'], 'a code from the old factor does not confirm');
    assert.equal((await confirm(totp(fresh))).status, 200);
    assert.equal((await confirm(totp(fresh, 1))).status, 409, 'nothing pending any more');
    assert.equal((await a.http('GET', '/v1/admin/auth/session', { token: s2token })).status, 401, 'other session revoked');

    const login2 = (await a.http('POST', '/v1/admin/auth/login', { body: { email: u.email, password: u.password } })).body.challengeToken;
    assert.equal((await a.http('POST', '/v1/admin/auth/mfa', { body: { challengeToken: login2, code: totp(u.secret, 1) } })).status, 401, 'old factor refused');
    await adminSession(a.http, u.email, u.password, fresh, 1);
    const ev = await events(a, u.userId);
    assert.ok(['MFA_ROTATION_FAILED', 'MFA_ROTATION_STARTED', 'MFA_ROTATED'].every(e => ev.includes(e)), ev.join());
  } finally { await a.close(); }
});

test('emergency CLI: resets password and/or MFA, ends sessions, forces the password change', async () => {
  const a = await startApi();
  try {
    const u = await owner(a, 'cli');
    const s = (await adminSession(a.http, u.email, u.password, u.secret)).accessToken;
    const env = { ...process.env, DATABASE_MIGRATION_URL: a.db.ownerUrl };
    const { stdout } = await run(process.execPath, [accountCli, '--email', u.email.toUpperCase(), '--reset-password', '--reset-mfa'], { env });
    const password = /Nova senha temporária[^:]*: (\S+)/.exec(stdout)?.[1];
    const secret = /chave para digitar no app[^:]*: ([A-Z2-7]+)/.exec(stdout)?.[1];
    assert.ok(password && secret && secret !== u.secret, 'new password and key printed once');
    assert.match(stdout, /1 sessão\(ões\) encerrada/);
    assert.equal((await a.http('GET', '/v1/admin/auth/session', { token: s })).status, 401);
    const again = await adminSession(a.http, u.email, password, secret);
    assert.equal((again as unknown as { mustChangePassword: boolean }).mustChangePassword, true);
    const ev = await events(a, u.userId);
    assert.ok(ev.includes('PASSWORD_RESET_BY_OPERATOR') && ev.includes('MFA_RESET_BY_OPERATOR'), ev.join());

    await assert.rejects(run(process.execPath, [accountCli, '--email', 'ninguem@example.test', '--reset-mfa'], { env }), /Usuário não encontrado/);
    await assert.rejects(run(process.execPath, [accountCli, '--email', u.email], { env }), /Uso:/);
  } finally { await a.close(); }
});
