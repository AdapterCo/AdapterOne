import Link from 'next/link';
import { ActionForm, Submit } from '@/components/ActionForm';
import { StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api';
import { money, when } from '@/lib/format';
import { closeShift } from '../../actions';

type Summary = {
  shift: {
    id: string; status: 'OPEN' | 'CLOSED'; openedAt: string; closedAt: string | null;
    operatorName: string; deviceName: string; branchName: string; closedByUserId: string | null;
  };
  orders: { paid: number; cancelled: number; uncertain: number; open: number; refunds: number };
  payments: { method: 'PIX' | 'DEBIT' | 'CREDIT'; count: number; amountMinor: number; simulated: boolean }[];
  receivedMinor: number;
  includesSimulated: boolean;
};

const METHOD: Record<string, string> = { PIX: 'Pix', DEBIT: 'Débito', CREDIT: 'Crédito' };

export default async function ShiftSummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await api<Summary>('GET', `/v1/admin/shifts/${encodeURIComponent(id)}/summary`);
  const { shift, orders } = s;
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><Link href="/shifts">Turnos</Link> · {shift.branchName}</div>
          <h1>Turno de {shift.operatorName}</h1>
          <p>
            {shift.deviceName} · aberto em {when(shift.openedAt)}
            {shift.closedAt ? ` · encerrado em ${when(shift.closedAt)}${shift.closedByUserId ? ' pela administração' : ''}` : ''}
          </p>
        </div>
        <StatusBadge tone={shift.status === 'OPEN' ? 'ok' : 'info'} label={shift.status === 'OPEN' ? 'Aberto' : 'Fechado'} />
      </div>

      {s.includesSimulated && (
        <p><StatusBadge tone="sim" label="Inclui pagamentos simulados — sem valor financeiro real" /></p>
      )}
      {orders.uncertain > 0 && (
        <div className="card" role="alert">
          <b>{orders.uncertain} pagamento(s) incerto(s).</b> Esses valores não entram no total recebido. Resolva em{' '}
          <Link href="/incidents">Incidentes</Link> consultando o provedor; o turno não pode ser encerrado antes disso.
        </div>
      )}

      <div className="grid grid-4">
        <div className="card stat"><div className="label">Recebido (confirmado)</div><div className="value">{money(s.receivedMinor)}</div></div>
        <div className="card stat"><div className="label">Pedidos pagos</div><div className="value">{orders.paid}</div></div>
        <div className="card stat"><div className="label">Cancelados</div><div className="value">{orders.cancelled}</div></div>
        <div className={`card stat ${orders.uncertain ? 'alert' : ''}`}><div className="label">Incertos / em aberto</div><div className="value">{orders.uncertain} / {orders.open}</div></div>
      </div>

      <div className="card">
        <h2>Por forma de pagamento</h2>
        <table>
          <thead><tr><th>Forma</th><th>Transações</th><th>Valor confirmado</th></tr></thead>
          <tbody>
            {s.payments.map(p => (
              <tr key={p.method}>
                <td>{METHOD[p.method] ?? p.method}{p.simulated && <span className="muted"> (simulado)</span>}</td>
                <td>{p.count}</td>
                <td>{money(p.amountMinor)}</td>
              </tr>
            ))}
            {s.payments.length === 0 && <tr><td colSpan={3} className="empty">Nenhum pagamento confirmado neste turno.</td></tr>}
          </tbody>
        </table>
      </div>

      {shift.status === 'OPEN' && (
        <div className="card">
          <h2>Encerrar turno</h2>
          <p className="muted">Use quando o operador não puder encerrar no PDV (por exemplo, após bloqueio). A ação fica registrada na auditoria.</p>
          <ActionForm action={closeShift} confirm={`Encerrar o turno de ${shift.operatorName}?`}>
            <input type="hidden" name="id" value={shift.id} />
            <Submit className="danger">Encerrar turno</Submit>
          </ActionForm>
        </div>
      )}
    </>
  );
}
