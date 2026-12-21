import pg from 'pg';

// DATE columns are calendar dates (business days), never instants: keep them as 'YYYY-MM-DD'.
pg.types.setTypeParser(1082, (v: string) => v);

export type Client = pg.PoolClient;
export interface TxContext { tenantId?: string | null; userId?: string | null }

const RETRYABLE = new Set(['40001', '40P01']); // serialization_failure, deadlock_detected

export class Db {
  readonly pool: pg.Pool;
  constructor(connectionString: string, max = 10) {
    this.pool = new pg.Pool({
      connectionString,
      max,
      application_name: 'adapter-api',
      statement_timeout: 10_000,
      idle_in_transaction_session_timeout: 15_000,
      connectionTimeoutMillis: 5_000,
    });
  }

  /**
   * Runs fn inside a transaction. When tenantId/userId are given they are bound with
   * set_config(..., is_local=true), so RLS policies apply only for this transaction
   * and never leak to the next user of the pooled connection.
   */
  async tx<T>(ctx: TxContext, fn: (c: Client) => Promise<T>, attempts = 3): Promise<T> {
    for (let i = 1; ; i++) {
      const c = await this.pool.connect();
      try {
        await c.query('BEGIN');
        await c.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [ctx.tenantId ?? '', ctx.userId ?? '']);
        const out = await fn(c);
        await c.query('COMMIT');
        return out;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => undefined);
        if (i < attempts && RETRYABLE.has((e as { code?: string }).code ?? '')) continue;
        throw e;
      } finally {
        c.release();
      }
    }
  }

  close() { return this.pool.end(); }
}

export const isUniqueViolation = (e: unknown, constraint?: string) =>
  (e as { code?: string }).code === '23505' && (!constraint || (e as { constraint?: string }).constraint === constraint);
export const isCheckViolation = (e: unknown, constraint?: string) =>
  (e as { code?: string }).code === '23514' && (!constraint || (e as { constraint?: string }).constraint === constraint);
