import Link from 'next/link';
import { api } from '@/lib/api';
import { branchScope } from '@/lib/branch';
import { Badge, money, ORDER_STATUS, when } from '@/lib/format';

export default async function Dashboard() {
  const { branches, branchId, query } = await branchScope();
  const [today, { orders }, devices] = await Promise.all([
    api<any>('GET', `/v1/admin/overview${query}`),
    api<{ orders: any[] }>('GET', `/v1/admin/orders${query}${query ? '&' : '?'}limit=8`),
    api<any[]>('GET', `/v1/admin/devices${query}`),
  ]);
  const online = devices.filter(d => d.status === 'ACTIVE' && d.lastSeenAt && Date.now() - Date.parse(d.lastSeenAt) < 5 * 60_000);
  const names = new Map(branches.map(b => [b.id, b.name]));
  const showStore = !branchId && branches.length > 1;
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Operação</div>
          <h1>Visão geral</h1>
          <p>Vendas pagas, dispositivos ativos e pendências financeiras. “Hoje” segue o dia de cada loja.</p>
        </div>
      </div>
      {today.hasSimulatedPayments && <p className="note" style={{ marginBottom: 16 }}>Ambiente com pagamentos <b>simulados</b>: nenhum valor real foi movimentado.</p>}
      <div className="grid grid-4">
        <div className="card stat"><div className="label">Pedidos pagos hoje</div><div className="value">{today.paidOrders}</div></div>
        <div className="card stat"><div className="label">Receita hoje</div><div className="value">{money(today.revenueMinor)}</div></div>
        <div className="card stat"><div className="label">Ticket médio hoje</div><div className="value">{today.averageTicketMinor === null ? '—' : money(today.averageTicketMinor)}</div></div>
        <div className="card stat"><div className="label">Dispositivos online</div><div className="value">{online.length}<span className="muted" style={{ fontSize: 16 }}> / {devices.filter(d => d.status === 'ACTIVE').length}</span></div></div>
        <div className={`card stat ${today.openIncidents ? 'alert' : ''}`}><div className="label">Incidentes abertos</div><div className="value"><Link href="/incidents">{today.openIncidents}</Link></div></div>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h2>Últimos pedidos</h2><Link href="/orders">Ver todos</Link>
        </div>
        <table>
          <thead><tr><th>Senha</th><th>Canal</th><th>Status</th><th className="num">Total</th><th>Criado</th></tr></thead>
          <tbody>
            {orders.map(o => (
              <tr key={o.id}>
                <td className="num"><Link href={`/orders/${o.id}`}><b>{o.serviceNumber}</b></Link></td>
                <td>{o.channel === 'PDV' ? 'One POS' : 'One Kiosk'}{showStore && <div className="muted" style={{ fontSize: 12 }}>{names.get(o.branchId)}</div>}</td>
                <td><Badge map={ORDER_STATUS} value={o.status} /></td>
                <td className="num">{money(o.totalMinor)}</td>
                <td>{when(o.createdAt)}</td>
              </tr>
            ))}
            {orders.length === 0 && <tr><td colSpan={5} className="empty">Nenhum pedido ainda.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
