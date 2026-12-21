import pg from 'pg';

/**
 * Local/CI bootstrap only (needs a superuser connection): creates the schema owner role,
 * the least-privileged application role (NOBYPASSRLS) and the database. In managed
 * environments these are provisioned by infrastructure, not by the application.
 */
export async function setupDatabase(opts: {
  superuserUrl: string; database: string; ownerPassword: string; appPassword: string; template?: string;
}) {
  const c = new pg.Client({ connectionString: opts.superuserUrl });
  await c.connect();
  try {
    const role = async (name: string, pw: string) => {
      const exists = (await c.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [name])).rowCount;
      const verb = exists ? 'ALTER' : 'CREATE';
      await c.query(`${verb} ROLE ${name} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD ${c.escapeLiteral(pw)}`);
    };
    await role('adapter_owner', opts.ownerPassword);
    await role('adapter_app', opts.appPassword);
    const db = c.escapeIdentifier(opts.database);
    if (!(await c.query('SELECT 1 FROM pg_database WHERE datname = $1', [opts.database])).rowCount) {
      await c.query(`CREATE DATABASE ${db} OWNER adapter_owner${opts.template ? ' TEMPLATE ' + c.escapeIdentifier(opts.template) : ''}`);
    }
    await c.query(`REVOKE ALL ON DATABASE ${db} FROM PUBLIC`);
    await c.query(`GRANT CONNECT ON DATABASE ${db} TO adapter_app`);
  } finally {
    await c.end();
  }
}

export function withDatabase(url: string, database: string, user?: string, password?: string) {
  const u = new URL(url);
  u.pathname = '/' + database;
  if (user) u.username = user;
  if (password !== undefined) u.password = encodeURIComponent(password);
  return u.toString();
}
