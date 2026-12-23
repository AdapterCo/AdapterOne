/**
 * Operator CLI for onboarding (tenant + first OWNER with mandatory TOTP). Runs inside the API image with the
 * schema-owner connection; the HTTP API cannot create tenants or users.
 *
 *   node dist/src/platform/provision-cli.js --tenant "Empresa" --email dono@empresa.com.br --name "Nome"
 *
 * The initial password is generated here (or read from ADAPTER_PROVISION_PASSWORD_FILE) and printed ONCE together
 * with the otpauth URI and the bare key; the password must be changed at the first login. Nothing is written to disk. An existing e-mail is refused (no silent reuse or reset).
 */
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { secretValue } from '../config.js';
import { Provisioner } from './provision.js';

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}

const { values } = parseArgs({ options: { tenant: { type: 'string' }, email: { type: 'string' }, name: { type: 'string' } } });
const tenant = values.tenant?.trim(), email = values.email?.trim().toLowerCase(), name = values.name?.trim();
if (!tenant || !email || !name) fail('Uso: provision-cli --tenant "Empresa" --email dono@empresa.com.br --name "Nome"');
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('E-mail inválido.');
if (tenant.length > 120 || name.length > 120) fail('Nome muito longo (máx. 120).');

const ownerUrl = secretValue(process.env, 'DATABASE_MIGRATION_URL') ?? fail('DATABASE_MIGRATION_URL_FILE é obrigatório.');
const dataKey = Buffer.from(secretValue(process.env, 'ADAPTER_DATA_KEY') ?? fail('ADAPTER_DATA_KEY_FILE é obrigatório.'), 'base64');
if (dataKey.length !== 32) fail('ADAPTER_DATA_KEY inválida (32 bytes base64).');
const password = secretValue(process.env, 'ADAPTER_PROVISION_PASSWORD') ?? randomBytes(18).toString('base64url');
if (password.length < 12) fail('A senha inicial precisa ter ao menos 12 caracteres.');

const prov = await Provisioner.connect(ownerUrl, dataKey);
try {
  if ((await prov.query('SELECT 1 FROM users WHERE email = $1', [email])).rowCount) fail('Já existe um usuário com este e-mail.');
  await prov.query('BEGIN');
  const tenantId = await prov.createTenant(tenant);
  const user = await prov.createUser(email, name, password);
  await prov.addMembership(tenantId, user.id, 'OWNER');
  // GUAUTH-007: the operator saw this password, so the owner must replace it before using the panel.
  await prov.query('UPDATE users SET password_must_change = true WHERE id = $1', [user.id]);
  await prov.query('COMMIT');
  console.log(`Empresa criada: ${tenant} (${tenantId})`);
  console.log(`Usuário OWNER: ${email}`);
  console.log(`Senha inicial (exibida só agora): ${password}`);
  console.log(`MFA — cadastre no app autenticador (exibido só agora): ${user.otpauthUri}`);
  console.log(`MFA — chave para digitar no app, se não usar o link (exibida só agora): ${user.totpSecret}`);
  console.log('No primeiro acesso ao painel a troca da senha inicial é obrigatória.');
} catch (e) {
  await prov.query('ROLLBACK').catch(() => undefined);
  fail(`Falha no provisionamento: ${(e as { code?: string }).code ?? 'erro'}`);
} finally {
  await prov.close();
}
