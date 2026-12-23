/** Pure units and production guards. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.factory.js';
import { base32Encode, hashPassword, hotp, open, seal, totpStep, verifyPassword, verifyTotp } from '../src/common/crypto.js';
import { loadConfig } from '../src/config.js';
import { createPaymentProvider } from '../src/payments/provider.factory.js';
import { freshDatabase } from './helpers.js';

const RFC_SECRET = Buffer.from('12345678901234567890');

test('HOTP matches RFC 4226/6238 reference vectors', () => {
  assert.equal(hotp(RFC_SECRET, 0), '755224');
  assert.equal(hotp(RFC_SECRET, 1), '287082');
  // RFC 6238, T = 59 s → counter 1, 8 digits, SHA-1.
  assert.equal(hotp(RFC_SECRET, 1, 8), '94287082');
});

test('TOTP verification enforces window and replay', () => {
  const b32 = base32Encode(RFC_SECRET);
  const now = Date.now();
  const step = totpStep(now);
  const code = hotp(RFC_SECRET, step);
  assert.equal(verifyTotp(b32, code, 0, now), step);
  assert.equal(verifyTotp(b32, code, step, now), null); // replay
  assert.equal(verifyTotp(b32, hotp(RFC_SECRET, step + 5), 0, now), null); // outside window
  assert.equal(verifyTotp(b32, 'abc', 0, now), null);
});

test('AES-GCM sealing is bound to its AAD and key', () => {
  const k1 = Buffer.alloc(32, 1);
  const sealed = seal(k1, 'segredo', 'mfa:u1');
  assert.equal(open(k1, sealed, 'mfa:u1'), 'segredo');
  assert.throws(() => open(k1, sealed, 'mfa:u2'));
  assert.throws(() => open(Buffer.alloc(32, 2), sealed, 'mfa:u1'));
});

test('password hashing verifies and rejects', async () => {
  const h = await hashPassword('Senha-forte-123');
  assert.ok(!h.includes('Senha-forte-123'));
  assert.equal(await verifyPassword('Senha-forte-123', h), true);
  assert.equal(await verifyPassword('Senha-forte-124', h), false);
});

test('production refuses the payment simulator (config and factory)', async () => {
  const base = { ...process.env, DATABASE_URL: 'postgres://x@127.0.0.1/x' };
  assert.throws(() => loadConfig({ ...base, ADAPTER_ENV: 'production', PAYMENT_PROVIDER: 'simulator' }), /forbidden in production/);
  assert.throws(() => loadConfig({ ...base, ADAPTER_ENV: 'test', NODE_ENV: 'production', PAYMENT_PROVIDER: 'simulator' }), /forbidden in production/);
  const prodCfg = loadConfig({ ...base, ADAPTER_ENV: 'production', PAYMENT_PROVIDER: 'none' });
  await assert.rejects(createPaymentProvider({ ...prodCfg, paymentProvider: 'simulator' }));
  const none = await createPaymentProvider(prodCfg);
  assert.equal(none.capabilities().simulated, false);
  assert.deepEqual(none.capabilities().methods, []);
  assert.throws(() => loadConfig({ ...base, ADAPTER_DATA_KEY: Buffer.alloc(16).toString('base64') }), /32 bytes/);
});

test('API refuses to start with a role that bypasses RLS', async () => {
  const db = await freshDatabase();
  const cfg = loadConfig({ ...process.env, DATABASE_URL: db.superuserUrl, PAYMENT_PROVIDER: 'none', ADAPTER_JOBS: 'false' });
  await assert.rejects(createApp(cfg, { logger: false }), /DATABASE_ROLE_TOO_PRIVILEGED/);
});

test('deployment config: TRUST_PROXY parsing and *_FILE secrets', async () => {
  const { parseTrustProxy, secretValue } = await import('../src/config.js');
  assert.equal(parseTrustProxy(undefined, true), false);
  assert.equal(parseTrustProxy('false', true), false);
  assert.equal(parseTrustProxy('true', false), true, 'development only');
  assert.throws(() => parseTrustProxy('true', true), /not allowed in production/);
  assert.deepEqual(parseTrustProxy('loopback, uniquelocal ,172.18.0.0/16', true), ['loopback', 'uniquelocal', '172.18.0.0/16']);
  assert.throws(() => parseTrustProxy('uniquelocal;rm', true), /invalid entry/);
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const file = join(mkdtempSync(join(tmpdir(), 'adapter-secret-')), 'database_url');
  writeFileSync(file, 'postgres://u:p@adapter-one-db:5432/adapter\n');
  assert.equal(secretValue({ DATABASE_URL_FILE: file, DATABASE_URL: 'ignored' }, 'DATABASE_URL'), 'postgres://u:p@adapter-one-db:5432/adapter');
  assert.equal(secretValue({ DATABASE_URL: 'postgres://x' }, 'DATABASE_URL'), 'postgres://x');
  assert.equal(secretValue({}, 'DATABASE_URL'), undefined);
});
