import Link from 'next/link';
import { api } from '@/lib/api';
import { when } from '@/lib/format';
import { StatusBadge } from '@/components/StatusBadge';

export default async function ShiftsPage({ searchParams }: { searchParams: Promise<{ branchId?: string }> }) {
  const { branchId = '' } = await searchParams;
  const [shifts, branches] = await Promise.all([
    api<any[]>('GET', `/v1/admin/shifts${branchId ? `?branchId=${encodeURIComponent(branchId)}` : ''}`),
    api<any[]>('GET', '/v1/admin/branches'),
  ]);
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Operação</div>
          <h1>Turnos do One POS</h1>
          <p>Auditoria operacional dos turnos. Estados financeiros só podem ser resolvidos pelo fluxo do provedor.</p>
        </div>
      </div>
      <form method="get" style={{ display: 'flex', gap: 10, alignItems: 'end', marginBottom: 14 }}>
        <div className="field" style={{ minWidth: 260 }}>
          <label htmlFor="shift-branch">Filtrar por loja</label>
          <select id="shift-branch" name="branchId" defaultValue={branchId}>
            <option value="">Todas as lojas</option>
            {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        <button type="submit">Aplicar filtro</button>
      </form>
      <div className="card">
        <table>
          <thead><tr><th>Loja</th><th>Dispositivo</th><th>Operador</th><th>Status</th><th>Início</th><th>Encerramento</th><th></th></tr></thead>
          <tbody>
            {shifts.map(s => (
              <tr key={s.id}>
                <td><b>{s.branchName}</b></td>
                <td>{s.deviceName}<div className="muted" style={{ fontSize: 12 }}>One POS</div></td>
                <td>{s.operatorName}</td>
                <td><StatusBadge tone={s.status === 'OPEN' ? 'ok' : 'neutral'} label={s.status === 'OPEN' ? 'Aberto' : 'Fechado'} /></td>
                <td>{when(s.openedAt)}</td>
                <td>{s.closedAt ? when(s.closedAt) : <span className="muted">Em andamento</span>}</td>
                <td><Link href={`/shifts/${s.id}`}>Resumo</Link></td>
              </tr>
            ))}
            {shifts.length === 0 && <tr><td colSpan={7} className="empty">Nenhum turno registrado.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
