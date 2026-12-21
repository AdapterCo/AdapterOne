import { ActionForm, Submit } from '@/components/ActionForm';
import { api } from '@/lib/api';
import { when } from '@/lib/format';
import { queryPayment } from '../actions';
import { StatusBadge } from '@/components/StatusBadge';

const KIND: Record<string, string> = {
  PAYMENT_UNKNOWN: 'Pagamento com resultado desconhecido',
  PAYMENT_STATE_CONFLICT: 'Resposta conflitante do provedor',
  LATE_PAYMENT_ON_CLOSED_ORDER: 'Pagamento tardio em pedido encerrado',
};

export default async function IncidentsPage() {
  const incidents = await api<any[]>('GET', '/v1/admin/incidents');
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
        Enquanto o resultado for desconhecido, o pedido continua bloqueado para nova cobrança.
        Pagamento tardio em pedido encerrado exige estorno conduzido no provedor.
      </p>
      <div className="card">
        <table>
          <thead><tr><th>Tipo</th><th>Status</th><th>Pagamento</th><th>Aberto em</th><th></th></tr></thead>
          <tbody>
            {incidents.map(i => (
              <tr key={i.id}>
                <td>{KIND[i.kind] ?? i.kind}</td>
                <td><StatusBadge tone={i.status === 'OPEN' ? 'warn' : 'ok'} label={i.status === 'OPEN' ? 'Aberto' : 'Resolvido'} /></td>
                <td><code>{i.paymentId?.slice(0, 8) ?? '—'}</code></td>
                <td>{when(i.createdAt)}</td>
                <td>
                  {i.paymentId && i.kind === 'PAYMENT_UNKNOWN' && (
                    <ActionForm action={queryPayment}>
                      <input type="hidden" name="paymentId" value={i.paymentId} />
                      <Submit className="secondary">Consultar provedor</Submit>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
            {incidents.length === 0 && <tr><td colSpan={5} className="empty">Nenhum incidente. 🎉</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
