import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';
import { PRODUCT_IMAGE } from '@adapter/contracts';
import { AppModule } from './app.module.js';
import { ErrorFilter } from './common/errors.js';
import type { Config } from './config.js';
import { Db } from './db/db.js';
import { createPaymentProvider } from './payments/provider.factory.js';

/** Refuses to run with a database role that can bypass RLS (superuser or BYPASSRLS). */
async function assertLeastPrivilege(db: Db) {
  const r = (await db.pool.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user')).rows[0];
  if (!r || r.rolsuper || r.rolbypassrls) throw new Error('DATABASE_ROLE_TOO_PRIVILEGED: connect as adapter_app');
}

export async function createApp(cfg: Config, opts: { logger?: boolean } = {}) {
  const db = new Db(cfg.databaseUrl);
  await assertLeastPrivilege(db);
  const provider = await createPaymentProvider(cfg);
  const adapter = new FastifyAdapter({
    bodyLimit: 64 * 1024,
    trustProxy: cfg.trustProxy,
    genReqId: () => randomUUID(),
    logger: false,
  });
  // CAT-005: photos arrive as raw bytes; every other body keeps the 64 KB limit. Room for the metadata that is removed.
  adapter.getInstance().addContentTypeParser('image/jpeg', { parseAs: 'buffer', bodyLimit: PRODUCT_IMAGE.maxBytes + 64 * 1024 },
    (_req, body, done) => done(null, body));
  const app = await NestFactory.create<NestFastifyApplication>(AppModule.register(cfg, db, provider), adapter, {
    logger: opts.logger === false ? false : ['error', 'warn', 'log'],
  });
  app.useGlobalFilters(new ErrorFilter());
  if (cfg.corsOrigins.length) app.enableCors({ origin: cfg.corsOrigins, credentials: false });
  const fastify = app.getHttpAdapter().getInstance();
  fastify.addHook('onSend', async (req, reply) => {
    reply.header('x-correlation-id', String(req.id));
    reply.header('cache-control', 'no-store');
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('x-frame-options', 'DENY');
    reply.header('content-security-policy', "default-src 'none'; frame-ancestors 'none'");
    if (cfg.production) reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains');
  });
  app.enableShutdownHooks();
  await app.init();
  return { app, db, provider, close: async () => { await app.close(); await db.close(); } };
}
