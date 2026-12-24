import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { logoutAction } from '@/app/auth-actions';
import { Brand } from '@/components/Brand';
import { Nav } from '@/components/Nav';
import { api } from '@/lib/api';
import { ROLE } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const s = await api('GET', '/v1/admin/auth/session');
  if (s.mustChangePassword) redirect('/password');
  if (!s.activeTenantId) redirect('/tenants');
  const tenant = s.memberships.find((m: { tenantId: string }) => m.tenantId === s.activeTenantId);
  return (
    <div className="shell">
      <a className="skip-link" href="#main-content">Pular para o conteúdo principal</a>
      <aside className="sidebar">
        <Brand subtitle={tenant?.tenantName ?? 'Painel'} />
        <Nav role={s.role} />
        <div className="who">
          <b>{s.user.name}</b>
          {ROLE[s.role] ?? s.role}
          <div><a href="/account" style={{ color: 'var(--amber-500)' }}>Minha conta</a></div>
          {!s.passwordChangedAt && <div style={{ fontSize: 12, marginTop: 4 }}>Você ainda usa a senha inicial.</div>}
          {s.memberships.length > 1 && <div><a href="/tenants" style={{ color: 'var(--amber-500)' }}>Trocar empresa</a></div>}
          <form action={logoutAction}><button type="submit" className="ghost">Sair</button></form>
        </div>
      </aside>
      <main id="main-content" className="main" tabIndex={-1}>{children}</main>
    </div>
  );
}
