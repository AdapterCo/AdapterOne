import { logoutAction, selectTenantAction } from '@/app/auth-actions';
import { ActionForm, Submit } from '@/components/ActionForm';
import { Brand } from '@/components/Brand';
import { api } from '@/lib/api';
import { ROLE } from '@/lib/format';

export default async function TenantsPage() {
  const s = await api('GET', '/v1/admin/auth/session');
  return (
    <main className="auth">
      <div className="panel">
        <Brand subtitle="Escolha a empresa" />
        {s.memberships.length === 0 && <p className="note">Sua conta não tem acesso a nenhuma empresa ativa.</p>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {s.memberships.map((m: { tenantId: string; tenantName: string; role: string }) => (
            <ActionForm key={m.tenantId} action={selectTenantAction} className="">
              <input type="hidden" name="tenantId" value={m.tenantId} />
              <Submit className={m.tenantId === s.activeTenantId ? '' : 'secondary'}>
                {m.tenantName} · {ROLE[m.role] ?? m.role}
              </Submit>
            </ActionForm>
          ))}
        </div>
        <form action={logoutAction} style={{ marginTop: 16 }}>
          <button type="submit" className="secondary" style={{ width: '100%' }}>Sair</button>
        </form>
      </div>
    </main>
  );
}
