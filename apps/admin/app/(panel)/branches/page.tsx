import { BusinessFields } from '@/components/BusinessFields';
import { ActionForm, Submit } from '@/components/ActionForm';
import { api } from '@/lib/api';
import { WEEKDAYS, clock, cnpj, when } from '@/lib/format';
import { toPeriods } from '@/lib/hours';
import { createBranch, updateBranchHours, updateBusiness } from '../actions';

export default async function BranchesPage() {
  const [branches, company] = await Promise.all([
    api<any[]>('GET', '/v1/admin/branches'),
    api<any>('GET', '/v1/admin/company'),
  ]);
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Estrutura</div>
          <h1>Empresa e lojas</h1>
          <p>Cada loja tem preços, estoque, dispositivos e numeração de senhas próprios.</p>
        </div>
      </div>
      <details className="card">
        <summary><b>Dados da empresa — {company.name}</b> <span className="muted">{company.details.taxId ? `CNPJ ${cnpj(company.details.taxId)}` : 'CNPJ não informado'}</span></summary>
        <p className="muted" style={{ fontSize: 13 }}>
          Só o proprietário altera. O CNPJ tem os dígitos conferidos, mas não é consultado na Receita Federal. O nome aparece nos totens e no painel.
        </p>
        <ActionForm action={updateBusiness}>
          <div className="field"><label htmlFor="co-name">Nome da empresa</label><input id="co-name" name="name" defaultValue={company.name} required minLength={2} maxLength={120} /></div>
          <BusinessFields id="co" d={company.details} />
          <Submit>Salvar empresa</Submit>
        </ActionForm>
      </details>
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
      {company.branches.map((b: any) => (
        <details className="card" key={b.id}>
          <summary><b>Dados da loja — {b.name}</b> <span className="muted">{b.details.city ? [b.details.city, b.details.state].filter(Boolean).join('/') : 'endereço não informado'}</span></summary>
          <p className="muted" style={{ fontSize: 13 }}>Só o proprietário altera. O código <code>{b.code}</code> não muda. Se a loja tiver CNPJ próprio, informe aqui.</p>
          <ActionForm action={updateBusiness}>
            <input type="hidden" name="id" value={b.id} />
            <div className="field"><label htmlFor={`br-${b.id}-name`}>Nome da loja</label><input id={`br-${b.id}-name`} name="name" defaultValue={b.name} required minLength={2} maxLength={120} /></div>
            <BusinessFields id={`br-${b.id}`} d={b.details} />
            <Submit>Salvar loja</Submit>
          </ActionForm>
        </details>
      ))}
      {branches.map(b => {
        const days = toPeriods(b.hours);
        return (
          <details className="card" key={b.id}>
            <summary><b>Horário de funcionamento — {b.name}</b> <span className="muted">{b.hours.length ? 'com horário definido' : 'sempre aberta'}</span></summary>
            <p className="muted" style={{ fontSize: 13 }}>
              Fora do horário, os totens desta loja não iniciam vendas. Quem já estava pedindo tem 10 minutos para finalizar. O caixa (PDV) não é limitado.
              Horários no fuso {b.timezone}.
            </p>
            {days.some(p => p.length > 2) && <p className="note">Há mais de dois períodos em algum dia (definidos pela API); salvar aqui mantém só os dois primeiros.</p>}
            <ActionForm action={updateBranchHours} className="">
              <input type="hidden" name="id" value={b.id} />
              <div className="field"><label htmlFor={`h-mode-${b.id}`}>Funcionamento</label>
                <select key={b.hours.length ? 'R' : 'A'} id={`h-mode-${b.id}`} name="mode" defaultValue={b.hours.length ? 'RESTRICTED' : 'ALWAYS'}>
                  <option value="ALWAYS">Sempre aberta</option>
                  <option value="RESTRICTED">Somente nos horários abaixo</option>
                </select>
              </div>
              <div className="table-scroll">
                <table style={{ marginTop: 8 }}>
                  <thead><tr><th>Dia</th><th>Das</th><th>Até</th><th>e das</th><th>Até</th></tr></thead>
                  <tbody>
                    {WEEKDAYS.map((label, day) => (
                      <tr key={day}>
                        <td>{label}</td>
                        {[0, 1].flatMap(n => {
                          const w = days[day]?.[n];
                          return [
                            <td key={`f${n}`}><input type="time" name={`from_${day}_${n}`} aria-label={`${label}, período ${n + 1}: início`} defaultValue={w ? clock(w.start) : ''} /></td>,
                            <td key={`t${n}`}><input type="time" name={`to_${day}_${n}`} aria-label={`${label}, período ${n + 1}: fim`} defaultValue={w ? clock(w.end) : ''} /></td>,
                          ];
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted" style={{ fontSize: 12.5 }}>Dia em branco = fechada. Se o fim for antes do início (18:00 até 02:00), o período continua no dia seguinte.</p>
              <Submit>Salvar horário</Submit>
            </ActionForm>
          </details>
        );
      })}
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
