'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useOptimistic, useRef, useState, useTransition, type ReactNode } from 'react';
import { selectBranch } from '@/app/(panel)/actions';
import { locate } from '@/lib/nav.mjs';

type Store = { id: string; name: string };

/** Panel frame: side menu (a drawer on narrow screens), breadcrumb, store selector and account menu. */
export function Shell({ sidebar, account, accountLabel, branches, branchId, children }: {
  sidebar: ReactNode; account: ReactNode; accountLabel: string; branches: Store[]; branchId: string; children: ReactNode;
}) {
  const path = usePathname();
  const here = locate(path);
  const [open, setOpen] = useState(false);
  const drawer = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    setOpen(false);
    if (menu.current) menu.current.open = false;
  }, [path]);

  useEffect(() => {
    if (!open) return;
    drawer.current?.querySelector<HTMLElement>('a')?.focus({ preventScroll: true });
    const close = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      requestAnimationFrame(() => button.current?.focus());
    };
    // The drawer only exists on narrow screens; widening the window must not leave the page inert.
    const wide = window.matchMedia('(min-width: 901px)');
    const widen = () => { if (wide.matches) setOpen(false); };
    document.addEventListener('keydown', close);
    wide.addEventListener('change', widen);
    return () => { document.removeEventListener('keydown', close); wide.removeEventListener('change', widen); };
  }, [open]);

  useEffect(() => {
    const outside = (e: Event) => {
      const m = menu.current;
      if (m?.open && !m.contains(e.target as Node)) m.open = false;
    };
    const esc = (e: KeyboardEvent) => {
      const m = menu.current;
      if (e.key === 'Escape' && m?.open) { m.open = false; m.querySelector('summary')?.focus(); }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', esc); };
  }, []);

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content">Pular para o conteúdo principal</a>
      <aside id="side-menu" ref={drawer} className={`sidebar${open ? ' open' : ''}`}>{sidebar}</aside>
      <button type="button" className={`scrim${open ? ' open' : ''}`} aria-label="Fechar menu" onClick={() => setOpen(false)} />
      <div className="content" inert={open}>
        <header className="topbar">
          <button ref={button} type="button" className="secondary menu-button" aria-expanded={open} aria-controls="side-menu" onClick={() => setOpen(true)}>Menu</button>
          <div className="crumbs">{here ? <>{here.group} / <b>{here.item.label}</b></> : <b>Minha conta</b>}</div>
          <Scope branches={branches} branchId={branchId} follows={here?.exact ? Boolean(here.item.store) : null} />
          <details className="account-menu" ref={menu}>
            <summary><span>{accountLabel}</span></summary>
            <div className="panel">{account}</div>
          </details>
        </header>
        <main id="main-content" className="main" tabIndex={-1}>{children}</main>
      </div>
    </div>
  );
}

/** `follows`: true, the page shows the picked store; false, it is about the whole company; null, a detail page. */
function Scope({ branches, branchId, follows }: { branches: Store[]; branchId: string; follows: boolean | null }) {
  const [pending, start] = useTransition();
  const [value, setValue] = useOptimistic(branchId);
  if (follows === false) return <div className="scope">Toda a empresa</div>;
  if (follows === null || branches.length === 0) return <div className="scope" />;
  if (branches.length === 1) return <div className="scope">Loja <b>{branches[0]?.name}</b></div>;
  return (
    <div className="scope">
      <label htmlFor="store-scope">Loja</label>
      <select id="store-scope" value={value} aria-busy={pending} onChange={e => {
        const id = e.target.value;
        start(async () => { setValue(id); await selectBranch(id); });
      }}>
        <option value="">Todas as lojas</option>
        {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
      <span role="status" className="muted">{pending ? 'Atualizando…' : ''}</span>
    </div>
  );
}
