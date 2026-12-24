import { loginAction } from '@/app/auth-actions';
import { ActionForm, Submit } from '@/components/ActionForm';
import { Brand } from '@/components/Brand';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  const { expired } = await searchParams;
  return (
    <main className="auth">
      <div className="panel">
        <Brand subtitle="Acesso administrativo" />
        {expired && <p className="note">Sua sessão terminou. Entre novamente.</p>}
        <ActionForm action={loginAction} className="">
          <div className="field">
            <label htmlFor="email">E-mail</label>
            <input id="email" name="email" type="email" autoComplete="username" required maxLength={200} autoFocus />
          </div>
          <div className="field">
            <label htmlFor="password">Senha</label>
            <input id="password" name="password" type="password" autoComplete="current-password" required maxLength={200} />
          </div>
          <Submit>Continuar</Submit>
        </ActionForm>
        <p className="muted" style={{ fontSize: 12.5, marginTop: 18 }}>
          O acesso exige verificação em duas etapas (TOTP). Não tem conta? Peça um convite ao proprietário da empresa.
        </p>
      </div>
    </main>
  );
}
