'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { GROUPS, locate } from '@/lib/nav.mjs';

export function Nav({ role }: { role: string }) {
  const here = locate(usePathname());
  return (
    <nav className="nav" aria-label="Principal">
      {GROUPS.map((g, n) => (
        <div key={g.title}>
          <h2 className="nav-title" id={`nav-${n}`}>{g.title}</h2>
          <ul aria-labelledby={`nav-${n}`}>
            {g.items.filter(i => !i.owner || role === 'OWNER').map(i => (
              <li key={i.href}>
                <Link href={i.href} aria-current={here?.item.href === i.href ? (here.exact ? 'page' : 'true') : undefined}><span className="dot" />{i.label}</Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
