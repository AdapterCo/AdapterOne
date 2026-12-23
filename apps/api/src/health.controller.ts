import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { readdirSync } from 'node:fs';
import { API_VERSION } from '@adapter/contracts';
import type { PaymentProvider } from '@adapter/payment-adapters';
import { PinPadPending, PrinterPending, ScannerPending } from '@adapter/peripheral-adapters';
import { PAYMENT_PROVIDER } from './common/tokens.js';
import { Db } from './db/db.js';
import { MIGRATIONS_DIR } from './db/migrate.js';

/** Migration files shipped with this build (same filter as the migrator). */
function expectedMigrations(dir = MIGRATIONS_DIR): string[] {
  return readdirSync(dir).filter(f => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort();
}

@Controller('health')
export class HealthController {
  /** Files this build expects applied; replaceable in unit tests (not a Nest dependency). */
  migrations: () => string[] = expectedMigrations;

  constructor(private readonly db: Db, @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider) {}

  /** Operational detail for operators and the deployment check (no secrets, no driver data). */
  @Get()
  async health() {
    await this.db.pool.query('SELECT 1');
    const caps = this.provider.capabilities();
    const peripherals = await Promise.all([new PinPadPending(), new PrinterPending(), new ScannerPending()].map(async (adapter) => ({
      ...adapter.capabilities(),
      health: await adapter.checkHealth(),
    })));
    return { status: 'ok', version: API_VERSION, paymentProvider: caps.providerId, simulation: caps.simulated, peripherals };
  }

  /** Liveness: the process answers. No dependency checks, so a database outage does not cause restart loops. */
  @Get('live')
  live() {
    return { status: 'live' };
  }

  /**
   * Readiness: database reachable and every migration shipped in this image applied. Minimal body: it is also the
   * public status endpoint (status-one), so it says nothing beyond ready / not ready and the API version.
   */
  @Get('ready')
  async ready(@Res({ passthrough: true }) reply: FastifyReply) {
    const checkedAt = new Date().toISOString();
    let applied: Set<string>;
    try {
      applied = new Set((await this.db.pool.query('SELECT version FROM schema_migrations')).rows.map(r => r.version as string));
    } catch (e) {
      // No table yet (42P01) or no grant yet (42501): the schema is behind this image, not a database outage.
      const code = (e as { code?: string }).code;
      reply.status(503);
      return { status: 'not_ready', reason: code === '42P01' || code === '42501' ? 'MIGRATIONS_PENDING' : 'DATABASE', version: API_VERSION, checkedAt };
    }
    if (this.migrations().some(f => !applied.has(f))) {
      reply.status(503);
      return { status: 'not_ready', reason: 'MIGRATIONS_PENDING', version: API_VERSION, checkedAt };
    }
    return { status: 'ready', version: API_VERSION, checkedAt };
  }
}
