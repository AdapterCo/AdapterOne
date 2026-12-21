import { api } from '@/lib/api';
import { when } from '@/lib/format';

const ACTOR: Record<string, string> = { USER: 'Usuário', DEVICE: 'Dispositivo', OPERATOR: 'Operador', SYSTEM: 'Sistema' };

export default async function AuditPage() {
  const events = await api<any[]>('GET', '/v1/admin/audit');
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Governança</div>
          <h1>Auditoria</h1>
          <p>Registro imutável (append-only) das ações relevantes. Últimos 200 eventos.</p>
        </div>
      </div>
      <div className="card">
        <table>
          <thead><tr><th>Quando</th><th>Ação</th><th>Autor</th><th>Objeto</th><th>Correlação</th></tr></thead>
          <tbody>
            {events.map(e => (
              <tr key={e.id}>
                <td>{when(e.createdAt)}</td>
                <td><code>{e.action}</code></td>
                <td>{ACTOR[e.actorType] ?? e.actorType} <span className="muted"><code>{e.actorId?.slice(0, 8) ?? ''}</code></span></td>
                <td>{e.entityType} <span className="muted"><code>{e.entityId?.slice(0, 8) ?? ''}</code></span></td>
                <td className="muted"><code>{e.correlationId?.slice(0, 8) ?? '—'}</code></td>
              </tr>
            ))}
            {events.length === 0 && <tr><td colSpan={5} className="empty">Sem eventos.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
