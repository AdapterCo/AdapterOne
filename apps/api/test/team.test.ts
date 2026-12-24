// STAFF-001/004: panel team by invite. The invited person sets the password and MFA; owners are out of reach of the API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { adminSession, buildTenant, startApi, totp, type Api } from './helpers.js';

const mail = (n: string) => `${n}.${randomBytes(3).toString('hex')}@example.test`;
const PASSWORD = 'Frase longa de teste 42';

async function join(a: Api, owner: string, role: 'MANAGER' | 'SUPERVISOR', email = mail(role.toLowerCase())) {
  const inv = await a.http('POST', '/v1/admin/member-invites', { token: owner, body: { email, name: 'Pessoa Teste', role } });
  assert.equal(inv.status, 201, JSON.stringify(inv.body));
  const start = await a.http('POST', '/v1/admin/auth/invite/start', { body: { token: inv.body.token } });
  assert.equal(start.status, 200, JSON.stringify(start.body));
  const done = await a.http('POST', '/v1/admin/auth/invite/accept', { body: { token: inv.body.token, password: PASSWORD, code: totp(start.body.secret) } });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const s = await adminSession(a.http, email, PASSWORD, start.body.secret, 1);
  const me = await a.http('GET', '/v1/admin/auth/session', { token: s.accessToken });
  return { email, secret: start.body.secret as string, token: s.accessToken, userId: me.body.user.id as string, me: me.body, invite: inv.body };
}

test('invite: the person sets password and MFA, gets exactly the invited role, and the link works once', async () => {
  const a = await startApi();
  try {
    const t = await buildTenant(a, 'TM');
    const m = await join(a, t.admin, 'MANAGER');
    assert.deepEqual([m.me.role, m.me.activeTenantId, m.me.mustChangePassword], ['MANAGER', t.tenantId, false]);
    assert.ok(m.me.passwordChangedAt);
    // Positive and negative permissions per role.
    assert.equal((await a.http('POST', '/v1/admin/categories', { token: m.token, body: { name: 'Bebidas' } })).status, 201);
    const s = await join(a, t.admin, 'SUPERVISOR');
    assert.equal((await a.http('GET', '/v1/admin/orders', { token: s.token })).status, 200);
    assert.equal((await a.http('POST', '/v1/admin/categories', { token: s.token, body: { name: 'Outra' } })).status, 403);
    for (const token of [m.token, s.token]) {
      assert.equal((await a.http('GET', '/v1/admin/members', { token })).status, 403);
      assert.equal((await a.http('POST', '/v1/admin/member-invites', { token, body: { email: mail('x'), name: 'Xis', role: 'MANAGER' } })).status, 403);
      assert.equal((await a.http('PATCH', `/v1/admin/members/${s.userId}`, { token, body: { role: 'MANAGER' } })).status, 403);
      assert.equal((await a.http('POST', `/v1/admin/member-invites/${m.invite.id}/revoke`, { token })).status, 403);
    }
    assert.equal((await a.http('POST', '/v1/admin/auth/invite/start', { body: { token: m.invite.token } })).status, 404, 'used');
    const team = (await a.http('GET', '/v1/admin/members', { token: t.admin })).body;
    assert.equal(team.members.length, 3);
    assert.equal(team.invites.length, 0);
    assert.doesNotMatch(JSON.stringify(team), /secret|hash|token/i);
    const audit = JSON.stringify((await a.http('GET', '/v1/admin/audit', { token: t.admin })).body);
    assert.ok(audit.includes('MEMBER_INVITED') && audit.includes('MEMBER_JOINED'));
    assert.ok(!audit.includes(m.email) && !audit.includes(m.invite.token));
  } finally { await a.close(); }
});

test('invite: refused inputs, wrong code, replaced, cancelled, expired and suspended company', async () => {
  const a = await startApi();
  try {
    const t = await buildTenant(a, 'TI');
    const invite = (body: object) => a.http('POST', '/v1/admin/member-invites', { token: t.admin, body });
    const start = (token: string) => a.http('POST', '/v1/admin/auth/invite/start', { body: { token } });
    const accept = (token: string, code: string, password = PASSWORD) => a.http('POST', '/v1/admin/auth/invite/accept', { body: { token, password, code } });
    assert.equal((await invite({ email: mail('o'), name: 'Dono Dois', role: 'OWNER' })).status, 400, 'no owner by invite');
    assert.equal((await invite({ email: 'sem-arroba', name: 'Ana', role: 'MANAGER' })).status, 400);
    assert.equal((await invite({ email: t.email.toUpperCase(), name: 'Ana', role: 'MANAGER' })).status, 409, 'existing account, any case');

    const email = mail('carla');
    const first = (await invite({ email, name: 'Carla', role: 'MANAGER' })).body;
    assert.equal((await accept(first.token, '123456')).status, 409, 'authenticator not registered yet');
    const second = (await invite({ email, name: 'Carla', role: 'SUPERVISOR' })).body;
    assert.equal((await start(first.token)).status, 404, 'replaced link');
    const old = (await start(second.token)).body.secret;
    const secret = (await start(second.token)).body.secret;
    assert.notEqual(old, secret);
    assert.equal((await accept(second.token, totp(old))).body.error, 'INVALID_MFA_CODE', 'only the latest key');
    assert.equal((await accept(second.token, totp(secret), 'curta')).status, 400);
    assert.equal((await accept(second.token, totp(secret), `1234-${email.split('@')[0]}`)).status, 400, 'password with the e-mail');
    // Two simultaneous acceptances create one account.
    const both = await Promise.all([accept(second.token, totp(secret)), accept(second.token, totp(secret))]);
    assert.deepEqual(both.map(r => r.status).sort(), [200, 404]);

    const third = (await invite({ email: mail('davi'), name: 'Davi', role: 'MANAGER' })).body;
    assert.equal((await a.http('POST', `/v1/admin/member-invites/${third.id}/revoke`, { token: t.admin })).status, 200);
    assert.equal((await start(third.token)).status, 404, 'cancelled');
    const fourth = (await invite({ email: mail('eva'), name: 'Eva', role: 'MANAGER' })).body;
    const evaSecret = (await start(fourth.token)).body.secret;
    await a.prov.query("UPDATE tenants SET status = 'SUSPENDED' WHERE id = $1", [t.tenantId]);
    assert.equal((await accept(fourth.token, totp(evaSecret))).status, 404, 'suspended company');
    await a.prov.query("UPDATE tenants SET status = 'ACTIVE' WHERE id = $1", [t.tenantId]);
    await a.prov.query("UPDATE member_invites SET expires_at = now() - interval '1 minute' WHERE id = $1", [fourth.id]);
    assert.equal((await accept(fourth.token, totp(evaSecret))).status, 404, 'expired');
    assert.equal((await a.http('GET', '/v1/admin/members', { token: t.admin })).body.invites[0].expired, true);
  } finally { await a.close(); }
});

