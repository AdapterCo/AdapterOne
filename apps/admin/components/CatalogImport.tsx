'use client';
import Link from 'next/link';
import { useActionState } from 'react';
import { importCatalogAction, type ImportState } from '@/app/import-actions';
import { Submit } from '@/components/ActionForm';

const COLUMN: Record<string, string> = {
  sku: 'SKU', nome: 'nome', categoria: 'categoria', descricao: 'descrição', codigo_barras: 'código de barras', preco: 'preço', ativo: 'ativo', estoque_inicial: 'estoque inicial',
};
const INVALID: Record<string, string> = {
  sku: 'use de 2 a 40 letras sem acento, números, ponto, hífen ou sublinhado', nome: 'use de 2 a 80 caracteres', categoria: 'use de 2 a 60 caracteres',
  descricao: 'use até 400 caracteres', codigo_barras: 'use de 8 a 14 dígitos; se aparecer algo como 7,89E+12, formate a coluna como texto na planilha',
  preco: 'use o formato 12,90, de 0,01 a 100.000,00', ativo: 'use sim ou não', estoque_inicial: 'use um número inteiro de 0 a 100000',
};
interface Issue { line: number; column: string | null; code: string; value: string | null }

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const n = (v: number, one: string, many: string) => `${v} ${v === 1 ? one : many}`;

function explain(i: Issue) {
  const col = i.column ? COLUMN[i.column] ?? i.column : '';
  switch (i.code) {
    case 'MALFORMED_CSV': return 'Arquivo com aspas abertas ou fora do lugar. Salve novamente como CSV.';
    case 'EMPTY_FILE': return 'O arquivo não tem itens.';
    case 'UNKNOWN_COLUMN': return `Coluna desconhecida: “${i.value}”. Use os nomes do modelo.`;
    case 'DUPLICATE_COLUMN': return `A coluna “${i.value}” aparece mais de uma vez.`;
    case 'MISSING_COLUMN': return `Falta a coluna “${i.value}”.`;
    case 'TOO_MANY_ROWS': return `O arquivo tem ${i.value} itens; o máximo é 500 por arquivo.`;
    case 'TOO_MANY_CELLS': return 'A linha tem mais células que o cabeçalho.';
    case 'REQUIRED': return `Falta ${col}${i.column === 'sku' ? '' : ' (obrigatório em item novo)'}.`;
    case 'INVALID': return `Valor inválido em ${col}${i.value ? ` (“${i.value}”)` : ''}. ${cap(INVALID[i.column ?? ''] ?? '')}.`;
    case 'DUPLICATE_IN_FILE': return `${cap(col)} repetido no arquivo: “${i.value}”.`;
    case 'BARCODE_IN_USE': return `Código de barras já usado pelo item ${i.value}.`;
    case 'SHARED_PRODUCT': return `Este produto tem várias variações: altere ${col} pelo painel, não pela planilha.`;
    case 'CATALOG_LIMIT': return `O catálogo passaria do limite de ${i.value} produtos.`;
    case 'NO_PRICE': return 'Item novo sem preço: não será vendido até ter um preço.';
    case 'STOCK_IGNORED': return 'O item já existe: o estoque inicial será ignorado. Ajuste o estoque pelo Catálogo.';
    default: return i.code;
  }
}

const brl = (v: number | null) => (v === null ? '—' : (v / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));

function Issues({ title, items, total }: { title: string; items: Issue[]; total: number }) {
  if (!items.length) return null;
  return (
    <>
      <h3>{title} ({total})</h3>
      <div className="table-scroll" style={{ maxHeight: 320, overflowY: 'auto' }}>
        <table>
          <thead><tr><th>Linha</th><th>Problema</th></tr></thead>
          <tbody>{items.map((i, k) => <tr key={k}><td>{i.line}</td><td>{explain(i)}</td></tr>)}</tbody>
        </table>
      </div>
      {total > items.length && <p className="muted">Mostrando os primeiros {items.length}.</p>}
    </>
  );
}

