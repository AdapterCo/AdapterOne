import { ActionForm, Submit } from '@/components/ActionForm';
import { api } from '@/lib/api';
import { branchScope } from '@/lib/branch';
import { Badge, money, PAYMENT_STATUS, when } from '@/lib/format';
import { queryPayment, resolveIncident } from '../actions';
import { StatusBadge } from '@/components/StatusBadge';

const KIND: Record<string, string> = {
  PAYMENT_UNKNOWN: 'Pagamento com resultado desconhecido',
  PAYMENT_STATE_CONFLICT: 'Resposta conflitante do provedor',
  LATE_PAYMENT_ON_CLOSED_ORDER: 'Pagamento tardio em pedido encerrado',
};

export default async function IncidentsPage() {
  const { query } = await branchScope();
  const [incidents, session] = await Promise.all([api<any[]>('GET', `/v1/admin/incidents${query}`), api<any>('GET', '/v1/admin/auth/session')]);
  const canResolve = session.role === 'OWNER' || session.role === 'MANAGER';
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Financeiro</div>
          <h1>Incidentes</h1>
          <p>Situações que exigem decisão humana. Nada aqui marca pagamento como aprovado.</p>
        </div>
      </div>
      <p className="note" style={{ marginBottom: 16 }}>
        “Consultar provedor” pergunta ao provedor o estado real e aplica somente a resposta dele.
        Enquanto o resultado for desconhecido, o pedido continua bloqueado para nova cobrança; quando o provedor responde, o
        incidente se encerra sozinho. Os outros tipos são encerrados com uma anotação, que não altera o pagamento.
        Pagamento tardio em pedido encerrado exige estorno conduzido no provedor.
      </p>
      <div className="card">
        <table>
          <thead><tr><th>Tipo</th><th>Status</th><th>Pagamento</th><th>Encerramento</th></tr></thead>
          <tbody>
            {incidents.map(i => (
              <tr key={i.id}>
                <td>{KIND[i.kind] ?? i.kind}<div className="muted">{when(i.createdAt)}</div></td>
                <td><StatusBadge tone={i.status === 'OPEN' ? 'warn' : 'ok'} label={i.status === 'OPEN' ? 'Aberto' : 'Resolvido'} /></td>
                <td>
                  {i.serviceNumber != null && <div>Pedido nº <b>{i.serviceNumber}</b> <span className="muted">{i.businessDate}</span></div>}
                  {i.amountMinor != null && <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{money(i.amountMinor)} <Badge map={PAYMENT_STATUS} value={i.paymentStatus} /></span>}
                </td>
                <td>
                  {i.status === 'RESOLVED' && (
                    <>
                      {when(i.resolvedAt)} <span className="muted">· {i.resolvedBy ?? 'automático, pela resposta do provedor'}</span>
                      {i.note && <div className="muted">“{i.note}”</div>}
                    </>
                  )}
                  {i.status === 'OPEN' && i.kind !== 'PAYMENT_UNKNOWN' && canResolve && (
                    <ActionForm action={resolveIncident} className="field" confirm="Encerrar este incidente? O pagamento e o pedido não mudam.">
                      <input type="hidden" name="id" value={i.id} />
                      <label htmlFor={`note-${i.id}`}>O que foi decidido</label>
                      <input id={`note-${i.id}`} name="note" required minLength={5} maxLength={300} style={{ width: '100%', marginBottom: 8 }} />
                      <Submit className="secondary">Encerrar</Submit>
                    </ActionForm>
                  )}
                  {i.status === 'OPEN' && i.paymentId && i.kind === 'PAYMENT_UNKNOWN' && (
                    <ActionForm action={queryPayment}>
                      <input type="hidden" name="paymentId" value={i.paymentId} />
                      <Submit className="secondary">Consultar provedor</Submit>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
            {incidents.length === 0 && <tr><td colSpan={4} className="empty">Nenhum incidente.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
