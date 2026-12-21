/**
 * Test runner: starts a throwaway PostgreSQL cluster, creates the roles and a migrated template
 * database, generates ephemeral keys, then runs node:test. Every test file clones its own database
 * from the template, so files are isolated from each other.
 */
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { migrate } from '../src/db/migrate.js';
import { setupDatabase, withDatabase } from '../src/db/setup.js';
import { freePort, startCluster } from './pg-cluster.js';

const pattern = process.argv[2] ?? 'dist/test/**/*.test.js';
const dir = mkdtempSync(join(tmpdir(), 'adapter-pg-'));
const secret = () => randomBytes(18).toString('base64url');
const su = secret(), owner = secret(), app = secret();
const port = await freePort();
const { pg, superuserUrl } = await startCluster({ dir, port, password: su, persistent: false, initialise: true });
let code = 1;
try {
  await setupDatabase({ superuserUrl, database: 'adapter_template', ownerPassword: owner, appPassword: app });
  await migrate(withDatabase(superuserUrl, 'adapter_template', 'adapter_owner', owner));
  const { privateKey } = generateKeyPairSync('ed25519');
  const env = {
    ...process.env,
    TEST_PG_SUPERUSER_URL: superuserUrl,
    TEST_PG_OWNER_PASSWORD: owner,
    TEST_PG_APP_PASSWORD: app,
    ADAPTER_ENV: 'test',
    ADAPTER_DATA_KEY: randomBytes(32).toString('base64'),
    CATALOG_SIGNING_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
  code = await new Promise<number>(resolve => {
    const child = spawn(process.execPath, ['--test', '--test-concurrency=1', pattern], { stdio: 'inherit', env });
    child.on('exit', c => resolve(c ?? 1));
  });
} catch (e) {
  console.error('test bootstrap failed:', (e as Error).message);
} finally {
  await pg.stop().catch(() => undefined);
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may hold files briefly */ }
}
process.exit(code);
