import { secretValue } from '../config.js';
import { migrate } from './migrate.js';

const url = secretValue(process.env, 'DATABASE_MIGRATION_URL');
if (!url) {
  console.error('DATABASE_MIGRATION_URL or DATABASE_MIGRATION_URL_FILE is required (schema owner connection).');
  process.exit(2);
}
const applied = await migrate(url, m => console.log(m));
console.log(applied.length ? `Applied ${applied.length} migration(s).` : 'Database is up to date.');
