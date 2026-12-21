/**
 * Local development database (no Docker/PostgreSQL service required).
 *
 *   pnpm dev:db      → starts PostgreSQL on 127.0.0.1:54329 (data in .pgdata/), migrates,
 *                      seeds two demo companies on first run and writes .secrets/api.dev.env.
 *   pnpm dev:api     → (other terminal) runs the API with that env file.
 *
 * Every secret is generated locally and written only under .secrets/ (gitignored).
 * Demo credentials go to .secrets/dev-credentials.txt; nothing secret is printed.
 * The seed goes through the public admin API so it obeys the same invariants as real use.
 */
import { generateKeyPairSync, randomBytes, randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.factory.js';
import { base32Decode, hotp, totpStep } from '../src/common/crypto.js';
import { loadConfig } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { setupDatabase, withDatabase } from '../src/db/setup.js';
import { Provisioner } from '../src/platform/provision.js';
import { startCluster } from './pg-cluster.js';

// dist/scripts/dev-db.js → repository root
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const PGDATA = join(ROOT, '.pgdata');
const SECRETS = join(ROOT, '.secrets');
const PORT = Number(process.env.DEV_PG_PORT ?? 54329);
const DB = 'adapter_dev';

interface DevSecrets { superuser: string; owner: string; app: string; dataKey: string }

function loadSecrets(): DevSecrets {
  mkdirSync(SECRETS, { recursive: true });
  const f = join(SECRETS, 'dev-db.json');
  if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8')) as DevSecrets;
  const s = () => randomBytes(18).toString('base64url');
  const v: DevSecrets = { superuser: s(), owner: s(), app: s(), dataKey: randomBytes(32).toString('base64') };
  writeFileSync(f, JSON.stringify(v, null, 2), { mode: 0o600 });
  return v;
}

function signingKeyFile() {
  const f = join(SECRETS, 'catalog-signing.pem');
  if (!existsSync(f)) {
    const { privateKey } = generateKeyPairSync('ed25519');
    writeFileSync(f, privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), { mode: 0o600 });
  }
  return f;
}

// [sku, barcode, name, category, description, priceMinor, stock] — from the foundation demo (src/store.mjs)
const CATALOG: [string, string, string, string, string, number, number][] = [
  ['BURGER', '78910001', 'Classic Burger', 'Lanches', 'Hambúrguer, queijo e molho da casa', 2290, 40],
  ['CHICKEN', '78910002', 'Chicken Crispy', 'Lanches', 'Frango crocante e salada', 2490, 40],
  ['VEGGIE', '78910003', 'Veggie Garden', 'Lanches', 'Hambúrguer vegetal, alface e tomate', 2190, 30],
  ['FRIES', '78910004', 'Batata crocante', 'Acompanhamentos', 'Porção individual', 1190, 60],
  ['ONION', '78910005', 'Onion Rings', 'Acompanhamentos', 'Anéis de cebola empanados', 1390, 40],
  ['COLA', '78910006', 'Refrigerante', 'Bebidas', 'Lata 350 ml', 690, 100],
  ['JUICE', '78910007', 'Suco de laranja', 'Bebidas', 'Copo 300 ml', 990, 40],
  ['SUNDAE', '78910008', 'Sundae', 'Sobremesas', 'Sorvete com calda de chocolate', 1290, 40],
];

