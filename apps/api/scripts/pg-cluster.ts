/**
 * Local PostgreSQL cluster via embedded-postgres (official PostgreSQL binaries packaged for npm).
 * Development and CI only: it runs as the current user, on loopback, with a generated password.
 * Production uses a managed/provisioned PostgreSQL (see infra/).
 */
import EmbeddedPostgres from 'embedded-postgres';
import { createServer } from 'node:net';

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
}

export async function startCluster(opts: { dir: string; port: number; password: string; persistent: boolean; initialise: boolean }) {
  const pg = new EmbeddedPostgres({
    databaseDir: opts.dir,
    port: opts.port,
    user: 'postgres',
    password: opts.password,
    authMethod: 'scram-sha-256',
    persistent: opts.persistent,
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1', '-c', 'max_connections=200'],
    onLog: () => undefined,
    onError: () => undefined,
  });
  if (opts.initialise) await pg.initialise();
  await pg.start();
  const superuserUrl = `postgres://postgres:${encodeURIComponent(opts.password)}@127.0.0.1:${opts.port}/postgres`;
  return { pg, superuserUrl };
}
