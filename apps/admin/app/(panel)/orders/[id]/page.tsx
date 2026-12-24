import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, Submit } from '@/components/ActionForm';
import { StatusBadge } from '@/components/StatusBadge';
import { api, ApiError } from '@/lib/api';
import { Badge, CHANNEL, day, METHOD, money, ORDER_STATUS, PAYMENT_STATUS, percent, when } from '@/lib/format';
import { queryPayment } from '../../actions';

/** Attempts whose result is not final: the provider can still be asked. */
const UNCERTAIN = ['CREATED', 'PENDING', 'AUTHORIZED', 'CONFIRMATION_PENDING', 'UNKNOWN', 'REVERSAL_PENDING'];
const REASON: Record<string, string> = { DEVICE_REQUEST: 'desistência no aparelho', RESERVATION_EXPIRED: 'tempo esgotado sem pagamento' };
const ACTOR: Record<string, string> = { USER: 'Painel', DEVICE: 'Aparelho', OPERATOR: 'Operador', SYSTEM: 'Sistema' };

function describeEvent(e: any): string {
  const d = e.detail;
  switch (e.action) {
    case 'ORDER_CREATED': return `Pedido criado: ${money(d.amountMinor)}`;
    case 'ORDER_CANCELLED': return `Pedido cancelado${REASON[d.reason] ? `: ${REASON[d.reason]}` : ''}`;
    case 'ORDER_ACKNOWLEDGED': return 'Resultado exibido e venda concluída no aparelho';
    case 'PAYMENT_STARTED': return `Pagamento iniciado: ${METHOD[d.method] ?? d.method}, ${money(d.amountMinor)}`;
    case 'INCIDENT_RESOLVED': return 'Incidente encerrado';
  }
  if (e.action.startsWith('PAYMENT_') && d.to) return `Pagamento: ${PAYMENT_STATUS[d.to]?.[0] ?? d.to}${d.resultCode ? ` (${d.resultCode})` : ''}`;
  return e.action;
}

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const o = await api<any>('GET', `/v1/admin/orders/${encodeURIComponent(id)}`).catch(e => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  const at = (iso: string) => when(iso, o.timezone);
  const open = o.incidents.some((i: any) => i.status === 'OPEN');
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><Link href="/orders">Pedidos</Link> · {o.branchName}</div>
          <h1>Pedido nº {o.serviceNumber}</h1>
          <p>
            {at(o.createdAt)} · {CHANNEL[o.channel]} ({o.deviceName}){o.operatorName && ` · operador ${o.operatorName}`}
            {o.fulfillment && ` · ${o.fulfillment === 'DINE_IN' ? 'comer aqui' : 'para levar'}`}
          </p>
        </div>
        <Badge map={ORDER_STATUS} value={o.status} />
      </div>
      {(o.status === 'PAYMENT_UNKNOWN' || o.status === 'PAYMENT_PENDING') && (
        <p className="msg err" role="alert" style={{ marginBottom: 16 }}>
          <b>Não repita a cobrança.</b> O resultado do pagamento ainda não foi confirmado pelo provedor. Use “Consultar provedor” abaixo.
        </p>
      )}
      {open && <p className="note" style={{ marginBottom: 16 }}>Este pedido tem incidente aberto. <Link href="/incidents">Ver incidentes</Link></p>}

      <div className="card">
        <h2>Itens</h2>
        <table>
          <thead><tr><th>Item</th><th className="num">Qtd.</th><th className="num">Unitário</th><th className="num">Subtotal</th></tr></thead>
          <tbody>
            {o.items.map((i: any, n: number) => (
              <tr key={n}>
                <td>
                  <b>{i.name}</b> <span className="muted"><code>{i.sku}</code></span>
                  {i.modifiers.length > 0 && <div className="muted">{i.modifiers.map((m: any) => (m.priceMinor > 0 ? `+ ${m.name} (${money(m.priceMinor)})` : m.name)).join(' · ')}</div>}
                  {i.regularUnitPriceMinor && <div className="muted">promoção (normal {money(i.regularUnitPriceMinor)})</div>}
                  {i.quantityDiscountMinor > 0 && <div className="muted">desconto por quantidade −{money(i.quantityDiscountMinor)} ({percent(i.quantityDiscountPercentBp)})</div>}
                  {i.multibuyDiscountMinor > 0 && <div className="muted">leve e pague: {i.multibuyFreeUnits} grátis −{money(i.multibuyDiscountMinor)}</div>}
                  {i.note && <div><i>“{i.note}”</i></div>}
                </td>
                <td className="num">{i.quantity}</td>
                <td className="num">{money(i.unitPriceMinor)}</td>
                <td className="num">{money(i.subtotalMinor)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            {o.discountMinor > 0 && <>
              <tr><td colSpan={3} className="num">Subtotal</td><td className="num">{money(o.subtotalMinor)}</td></tr>
              <tr><td colSpan={3} className="num">Cupom {o.couponCode}</td><td className="num">−{money(o.discountMinor)}</td></tr>
            </>}
            <tr><td colSpan={3} className="num"><b>Total</b></td><td className="num"><b>{money(o.totalMinor)}</b></td></tr>
          </tfoot>
        </table>
        {o.note && <p style={{ marginBottom: 0 }}><b>Observação:</b> {o.note}</p>}
      </div>

      <div className="card">
        <h2>Pagamentos</h2>
        {o.payments.length === 0 && <p className="muted" style={{ margin: 0 }}>Nenhuma tentativa de pagamento.</p>}
        {o.payments.length > 0 && (
          <table>
            <thead><tr><th>Início</th><th>Forma</th><th>Status</th><th>Referência do provedor</th><th className="num">Valor</th><th></th></tr></thead>
            <tbody>
              {o.payments.map((p: any) => (
                <tr key={p.id}>
                  <td>{at(p.createdAt)}</td>
                  <td>{METHOD[p.method]}{p.simulated && <> <StatusBadge tone="sim" label="simulado" /></>}</td>
                  <td><Badge map={PAYMENT_STATUS} value={p.status} />{p.resultCode && <div className="muted" style={{ fontSize: 12 }}>código {p.resultCode}</div>}</td>
                  <td>{p.providerReference ? <code>…{p.providerReference.slice(-8)}</code> : <span className="muted">—</span>}</td>
                  <td className="num">{money(p.amountMinor)}</td>
                  <td>{UNCERTAIN.includes(p.status) && (
                    <ActionForm action={queryPayment}><input type="hidden" name="paymentId" value={p.id} /><Submit className="secondary">Consultar provedor</Submit></ActionForm>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Histórico</h2>
        <table>
          <thead><tr><th>Quando</th><th>O que aconteceu</th><th>Quem</th></tr></thead>
          <tbody>
            {o.timeline.map((e: any) => (
              <tr key={e.id}><td style={{ whiteSpace: 'nowrap' }}>{at(e.createdAt)}</td><td>{describeEvent(e)}</td><td>{e.actorName ?? ACTOR[e.actorType]}</td></tr>
            ))}
            {o.timeline.length === 0 && <tr><td colSpan={3} className="empty">Sem eventos registrados.</td></tr>}
          </tbody>
        </table>
        <p className="muted" style={{ marginBottom: 0 }}>
          Dia da loja: {day(o.businessDate)}.{o.shiftId && <> <Link href={`/shifts/${o.shiftId}`}>Ver o turno desta venda</Link></>}
        </p>
      </div>
    </>
  );
}
