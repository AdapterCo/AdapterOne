import Link from 'next/link';
import { api } from '@/lib/api';
import { Badge, money, ORDER_STATUS, when } from '@/lib/format';

export default async function Dashboard() {
  const [orders, incidents, devices] = await Promise.all([
    api<any[]>('GET', '/v1/admin/orders'),
    api<any[]>('GET', '/v1/admin/incidents'),
    api<any[]>('GET', '/v1/admin/devices'),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const paidToday = orders.filter(o => o.status === 'PAID' && o.createdAt.slice(0, 10) === today);
  const revenue = paidToday.reduce((s, o) => s + o.totalMinor, 0);
  const open = incidents.filter(i => i.status === 'OPEN');
  const online = devices.filter(d => d.status === 'ACTIVE' && d.lastSeenAt && Date.now() - Date.parse(d.lastSeenAt) < 5 * 60_000);
  const simulated = orders.some(o => o.payments.some((p: any) => p.simulated));
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Operação</div>
          <h1>Visão geral</h1>
          <p>Vendas pagas, dispositivos ativos e pendências financeiras.</p>
        </div>
      </div>
      {simulated && <p className="note" style={{ marginBottom: 16 }}>Ambiente com pagamentos <b>simulados</b>: nenhum valor real foi movimentado.</p>}
      <div className="grid grid-4">
        <div className="card stat"><div className="label">Pagos hoje (UTC)</div><div className="value">{paidToday.length}</div></div>
        <div className="card stat"><div className="label">Receita hoje</div><div className="value">{money(revenue)}</div></div>
        <div className="card stat"><div className="label">Dispositivos online</div><div className="value">{online.length}<span className="muted" style={{ fontSize: 16 }}> / {devices.filter(d => d.status === 'ACTIVE').length}</span></div></div>
        <div className={`card stat ${open.length ? 'alert' : ''}`}><div className="label">Incidentes abertos</div><div className="value">{open.length}</div></div>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h2>Últimos pedidos</h2><Link href="/orders">Ver todos</Link>
        </div>
        <table>
          <thead><tr><th>Senha</th><th>Canal</th><th>Status</th><th className="num">Total</th><th>Criado</th></tr></thead>
          <tbody>
            {orders.slice(0, 8).map(o => (
              <tr key={o.id}>
                <td className="num"><b>{o.serviceNumber}</b></td>
                <td>{o.channel === 'PDV' ? 'One POS' : 'One Kiosk'}</td>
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