async function seed(appUrl: string, ownerUrl: string, secrets: DevSecrets, keyFile: string) {
  const cfg = loadConfig({
    ...process.env, ADAPTER_ENV: 'development', DATABASE_URL: appUrl, ADAPTER_DATA_KEY: secrets.dataKey,
    CATALOG_SIGNING_KEY_FILE: keyFile, PAYMENT_PROVIDER: 'none', ADAPTER_JOBS: 'false',
  });
  const api = await createApp(cfg, { logger: false });
  await api.app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${(api.app.getHttpServer().address() as { port: number }).port}`;
  const prov = await Provisioner.connect(ownerUrl, cfg.dataKey);
  const call = async (method: string, path: string, token: string | null, body?: unknown) => {
    const r = await fetch(base + path, {
      method,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    const j = (text ? JSON.parse(text) : {}) as any;
    if (r.status >= 300) throw new Error(`${method} ${path} → ${r.status} ${j.error}`);
    return j;
  };
  const lines: string[] = [
    '# Adapter One — credenciais de DESENVOLVIMENTO (geradas localmente, não versionar)',
    '# Admin: http://localhost:3001  ·  API: http://127.0.0.1:3000',
    '# MFA: cadastre o otpauth URI em um app autenticador (TOTP SHA-1, 6 dígitos, 30 s).',
    '# Códigos de ativação expiram em 30 min; gere novos no painel (Dispositivos).',
    '',
  ];
  try {
    for (const [label, company] of [['aurora', 'Lanchonete Aurora (demo)'], ['vila', 'Mercado Vila (demo)']] as const) {
      const tenantId = await prov.createTenant(company);
      const email = `owner@${label}.demo.test`;
      const password = randomBytes(12).toString('base64url');
      const user = await prov.createUser(email, `Responsável ${label}`, password);
      await prov.addMembership(tenantId, user.id, 'OWNER');
      const login = await call('POST', '/v1/admin/auth/login', null, { email, password });
      const s = await call('POST', '/v1/admin/auth/mfa', null, { challengeToken: login.challengeToken, code: hotp(base32Decode(user.totpSecret), totpStep()) });
      const t = s.accessToken as string;
      const branch = await call('POST', '/v1/admin/branches', t, { name: 'Loja Centro', code: 'CENTRO' });
      const cats = new Map<string, string>();
      for (const [, , , cat] of CATALOG) {
        if (!cats.has(cat)) cats.set(cat, (await call('POST', '/v1/admin/categories', t, { name: cat, sortOrder: cats.size * 10 })).id);
      }
      for (const [sku, barcode, name, cat, description, price, stock] of CATALOG) {
        const p = await call('POST', '/v1/admin/products', t, { categoryId: cats.get(cat), name, description, variants: [{ sku, barcode, name }] });
        const v = p.variants[0].id;
        await call('PUT', '/v1/admin/prices', t, { branchId: branch.id, variantId: v, amountMinor: price });
        await call('POST', '/v1/admin/stock/adjustments', t, { branchId: branch.id, variantId: v, delta: stock, reason: 'Carga inicial (seed)' });
      }
      const accessCode = String(randomInt(100000, 999999));
      await call('POST', '/v1/admin/operators', t, { name: 'Operador Demo', branchId: branch.id, accessCode });
      const kiosk = await call('POST', '/v1/admin/devices/enrollment-codes', t, { branchId: branch.id, mode: 'KIOSK', name: 'Kiosk 1' });
      const pdv = await call('POST', '/v1/admin/devices/enrollment-codes', t, { branchId: branch.id, mode: 'PDV', name: 'Caixa 1' });
      await call('POST', '/v1/admin/auth/logout', t);
      lines.push(`[${company}]`, `email=${email}`, `password=${password}`, `otpauth=${user.otpauthUri}`,
        `operator_access_code=${accessCode}`, `enroll_kiosk=${kiosk.code}`, `enroll_pdv=${pdv.code}`, '');
    }
  } finally {
    await prov.close();
    await api.close();
  }
  writeFileSync(join(SECRETS, 'dev-credentials.txt'), lines.join('\n'), { mode: 0o600 });
}

const secrets = loadSecrets();
const keyFile = signingKeyFile();
const fresh = !existsSync(join(PGDATA, 'PG_VERSION'));
const { pg, superuserUrl } = await startCluster({ dir: PGDATA, port: PORT, password: secrets.superuser, persistent: true, initialise: fresh });
const stop = async (code = 0) => { await pg.stop().catch(() => undefined); process.exit(code); };
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
try {
  await setupDatabase({ superuserUrl, database: DB, ownerPassword: secrets.owner, appPassword: secrets.app });
  const ownerUrl = withDatabase(superuserUrl, DB, 'adapter_owner', secrets.owner);
  const appUrl = withDatabase(superuserUrl, DB, 'adapter_app', secrets.app);
  const applied = await migrate(ownerUrl);
  writeFileSync(join(SECRETS, 'api.dev.env'), [
    'ADAPTER_ENV=development',
    `DATABASE_URL=${appUrl}`,
    `ADAPTER_DATA_KEY=${secrets.dataKey}`,
    `CATALOG_SIGNING_KEY_FILE=${keyFile}`,
    'PAYMENT_PROVIDER=simulator',
    'HOST=127.0.0.1',
    'PORT=3000',
    '',
  ].join('\n'), { mode: 0o600 });
  const prov = await Provisioner.connect(ownerUrl, Buffer.from(secrets.dataKey, 'base64'));
  const tenants = Number((await prov.query('SELECT count(*) AS n FROM tenants')).rows[0].n);
  await prov.close();
  if (tenants === 0) {
    await seed(appUrl, ownerUrl, secrets, keyFile);
    console.log('Seed criado: 2 empresas demo. Credenciais em .secrets/dev-credentials.txt');
  }
  console.log(`PostgreSQL de desenvolvimento em 127.0.0.1:${PORT} (migrações novas: ${applied.length ? applied.join(', ') : 'nenhuma'}).`);
  console.log('Env da API em .secrets/api.dev.env — rode "pnpm dev:api" em outro terminal. Ctrl+C encerra o banco.');
  if (process.argv.includes('--once')) await stop();
} catch (e) {
  console.error('dev-db falhou:', (e as Error).message);
  await stop(1);
}
