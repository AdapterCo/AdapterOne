import Link from 'next/link';
import { api } from '@/lib/api';
import { branchScope } from '@/lib/branch';
import { Badge, CHANNEL, day, METHOD, money, ORDER_STATUS, PAYMENT_STATUS, when } from '@/lib/format';
import { readFilter, STATUSES, storeDay, toQuery } from '@/lib/order-filter.mjs';

export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = readFilter(await searchParams);
  const { branches, branchId } = await branchScope();
  const { orders, hasMore } = await api<{ orders: any[]; hasMore: boolean }>('GET', `/v1/admin/orders${toQuery({ ...f, branchId })}`);
  const stores = new Map(branches.map(b => [b.id, b]));
  const showStore = !branchId && branches.length > 1;
  const zone = (stores.get(branchId) ?? branches[0])?.timezone ?? 'America/Sao_Paulo';
  const today = storeDay(zone);
  const periods = [['Hoje', today, today], ['7 dias', storeDay(zone, 6), today], ['30 dias', storeDay(zone, 29), today], ['Tudo', '', '']] as const;
  const filtered = Object.values(f).some(Boolean);
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Vendas</div>
          <h1>Pedidos</h1>
          <p>Itens e preços ficam como estavam no momento da venda. Clique no número para ver o pedido completo.</p>
        </div>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <nav aria-label="Período" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          {periods.map(([label, from, to]) => {
            const on = f.from === from && f.to === to;
            return <Link key={label} href={`/orders${toQuery({ ...f, from, to, before: '' })}`} aria-current={on ? 'true' : undefined} className={`badge ${on ? 'ok' : ''}`}>{label}</Link>;
          })}
        </nav>
        {/* Remounted when the address changes, so the fields always show the filter in use. */}
        <form method="get" className="inline" key={toQuery(f)}>
          <div className="field"><label htmlFor="o-from">De</label><input id="o-from" name="from" type="date" defaultValue={f.from} max={today} /></div>
          <div className="field"><label htmlFor="o-to">Até</label><input id="o-to" name="to" type="date" defaultValue={f.to} max={today} /></div>
          <div className="field"><label htmlFor="o-channel">Canal</label>
            <select id="o-channel" name="channel" defaultValue={f.channel}><option value="">Todos</option><option value="KIOSK">One Kiosk</option><option value="PDV">One POS</option></select></div>
          <div className="field"><label htmlFor="o-status">Status</label>
            <select id="o-status" name="status" defaultValue={f.status}><option value="">Todos</option>{STATUSES.map(s => <option key={s} value={s}>{ORDER_STATUS[s]?.[0]}</option>)}</select></div>
          <div className="field"><label htmlFor="o-number">Número</label><input id="o-number" name="number" inputMode="numeric" pattern="[1-9][0-9]{0,8}" title="Só números" defaultValue={f.number} style={{ width: 100 }} /></div>
          <button type="submit">Filtrar</button>
          {filtered && <Link href="/orders" style={{ alignSelf: 'center' }}>Limpar</Link>}
        </form>
      </div>
      <div className="card">
        <table>
          <thead><tr><th>Pedido</th><th>Canal</th><th>Itens</th><th>Status</th><th>Pagamento</th><th className="num">Total</th></tr></thead>
          <tbody>
            {orders.map(o => (
              <tr key={o.id}>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <Link href={`/orders/${o.id}`}><b>Nº {o.serviceNumber}</b></Link>
                  <div className="muted" style={{ fontSize: 12 }}>{when(o.createdAt, stores.get(o.branchId)?.timezone)}</div>
                </td>
                <td>{CHANNEL[o.channel]}{showStore && <div className="muted" style={{ fontSize: 12 }}>{stores.get(o.branchId)?.name}</div>}</td>
                <td>{o.items.map((i: any) => `${i.quantity}× ${i.name}`).join(', ')}</td>
                <td><Badge map={ORDER_STATUS} value={o.status} /></td>
                <td>
                  {o.payments.length === 0 && <span className="muted">—</span>}
                  {o.payments.slice(-1).map((p: any) => (
                    <div key={p.id}>
                      {METHOD[p.method]} <Badge map={PAYMENT_STATUS} value={p.status} /> {p.simulated && <span className="badge sim">simulado</span>}
                      {o.payments.length > 1 && <div className="muted" style={{ fontSize: 12 }}>{o.payments.length} tentativas</div>}
                    </div>
                  ))}
                </td>
                <td className="num">{money(o.totalMinor)}</td>
              </tr>
            ))}
            {orders.length === 0 && <tr><td colSpan={6} className="empty">{f.from && f.from === f.to ? `Nenhum pedido em ${day(f.from)} com estes filtros.` : 'Nenhum pedido neste filtro.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {(hasMore || f.before) && (
        <nav aria-label="Páginas" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 12 }}>
          {f.before ? <Link href={`/orders${toQuery({ ...f, before: '' })}`}>Voltar aos mais recentes</Link> : <span />}
          {hasMore && <Link href={`/orders${toQuery({ ...f, before: orders[orders.length - 1].id })}`}>Pedidos mais antigos</Link>}
        </nav>
      )}
    </>
  );
}
