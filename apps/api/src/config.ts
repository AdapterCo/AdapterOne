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
  trustProxy: boolean;
  corsOrigins: string[];
  jobs: boolean;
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
    databaseUrl: need('DATABASE_URL'),
    dataKey,
    catalogSigningKeyPem: pem,
    paymentProvider,
    trustProxy: env.TRUST_PROXY === 'true',
    corsOrigins: (env.CORS_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean),
    jobs: env.ADAPTER_JOBS !== 'false',
  };
}
