import { redirect } from 'next/navigation';
import { logoutAction } from '@/app/auth-actions';
import { Brand } from '@/components/Brand';
import { PasswordForm } from '@/components/PasswordForm';
import { api } from '@/lib/api';

export const dynamic = 'force-dynamic';

/** GUAUTH-007: first access with an operator-issued password. The API refuses everything else until it is changed. */
export default async function FirstPasswordPage() {
  const s = await api('GET', '/v1/admin/auth/session');
  if (!s.mustChangePassword) redirect('/');
  return (
    <main className="auth">
      <div className="panel">
        <Brand subtitle="Troque a senha inicial" />
        <p className="note" style={{ marginBottom: 16 }}>
          Esta senha foi gerada no servidor e já foi vista por quem fez o cadastro. Defina uma senha só sua para continuar.
        </p>
        <PasswordForm forced />
        <form action={logoutAction} style={{ marginTop: 14 }}>
          <button type="submit" className="secondary" style={{ width: '100%' }}>Sair</button>
        </form>
      </div>
    </main>
  );
}