export function CatalogImport({ branches, branchId }: { branches: { id: string; name: string }[]; branchId: string }) {
  const [state, action] = useActionState<ImportState, FormData>(importCatalogAction, { step: 'pick' });
  const error = 'error' in state && state.error && <div className="msg err" role="alert">{state.error}</div>;
  if (state.step === 'done') {
    const r = state.report;
    return (
      <div className="card">
        <div className="msg ok" role="status">
          Importação concluída: {n(r.created, 'criado', 'criados')}, {n(r.updated, 'alterado', 'alterados')}, {r.unchanged} sem mudança. Os terminais recebem no próximo catálogo.
        </div>
        <form action={action} style={{ display: 'flex', gap: 14, alignItems: 'center', marginTop: 12 }}>
          <Link href="/catalog">Ver catálogo</Link>
          <input type="hidden" name="intent" value="restart" /><Submit className="secondary">Importar outro arquivo</Submit>
        </form>
      </div>
    );
  }
  if (state.step === 'review') {
    const r = state.report;
    const changes = r.changes.filter((c: any) => c.action !== 'UNCHANGED');
    return (
      <div className="card">
        <h2>Conferência: {state.fileName}</h2>
        <p>
          Loja <b>{branches.find(b => b.id === state.branchId)?.name}</b> · {n(r.totalRows, 'item', 'itens')} no arquivo: <b>{n(r.created, 'novo', 'novos')}</b>,{' '}
          <b>{n(r.updated, 'alterado', 'alterados')}</b>, {r.unchanged} sem mudança{r.errorCount > 0 && <>, <b>{n(r.errorCount, 'problema', 'problemas')}</b></>}. Nada foi gravado ainda.
        </p>
        {r.newCategories.length > 0 && <p className="note">Categorias que serão criadas: {r.newCategories.join(', ')}. Confira se não é erro de digitação.</p>}
        {error}
        {r.errorCount > 0 && <div className="msg err" role="alert">Corrija os problemas e envie o arquivo de novo. Nenhum item é importado enquanto houver problema.</div>}
        <Issues title="Problemas" items={r.errors} total={r.errorCount} />
        <Issues title="Avisos" items={r.warnings} total={r.warnings.length} />
        {changes.length > 0 && (
          <>
            <h3>Mudanças ({changes.length})</h3>
            <div className="table-scroll" style={{ maxHeight: 420, overflowY: 'auto' }}>
              <table>
                <thead><tr><th>Linha</th><th>Item</th><th>O que muda</th><th className="num">Preço atual</th><th className="num">Preço novo</th></tr></thead>
                <tbody>{changes.map((c: any) => (
                  <tr key={c.line}>
                    <td>{c.line}</td><td>{c.name}<div className="muted" style={{ fontSize: 12 }}><code>{c.sku}</code></div></td>
                    <td>{c.action === 'CREATE' ? <span className="badge ok">Novo</span> : c.fields.map((f: string) => COLUMN[f] ?? f).join(', ')}</td>
                    <td className="num">{brl(c.previousPriceMinor)}</td><td className="num">{brl(c.priceMinor)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </>
        )}
        <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
          {r.errorCount === 0 && changes.length > 0 && <form action={action}><input type="hidden" name="intent" value="apply" /><Submit>{`Importar ${n(changes.length, 'item', 'itens')}`}</Submit></form>}
          <form action={action}><input type="hidden" name="intent" value="restart" /><Submit className="secondary">Escolher outro arquivo</Submit></form>
        </div>
      </div>
    );
  }
  return (
    <div className="card">
      <form action={action}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="field" style={{ margin: 0 }}><label htmlFor="im-branch">Loja dos preços</label>
            <select id="im-branch" name="branchId" defaultValue={branchId}>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
          <div className="field" style={{ margin: 0 }}><label htmlFor="im-file">Arquivo CSV</label>
            <input id="im-file" name="file" type="file" accept=".csv,text/csv" required /></div>
          <Submit>Conferir arquivo</Submit>
        </div>
      </form>
      {error}
    </div>
  );
}
