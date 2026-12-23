/**
 * Emergency account recovery (GUAUTH-007), for an OWNER who lost the password or the authenticator. Runs inside the
 * API image with the schema-owner connection, on the server only (infra/scripts/account.sh); there is no HTTP route
 * for it, so recovery always needs shell access to the VPS.
 *
 *   node dist/src/platform/account-cli.js --email dono@empresa.com.br --reset-password --reset-mfa
 *
 * --reset-password: new random password, printed ONCE; the user must change it on the next login. Also unlocks.
 * --reset-mfa: new TOTP secret, printed ONCE (otpauth URI and the bare key for manual entry).
 * Every reset revokes all of the user's sessions and is written to security_events.
 */
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { hashPassword, newTotpSecret, otpauthUri, seal } from '../common/crypto.js';
import { secretValue } from '../config.js';
import { Provisioner } from './provision.js';

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}

const { values } = parseArgs({ options: {
  email: { type: 'string' }, 'reset-password': { type: 'boolean' }, 'reset-mfa': { type: 'boolean' },
} });
const email = values.email?.trim().toLowerCase();
const resetPassword = values['reset-password'] === true, resetMfa = values['reset-mfa'] === true;
if (!email || (!resetPassword && !resetMfa)) fail('Uso: account-cli --email dono@empresa.com.br [--reset-password] [--reset-mfa]');

const ownerUrl = secretValue(process.env, 'DATABASE_MIGRATION_URL') ?? fail('DATABASE_MIGRATION_URL_FILE é obrigatório.');
const dataKey = Buffer.from(secretValue(process.env, 'ADAPTER_DATA_KEY') ?? fail('ADAPTER_DATA_KEY_FILE é obrigatório.'), 'base64');
if (dataKey.length !== 32) fail('ADAPTER_DATA_KEY inválida (32 bytes base64).');

const prov = await Provisioner.connect(ownerUrl, dataKey);
try {
  await prov.query('BEGIN');
  const user = (await prov.query('SELECT id FROM users WHERE email = $1 FOR UPDATE', [email])).rows[0] as { id: string } | undefined;
  if (!user) {
    await prov.query('ROLLBACK');
    fail('Usuário não encontrado.');
  }
  const password = resetPassword ? randomBytes(18).toString('base64url') : null;
  const secret = resetMfa ? newTotpSecret() : null;
  if (password) {
    await prov.query(
      `UPDATE users SET password_hash = $2, password_must_change = true, failed_logins = 0, locked_until = NULL WHERE id = $1`,
      [user.id, await hashPassword(password)]);
    await prov.query(`INSERT INTO security_events(user_id, event) VALUES ($1, 'PASSWORD_RESET_BY_OPERATOR')`, [user.id]);
  }
  if (secret) {
    await prov.query(
      `UPDATE users SET mfa_secret_enc = $2, mfa_last_step = 0, mfa_pending_enc = NULL, mfa_pending_expires_at = NULL WHERE id = $1`,
      [user.id, seal(dataKey, secret, `mfa:${user.id}`)]);
    await prov.query(`INSERT INTO security_events(user_id, event) VALUES ($1, 'MFA_RESET_BY_OPERATOR')`, [user.id]);
  }
  const revoked = (await prov.query('UPDATE admin_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [user.id])).rowCount;
  await prov.query('COMMIT');
  console.log(`Conta: ${email} — ${revoked ?? 0} sessão(ões) encerrada(s).`);
  if (password) console.log(`Nova senha temporária (exibida só agora; troca obrigatória no próximo acesso): ${password}`);
  if (secret) {
    console.log(`MFA — link para o app autenticador (exibido só agora): ${otpauthUri('Adapter One', email, secret)}`);
    console.log(`MFA — chave para digitar no app (exibida só agora): ${secret}`);
  }
} catch (e) {
  await prov.query('ROLLBACK').catch(() => undefined);
  fail(`Falha na recuperação: ${(e as { code?: string }).code ?? 'erro'}`);
} finally {
  await prov.close();
}
