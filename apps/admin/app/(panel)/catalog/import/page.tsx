import Link from 'next/link';
import { CatalogImport } from '@/components/CatalogImport';
import { api } from '@/lib/api';

/** CAT-004: batch import with a mandatory preview. */
export default async function ImportPage({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const branches = await api<any[]>('GET', '/v1/admin/branches');
  const { branch } = await searchParams;
  const b = branches.find(x => x.id === branch) ?? branches[0];
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><Link href="/catalog">Catálogo</Link> · Importar</div>
          <h1>Importar planilha</h1>
          <p>Crie ou atualize vários itens de uma vez. Primeiro o arquivo é conferido; nada é gravado até você confirmar.</p>
        </div>
      </div>
      {b ? <CatalogImport branches={branches.map(x => ({ id: x.id, name: x.name }))} branchId={b.id} /> : <p className="note">Crie uma loja antes de importar.</p>}
      <div className="card" style={{ marginTop: 16 }}>
        <h2>Como montar o arquivo</h2>
        <ul style={{ paddingLeft: 18, lineHeight: 1.7 }}>
          <li><a href="/catalog/export?modelo=1" download>Baixe o modelo</a>{b && <> ou <a href={`/catalog/export?branch=${b.id}`} download>exporte o catálogo atual</a></>}, edite na planilha e salve como CSV.</li>
          <li>O <b>SKU</b> identifica o item: se já existe, é atualizado; se não existe, é criado. Item novo precisa de <b>nome</b> e <b>categoria</b>.</li>
          <li>Célula vazia mantém o valor atual. Colunas que você não vai mudar podem ser removidas, menos <b>sku</b>.</li>
          <li><b>preco</b> vale para a loja escolhida (ex.: 12,90). <b>ativo</b>: sim ou não. <b>estoque_inicial</b> só vale para item novo.</li>
          <li>Formate <b>codigo_barras</b> como texto, para a planilha não trocar os números por algo como 7,89E+12.</li>
          <li>Até 500 itens e 48 KB por arquivo. Combos, adicionais, alergênicos e horários continuam na página de cada produto.</li>
        </ul>
      </div>
    </>
  );
}
