import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { createApp } from '../src/app.factory.js';
import { base32Decode, hotp, totpStep } from '../src/common/crypto.js';
import { loadConfig } from '../src/config.js';
import { withDatabase } from '../src/db/setup.js';
import { Provisioner } from '../src/platform/provision.js';

const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} missing: run tests through scripts/test-with-db.js`);
  return v;
};

export const key = () => 'k-' + randomUUID();
export const totp = (secret: string, offset = 0) => hotp(base32Decode(secret), totpStep() + offset);

export interface Res { status: number; body: any; headers: Headers }
export type Http = (method: string, path: string, o?: { token?: string; body?: unknown; headers?: Record<string, string> }) => Promise<Res>;

export function client(base: string): Http {
  return async (method, path, o = {}) => {
    const r = await fetch(base + path, {
      method,
      headers: {
        ...(o.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(o.token ? { authorization: `Bearer ${o.token}` } : {}),
        ...o.headers,
      },
      body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
    });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : null, headers: r.headers };
  };
}

/** Creates an isolated database cloned from the migrated template. */
export async function freshDatabase() {
  const name = 't_' + randomBytes(6).toString('hex');
  const su = new pg.Client({ connectionString: env('TEST_PG_SUPERUSER_URL') });
  await su.connect();
  await su.query(`CREATE DATABASE ${name} OWNER adapter_owner TEMPLATE adapter_template`);
  await su.query(`GRANT CONNECT ON DATABASE ${name} TO adapter_app`);
  await su.end();
  return {
    name,
    appUrl: withDatabase(env('TEST_PG_SUPERUSER_URL'), name, 'adapter_app', env('TEST_PG_APP_PASSWORD')),
    ownerUrl: withDatabase(env('TEST_PG_SUPERUSER_URL'), name, 'adapter_owner', env('TEST_PG_OWNER_PASSWORD')),
    superuserUrl: withDatabase(env('TEST_PG_SUPERUSER_URL'), name),
  };
}

export async function startApi(overrides: Record<string, string> = {}) {
  const db = await freshDatabase();
  const cfg = loadConfig({ ...process.env, DATABASE_URL: db.appUrl, PAYMENT_PROVIDER: 'simulator', ADAPTER_JOBS: 'false', ...overrides });
  const api = await createApp(cfg, { logger: false });
  await api.app.listen(0, '127.0.0.1');
  const port = (api.app.getHttpServer().address() as { port: number }).port;
  const prov = await Provisioner.connect(db.ownerUrl, cfg.dataKey);
  const http = client(`http://127.0.0.1:${port}`);
  return {
    db, cfg, api, prov, http,
    close: async () => { await prov.close(); await api.close(); },
  };
}

export type Api = Awaited<ReturnType<typeof startApi>>;

export async function adminSession(http: Http, email: string, password: string, secret: string, offset = 0) {
  const login = await http('POST', '/v1/admin/auth/login', { body: { email, password } });
  if (login.status !== 200) throw new Error(`login ${login.status} ${JSON.stringify(login.body)}`);
  const mfa = await http('POST', '/v1/admin/auth/mfa', { body: { challengeToken: login.body.challengeToken, code: totp(secret, offset) } });
  if (mfa.status !== 200) throw new Error(`mfa ${mfa.status} ${JSON.stringify(mfa.body)}`);
  return mfa.body as { accessToken: string; activeTenantId: string | null; memberships: { tenantId: string }[] };
}

/** Builds a complete tenant through the public API: owner, branch, catalog, price, stock, kiosk, PDV and operator. */
export async function buildTenant(a: Api, label: string, opts: { stock?: number } = {}) {
  const tenantId = await a.prov.createTenant(`Empresa ${label}`);
  const email = `owner.${label.toLowerCase()}.${randomBytes(3).toString('hex')}@example.test`;
  const password = 'Senha-de-teste-' + randomBytes(6).toString('hex');
  const user = await a.prov.createUser(email, `Owner ${label}`, password);
  await a.prov.addMembership(tenantId, user.id, 'OWNER');
  const s = await adminSession(a.http, email, password, user.totpSecret);
  const t = s.accessToken;
  const ok = (r: Res, status = 201) => { if (r.status !== status) throw new Error(`${status} expected, got ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
  const branch = ok(await a.http('POST', '/v1/admin/branches', { token: t, body: { name: `Loja ${label}`, code: `L-${label}` } }));
  const category = ok(await a.http('POST', '/v1/admin/categories', { token: t, body: { name: 'Lanches' } }));
  const product = ok(await a.http('POST', '/v1/admin/products', { token: t, body: {
    categoryId: category.id, name: 'Burger', description: 'Teste',
    variants: [{ sku: `BURGER-${label}`, barcode: null, name: 'Burger' }, { sku: `BURGER-${label}-DUP`, barcode: null, name: 'Duplo' }],
  } }));
  const [v1, v2] = product.variants as { id: string }[];
  for (const [v, price] of [[v1!, 2290], [v2!, 3290]] as const) {
    ok(await a.http('PUT', '/v1/admin/prices', { token: t, body: { branchId: branch.id, variantId: v.id, amountMinor: price } }), 200);
    ok(await a.http('POST', '/v1/admin/stock/adjustments', { token: t, body: { branchId: branch.id, variantId: v.id, delta: opts.stock ?? 20, reason: 'Carga inicial' } }));
  }
  const enroll = async (mode: 'KIOSK' | 'PDV', name: string) => {
    const code = ok(await a.http('POST', '/v1/admin/devices/enrollment-codes', { token: t, body: { branchId: branch.id, mode, name } }));
    return ok(await a.http('POST', '/v1/devices/enroll', { body: { code: code.code, platform: 'WINDOWS', appVersion: '0.2.0' } }));
  };
  const kiosk = await enroll('KIOSK', 'Kiosk 1');
  const pdv = await enroll('PDV', 'Caixa 1');
  const accessCode = String(100000 + Math.floor(Math.random() * 899999));
  ok(await a.http('POST', '/v1/admin/operators', { token: t, body: { name: 'Operador', branchId: branch.id, accessCode } }));
  const op = ok(await a.http('POST', '/v1/device/operator-sessions', { token: pdv.token.accessToken, body: { accessCode } }));
  return {
    tenantId, email, password, userId: user.id, totpSecret: user.totpSecret, admin: t, branchId: branch.id,
    categoryId: category.id, productId: product.id, variant: v1!.id, variant2: v2!.id, accessCode,
    kiosk: { id: kiosk.deviceId as string, secret: kiosk.deviceSecret as string, token: kiosk.token.accessToken as string },
    pdv: { id: pdv.deviceId as string, secret: pdv.deviceSecret as string, token: pdv.token.accessToken as string, operator: op.operatorToken as string },
    enroll,
  };
}
