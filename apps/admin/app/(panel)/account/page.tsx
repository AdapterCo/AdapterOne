import { MfaRotation } from '@/components/MfaRotation';
import { PasswordForm } from '@/components/PasswordForm';
import { api } from '@/lib/api';

/** GUAUTH-007: own account. Lost password or authenticator: recovery is only on the server (infra/scripts/account.sh). */
export default async function AccountPage() {
  const s = await api('GET', '/v1/admin/auth/session');
  const changed = s.passwordChangedAt
    ? new Date(s.passwordChangedAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    : null;
  return (
    <>
      <h1>Minha conta</h1>
      <p className="muted">{s.user.name} · {s.user.email}</p>
      <div className="card" style={{ marginTop: 16 }}>
        <h2>Senha</h2>
        {changed
          ? <p className="muted" style={{ fontSize: 13 }}>Alterada em {changed}.</p>
          : <p className="note" style={{ marginBottom: 12 }}>Você ainda usa a senha com que a conta foi criada. Troque por uma senha só sua.</p>}
        <div style={{ maxWidth: 380 }}><PasswordForm /></div>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h2>Aplicativo autenticador (MFA)</h2>
        <p className="muted" style={{ fontSize: 13 }}>
          Troque o cadastro se mudou de celular ou se a chave pode ter sido vista por outra pessoa. O cadastro atual continua
          valendo até você confirmar um código do novo.
        </p>
        <MfaRotation />
      </div>
      <p className="muted" style={{ fontSize: 12.5, marginTop: 16 }}>
        Perdeu a senha ou o celular? A recuperação é feita no servidor pelo responsável técnico (procedimento em
        docs/11-implantacao-vps.md), nunca por e-mail ou por este painel.
      </p>
    </>
  );
}
