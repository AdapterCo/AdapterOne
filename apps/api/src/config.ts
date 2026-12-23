import { createPrivateKey } from 'node:crypto';
import { readFileSync } from 'node:fs';

export type AppEnv = 'development' | 'test' | 'production';

export interface Config {
  env: AppEnv;
  production: boolean;
  host: string;
  port: number;
  databaseUrl: string;
  /** 32-byte key for AES-256-GCM of MFA secrets and HMAC pepper for staff codes. From vault/OS secret store. */
  dataKey: Buffer;
  catalogSigningKeyPem: string;
  paymentProvider: 'simulator' | 'none';
  /**
   * Which peers may set X-Forwarded-For (Fastify/proxy-addr): false, or addresses/CIDRs/named ranges
   * ("loopback", "linklocal", "uniquelocal"). Never plain true behind a shared network: any peer could spoof the IP.
   */
  trustProxy: boolean | string[];
  corsOrigins: string[];
  jobs: boolean;
}

/** "false"/"" → false; "true" → true (development only); otherwise a comma list of addresses/CIDRs/ranges. */
export function parseTrustProxy(raw: string | undefined, production: boolean): Config['trustProxy'] {
  const v = (raw ?? '').trim();
  if (!v || v === 'false') return false;
  if (v === 'true') {
    if (production) throw new Error('CONFIG: TRUST_PROXY=true is not allowed in production; list the proxy networks (e.g. uniquelocal)');
    return true;
  }
  const list = v.split(',').map(s => s.trim()).filter(Boolean);
  const ok = /^(loopback|linklocal|uniquelocal|[0-9a-fA-F:.]+(\/\d{1,3})?)$/;
  for (const item of list) if (!ok.test(item)) throw new Error('CONFIG: TRUST_PROXY has an invalid entry');
  return list;
}

/** Reads KEY_FILE when set (Docker secrets), else KEY. Trailing newline stripped. */
export function secretValue(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const file = env[`${key}_FILE`];
  if (file) return readFileSync(file, 'utf8').trim();
  return env[key] || undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const appEnv = (env.ADAPTER_ENV ?? 'development') as AppEnv;
  if (!['development', 'test', 'production'].includes(appEnv)) throw new Error('CONFIG: ADAPTER_ENV invalid');
  const production = appEnv === 'production' || env.NODE_ENV === 'production';
  const need = (k: string) => {
    const v = env[k];
    if (!v) throw new Error(`CONFIG: ${k} is required`);
    return v;
  };
  // Secrets may come as files (Docker/Kubernetes secrets, vault agents) instead of environment variables.
  const dataKeyB64 = env.ADAPTER_DATA_KEY_FILE ? readFileSync(env.ADAPTER_DATA_KEY_FILE, 'utf8').trim() : need('ADAPTER_DATA_KEY');
  const dataKey = Buffer.from(dataKeyB64, 'base64');
  if (dataKey.length !== 32) throw new Error('CONFIG: ADAPTER_DATA_KEY must be 32 bytes base64');
  const pem = env.CATALOG_SIGNING_KEY_FILE ? readFileSync(env.CATALOG_SIGNING_KEY_FILE, 'utf8') : need('CATALOG_SIGNING_KEY');
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('CONFIG: catalog signing key must be Ed25519');
  const paymentProvider = (env.PAYMENT_PROVIDER ?? 'none') as Config['paymentProvider'];
  if (!['simulator', 'none'].includes(paymentProvider)) throw new Error('CONFIG: PAYMENT_PROVIDER invalid');
  if (production && paymentProvider === 'simulator') throw new Error('CONFIG: simulator is forbidden in production');
  return {
    env: production ? 'production' : appEnv,
    production,
    host: env.HOST ?? '127.0.0.1',
    port: Number(env.PORT ?? 3000),
    databaseUrl: secretValue(env, 'DATABASE_URL') ?? need('DATABASE_URL'),
    dataKey,
    catalogSigningKeyPem: pem,
    paymentProvider,
    trustProxy: parseTrustProxy(env.TRUST_PROXY, production),
    corsOrigins: (env.CORS_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean),
    jobs: env.ADAPTER_JOBS !== 'false',
  };
}
