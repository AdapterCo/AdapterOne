import { redirect } from 'next/navigation';
import { mfaAction } from '@/app/auth-actions';
import { ActionForm, Submit } from '@/components/ActionForm';
import { Brand } from '@/components/Brand';
import { getChallenge } from '@/lib/session';

export default async function MfaPage() {
  if (!(await getChallenge())) redirect('/login');
  return (
    <main className="auth">
      <div className="panel">
        <Brand subtitle="Verificação em duas etapas" />
        <ActionForm action={mfaAction} className="">
          <div className="field">
            <label htmlFor="code">Código do aplicativo autenticador</label>
            <input id="code" name="code" className="otp" inputMode="numeric" autoComplete="one-time-code"
              pattern="\d{6}" maxLength={6} required autoFocus />
          </div>
          <Submit>Entrar</Submit>
        </ActionForm>
        <p className="muted" style={{ fontSize: 12.5, marginTop: 18 }}>Cada código vale uma única vez. O desafio expira em 5 minutos.</p>
      </div>
    </main>
  );
}
