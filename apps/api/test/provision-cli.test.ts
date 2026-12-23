// Onboarding CLI used on the VPS: creates tenant + OWNER with TOTP, prints secrets once, refuses a repeated e-mail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { adminSession, startApi } from './helpers.js';

const run = promisify(execFile);
const cli = fileURLToPath(new URL('../src/platform/provision-cli.js', import.meta.url));

test('provision CLI: tenant + OWNER with mandatory MFA; no reuse of an e-mail', async () => {
  const a = await startApi();
  try {
    const env = { ...process.env, DATABASE_MIGRATION_URL: a.db.ownerUrl };
    const { stdout } = await run(process.execPath, [cli, '--tenant', 'Empresa Piloto', '--email', 'Dono@Piloto.test', '--name', 'Dono'], { env });
    const password = /Senha inicial \(exibida só agora\): (\S+)/.exec(stdout)?.[1];
    const secret = /secret=([A-Z2-7]+)/.exec(stdout)?.[1];
    assert.ok(password && password.length >= 12 && secret, stdout.replace(/(Senha inicial[^:]*: )\S+/, '$1***'));
    const s = await adminSession(a.http, 'dono@piloto.test', password, secret);
    assert.equal(s.memberships.length, 1, 'OWNER of the new tenant, after password + TOTP');
    assert.equal((s as unknown as { mustChangePassword: boolean }).mustChangePassword, true, 'the operator saw the password: change required');
    assert.match(stdout, /chave para digitar no app[^:]*: [A-Z2-7]{32}/);

    await assert.rejects(run(process.execPath, [cli, '--tenant', 'Outra', '--email', 'dono@piloto.test', '--name', 'X'], { env }), /Já existe um usuário/);
    await assert.rejects(run(process.execPath, [cli, '--tenant', 'Sem email'], { env }), /Uso:/);
  } finally { await a.close(); }
});