test('role change applies at once; blocking ends the sessions and hides the company; owners are untouchable', async () => {
  const a = await startApi();
  try {
    const t = await buildTenant(a, 'TB');
    const m = await join(a, t.admin, 'MANAGER');
    const patch = (id: string, body: object, token = t.admin) => a.http('PATCH', `/v1/admin/members/${id}`, { token, body });
    assert.equal((await patch(m.userId, { role: 'SUPERVISOR' })).status, 200);
    assert.equal((await a.http('POST', '/v1/admin/categories', { token: m.token, body: { name: 'Nova' } })).status, 403, 'same session, new role');
    assert.equal((await patch(m.userId, { role: 'OWNER' })).status, 400);
    assert.equal((await patch(m.userId, {})).status, 400);
    assert.equal((await patch(t.userId, { status: 'DISABLED' })).status, 403, 'owner cannot be blocked');

    assert.equal((await patch(m.userId, { status: 'DISABLED' })).status, 200);
    assert.equal((await a.http('GET', '/v1/admin/orders', { token: m.token })).status, 401);
    await a.prov.query('UPDATE users SET mfa_last_step = 0 WHERE id = $1', [m.userId]);
    const again = await adminSession(a.http, m.email, PASSWORD, m.secret);
    assert.deepEqual([again.memberships.length, again.activeTenantId], [0, null]);
    assert.equal((await a.http('POST', '/v1/admin/auth/tenant', { token: again.accessToken, body: { tenantId: t.tenantId } })).status, 403);
    assert.equal((await patch(m.userId, { status: 'ACTIVE' })).status, 200);
    const back = await a.http('POST', '/v1/admin/auth/tenant', { token: again.accessToken, body: { tenantId: t.tenantId } });
    assert.equal(back.status, 200);
    const audit = JSON.stringify((await a.http('GET', '/v1/admin/audit', { token: t.admin })).body);
    for (const e of ['MEMBER_ROLE_CHANGED', 'MEMBER_DISABLED', 'MEMBER_ENABLED']) assert.ok(audit.includes(e), e);
  } finally { await a.close(); }
});

test('another company cannot see or change the team, and the database refuses direct writes', async () => {
  const a = await startApi();
  try {
    const t = await buildTenant(a, 'TX'), other = await buildTenant(a, 'TY');
    const m = await join(a, t.admin, 'MANAGER');
    const inv = (await a.http('POST', '/v1/admin/member-invites', { token: t.admin, body: { email: mail('f'), name: 'Fabi', role: 'MANAGER' } })).body;
    assert.equal((await a.http('PATCH', `/v1/admin/members/${m.userId}`, { token: other.admin, body: { status: 'DISABLED' } })).status, 404);
    assert.equal((await a.http('POST', `/v1/admin/member-invites/${inv.id}/revoke`, { token: other.admin })).status, 404);
    const seen = (await a.http('GET', '/v1/admin/members', { token: other.admin })).body;
    assert.deepEqual([seen.members.length, seen.invites.length], [1, 0]);

    const c = new pg.Client({ connectionString: a.db.appUrl });
    await c.connect();
    try {
      const as = async (tenant: string, sql: string, params: unknown[] = []) => {
        await c.query('BEGIN');
        try {
          await c.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]);
          return (await c.query(sql, params)).rowCount;
        } finally { await c.query('ROLLBACK'); }
      };
      await assert.rejects(as(t.tenantId, `INSERT INTO memberships(tenant_id, user_id, role) VALUES ($1,$2,'OWNER')`, [t.tenantId, other.userId]), /permission denied/);
      await assert.rejects(as(t.tenantId, `INSERT INTO users(email, name, password_hash, mfa_secret_enc) VALUES ('z@example.test','Z','x','x')`), /permission denied/);
      await assert.rejects(as(t.tenantId, `UPDATE member_invites SET email = 'z@example.test'`), /permission denied/);
      await assert.rejects(as(t.tenantId, `UPDATE memberships SET role = 'OWNER' WHERE user_id = $1`, [m.userId]), /row-level security/);
      assert.equal(await as(t.tenantId, `UPDATE memberships SET status = 'DISABLED' WHERE user_id = $1`, [t.userId]), 0, 'owner row');
      assert.equal(await as(other.tenantId, `UPDATE memberships SET status = 'DISABLED' WHERE user_id = $1`, [m.userId]), 0, 'other company');
    } finally { await c.end(); }
  } finally { await a.close(); }
});
