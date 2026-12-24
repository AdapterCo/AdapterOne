import Link from 'next/link';
import { ActionForm, Submit } from '@/components/ActionForm';
import { StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api';
import { branchScope } from '@/lib/branch';
import { when } from '@/lib/format';
import { setOperatorStatus } from '../actions';

type Operator = {
  id: string; name: string; branchName: string | null; status: 'ACTIVE' | 'DISABLED';
  createdAt: string; activeSessions: number; openShiftId: string | null;
};

export default async function OperatorsPage() {
  const { query } = await branchScope();
  const operators = await api<Operator[]>('GET', `/v1/admin/operators${query}`);
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Equipe</div>
          <h1>Operadores do One POS</h1>
          <p>Bloquear um operador encerra todas as sessões dele na hora. Um turno aberto continua aberto até um gerente encerrá-lo.</p>
        </div>
        <Link className="button-link" href="/devices">Novo operador</Link>
      </div>
      <div className="card table-scroll">
        <table>
          <thead><tr><th>Nome</th><th>Loja</th><th>Status</th><th>Sessões ativas</th><th>Turno</th><th>Criado em</th><th></th></tr></thead>
          <tbody>
            {operators.map(o => (
              <tr key={o.id}>
                <td><b>{o.name}</b></td>
                <td>{o.branchName ?? <span className="muted">Todas as lojas</span>}</td>
                <td><StatusBadge tone={o.status === 'ACTIVE' ? 'ok' : 'bad'} label={o.status === 'ACTIVE' ? 'Ativo' : 'Bloqueado'} /></td>
                <td>{o.activeSessions}</td>
                <td>{o.openShiftId ? <Link href={`/shifts/${o.openShiftId}`}>Turno aberto</Link> : <span className="muted">—</span>}</td>
                <td>{when(o.createdAt)}</td>
                <td>
                  <ActionForm
                    action={setOperatorStatus}
                    confirm={o.status === 'ACTIVE' ? `Bloquear "${o.name}"? As sessões abertas serão encerradas imediatamente.` : undefined}
                  >
                    <input type="hidden" name="id" value={o.id} />
                    <input type="hidden" name="status" value={o.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE'} />
                    <Submit className={o.status === 'ACTIVE' ? 'danger' : 'secondary'}>{o.status === 'ACTIVE' ? 'Bloquear' : 'Desbloquear'}</Submit>
                  </ActionForm>
                </td>
              </tr>
            ))}
            {operators.length === 0 && <tr><td colSpan={7} className="empty">Nenhum operador cadastrado. Crie o primeiro em Dispositivos.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
