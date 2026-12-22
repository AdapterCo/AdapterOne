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
  ['/branches', 'Lojas'],
  ['/audit', 'Auditoria'],
] as const;

export function Nav() {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Principal">
      {ITEMS.map(([href, label]) => {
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
