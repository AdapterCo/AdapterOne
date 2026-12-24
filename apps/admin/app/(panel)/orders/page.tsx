import Link from 'next/link';
import { api } from '@/lib/api';
import { branchScope } from '@/lib/branch';
import { Badge, money, ORDER_STATUS, PAYMENT_STATUS, percent, when } from '@/lib/format';

const FILTERS = ['', 'AWAITING_PAYMENT', 'PAYMENT_PENDING', 'PAYMENT_UNKNOWN', 'PAID', 'CANCELLED'];

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = '' } = await searchParams;
  const valid = FILTERS.includes(status) ? status : '';
  const { branches, branchId, query } = await branchScope();
  const orders = await api<any[]>('GET', `/v1/admin/orders${query}${valid ? `${query ? '&' : '?'}status=${valid}` : ''}`);
  const names = new Map(branches.map(b => [b.id, b.name]));
  const showStore = !branchId && branches.length > 1;
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Vendas</div>
          <h1>Pedidos</h1>
          <p>Preço e itens são o snapshot gravado pelo servidor no momento do pedido.</p>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
        {FILTERS.map(f => (
          <Link key={f || 'all'} href={f ? `/orders?status=${f}` : '/orders'} className={`badge ${f === valid ? 'ok' : ''}`}>
            {f ? ORDER_STATUS[f]?.[0] : 'Todos'}
          </Link>
        ))}
      </div>
      <div className="card">
        <table>
          <thead><tr><th>Senha</th><th>Itens</th><th>Status</th><th>Pagamentos</th><th className="num">Total</th><th>Criado</th></tr></thead>
          <tbody>
            {orders.map(o => (
              <tr key={o.id}>
                <td className="num" style={{ whiteSpace: 'nowrap' }}>
                  <b>{o.serviceNumber}</b><div className="muted" style={{ fontSize: 12 }}>{o.businessDate}</div>
                  {showStore && <div className="muted" style={{ fontSize: 12 }}>{names.get(o.branchId)}</div>}
                  {o.fulfillment && <div style={{ fontSize: 12, marginTop: 4 }}>{o.fulfillment === 'DINE_IN' ? 'Comer aqui' : 'Para levar'}</div>}
                </td>
                <td>
                  {o.items.map((i: any, n: number) => (
                    <div key={n}>
                      {i.quantity}× {i.name} <span className="muted">{money(i.unitPriceMinor)}</span>
                      {i.regularUnitPriceMinor && <span className="muted" style={{ fontSize: 12 }}> · promoção (normal {money(i.regularUnitPriceMinor)})</span>}
                      {i.modifiers?.length > 0 && (
                        <div className="muted" style={{ fontSize: 12, marginLeft: 18 }}>
                          {i.modifiers.map((m: any) => (m.priceMinor > 0 ? `+ ${m.name} (${money(m.priceMinor)})` : m.name)).join(' · ')}
                        </div>
                      )}
                      {i.quantityDiscountMinor > 0 && (
                        <div style={{ fontSize: 12, marginLeft: 18, color: 'var(--forest-700)' }}>
                          desconto por quantidade −{money(i.quantityDiscountMinor)} ({percent(i.quantityDiscountPercentBp)})
                        </div>
                      )}
                      {i.multibuyDiscountMinor > 0 && (
                        <div style={{ fontSize: 12, marginLeft: 18, color: 'var(--forest-700)' }}>
                          leve e pague: {i.multibuyFreeUnits} grátis −{money(i.multibuyDiscountMinor)}
                        </div>
                      )}
                      {i.note && <div className="muted" style={{ fontSize: 12, fontStyle: 'italic', marginLeft: 18 }}>“{i.note}”</div>}
                    </div>
                  ))}
                  {o.note && <div style={{ fontSize: 12, marginTop: 4 }}><b>Obs.:</b> {o.note}</div>}
                </td>
                <td><Badge map={ORDER_STATUS} value={o.status} /></td>
                <td>
                  {o.payments.length === 0 && <span className="muted">—</span>}
                  {o.payments.map((p: any) => (
                    <div key={p.id} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 3 }}>
                      <Badge map={PAYMENT_STATUS} value={p.status} />
                      <span className="muted">{p.method}</span>
                      {p.simulated && <span className="badge sim">simulado</span>}
                    </div>
                  ))}
                </td>
                <td className="num">
                  {money(o.totalMinor)}
                  {o.discountMinor > 0 && <div className="muted" style={{ fontSize: 12 }}>cupom {o.couponCode}: −{money(o.discountMinor)}</div>}
                </td>
                <td>{when(o.createdAt)}</td>
              </tr>
            ))}
            {orders.length === 0 && <tr><td colSpan={6} className="empty">Nenhum pedido neste filtro.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
