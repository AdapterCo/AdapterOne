import { ActionForm, Submit } from '@/components/ActionForm';
import { api } from '@/lib/api';
import { when } from '@/lib/format';
import { createBranch } from '../actions';

export default async function BranchesPage() {
  const branches = await api<any[]>('GET', '/v1/admin/branches');
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Estrutura</div>
          <h1>Lojas</h1>
          <p>Cada loja tem preços, estoque, dispositivos e numeração de senhas próprios.</p>
        </div>
      </div>
      <div className="card">
        <table>
          <thead><tr><th>Nome</th><th>Código</th><th>Fuso</th><th>Status</th><th>Criada</th></tr></thead>
          <tbody>
            {branches.map(b => (
              <tr key={b.id}>
                <td><b>{b.name}</b></td><td><code>{b.code}</code></td><td>{b.timezone}</td>
                <td><span className={`badge ${b.status === 'ACTIVE' ? 'ok' : ''}`}>{b.status === 'ACTIVE' ? 'Ativa' : 'Inativa'}</span></td>
                <td>{when(b.createdAt)}</td>
              </tr>
            ))}
            {branches.length === 0 && <tr><td colSpan={5} className="empty">Nenhuma loja.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="card">
        <h2>Nova loja</h2>
        <ActionForm action={createBranch}>
          <div className="field"><label htmlFor="b-name">Nome</label><input id="b-name" name="name" required minLength={2} maxLength={80} /></div>
          <div className="field"><label htmlFor="b-code">Código</label><input id="b-code" name="code" required pattern="[A-Za-z0-9\-]{2,20}" style={{ width: 140 }} /></div>
          <Submit>Criar loja</Submit>
        </ActionForm>
        <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>Apenas o proprietário pode criar lojas.</p>
      </div>
    </>
  );
}
