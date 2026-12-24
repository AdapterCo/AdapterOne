'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const ITEMS = [
  ['/', 'Visão geral'],
  ['/orders', 'Pedidos'],
  ['/incidents', 'Incidentes'],
  ['/catalog', 'Catálogo'],
  ['/coupons', 'Cupons'],
  ['/promotions', 'Promoções'],
  ['/price-changes', 'Preços agendados'],
  ['/devices', 'Dispositivos'],
  ['/shifts', 'Turnos'],
  ['/operators', 'Operadores'],
  ['/branches', 'Empresa e lojas'],
  ['/team', 'Equipe'],
  ['/audit', 'Auditoria'],
] as const;

/** Hiding "Equipe" is only convenience; the API is what refuses other roles. */
export function Nav({ role }: { role: string }) {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Principal">
      {ITEMS.filter(([href]) => href !== '/team' || role === 'OWNER').map(([href, label]) => {
        const active = href === '/' ? path === '/' : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined}>
            <span className="dot" />{label}
          </Link>
        );
      })}
    </nav>
  );
}
