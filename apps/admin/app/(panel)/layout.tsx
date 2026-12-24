import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { logoutAction } from '@/app/auth-actions';
import { Brand } from '@/components/Brand';
import { Nav } from '@/components/Nav';
import { Shell } from '@/components/Shell';
import { api } from '@/lib/api';
import { branchScope } from '@/lib/branch';
import { ROLE } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const s = await api('GET', '/v1/admin/auth/session');
  if (s.mustChangePassword) redirect('/password');
  if (!s.activeTenantId) redirect('/tenants');
  const tenant = s.memberships.find((m: { tenantId: string }) => m.tenantId === s.activeTenantId);
  const { branches, branchId } = await branchScope();
  return (
    <Shell
      branches={branches.map(b => ({ id: b.id, name: b.name }))}
      branchId={branchId}
      accountLabel={s.user.name}
      sidebar={<>
        <Brand subtitle={tenant?.tenantName ?? 'Painel'} />
        <Nav role={s.role} />
        {!s.passwordChangedAt && <div className="notice">Você ainda usa a senha inicial.<Link href="/account">Trocar senha</Link></div>}
      </>}
      account={<>
        <div className="muted">{ROLE[s.role] ?? s.role}</div>
        <Link href="/account">Minha conta</Link>
        {s.memberships.length > 1 && <Link href="/tenants">Trocar empresa</Link>}
        <form action={logoutAction}><button type="submit" className="secondary">Sair</button></form>
      </>}
    >{children}</Shell>
  );
}
