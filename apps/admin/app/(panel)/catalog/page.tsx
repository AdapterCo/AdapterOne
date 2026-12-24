import Link from 'next/link';
import { ActionForm, Submit } from '@/components/ActionForm';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { adjustStock, createCategory, createProduct, setPrice, toggleFeatured, toggleProduct, updateCategory } from '../actions';

export default async function CatalogPage({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const [branches, categories, products] = await Promise.all([
    api<any[]>('GET', '/v1/admin/branches'),
    api<any[]>('GET', '/v1/admin/categories'),
    api<any[]>('GET', '/v1/admin/products'),
  ]);
  const { branch } = await searchParams;
  const b = branches.find(x => x.id === branch) ?? branches[0];
  const catName = new Map(categories.map(c => [c.id, c.name]));
  const hidden = new Set(categories.filter(c => !c.active).map(c => c.id));
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Catálogo</div>
          <h1>Produtos, preços e estoque</h1>
          <p>Preço e estoque são por loja. O dispositivo recebe um catálogo assinado; o servidor sempre recalcula o preço.</p>
        </div>
        {b && <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <Link href={`/catalog/import?branch=${b.id}`}>Importar planilha</Link>
          {/* Plain link: a file download, never prefetched. */}
          <a href={`/catalog/export?branch=${b.id}`} download>Exportar CSV</a>
        </div>}
        {branches.length > 1 && (
          <form method="get" className="inline">
            <div className="field"><label htmlFor="branch">Loja</label>
              <select id="branch" name="branch" defaultValue={b?.id}>{branches.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
            </div>
            <button type="submit" className="secondary">Ver</button>
          </form>
        )}
      </div>
      {!b && <p className="note">Crie uma loja antes de definir preços e estoque.</p>}
      <div className="card table-scroll">
        <table>
          <thead><tr><th>Produto</th><th>SKU / código</th><th className="num">Preço</th><th className="num">Disponível</th><th>Preço</th><th>Estoque</th><th>Destaque</th><th></th></tr></thead>
          <tbody>
            {products.flatMap(p => p.variants.map((v: any) => {
              const price = v.prices.find((x: any) => x.branchId === b?.id)?.amountMinor;
              const st = v.stock.find((x: any) => x.branchId === b?.id);
              return (
                <tr key={v.id} style={p.active && v.active ? undefined : { opacity: 0.55 }}>
                  <td>
                    <Link href={`/catalog/${p.id}`}><b>{p.name}</b></Link>{p.variants.length > 1 && ` · ${v.name}`}{!v.active && <span className="muted"> (variação desativada)</span>}{p.featured && <span title="Em destaque nos terminais"> ★</span>}
                    <div className="muted" style={{ fontSize: 12.5 }}>
                      {p.kind === 'COMBO' && <span className="badge" style={{ marginRight: 6 }}>Combo</span>}
                      {catName.get(p.categoryId)}{hidden.has(p.categoryId) && ' (categoria desativada)'}
                      {(p.allergens.length > 0 || p.mayContain.length > 0) && ' · alergênicos declarados'}
                      {!p.image && ' · sem foto'}
                      {p.nutrition && ' · tabela nutricional'}
                      {p.channels.length === 1 && (p.channels[0] === 'PDV' ? ' · só caixa' : ' · só totem')}
                      {p.availability.length > 0 && ' · horário restrito'}
                    </div>
                  </td>
                  <td><code>{v.sku}</code><div className="muted" style={{ fontSize: 12.5 }}>{v.barcode ?? '—'}</div></td>
                  <td className="num">{money(price)}</td>
                  <td className="num">{p.kind === 'COMBO' ? <span className="muted" style={{ fontSize: 12.5 }}>pelos itens</span> : st ? <>{st.onHand - st.reserved}<div className="muted" style={{ fontSize: 12 }}>{st.reserved} reserv.</div></> : '—'}</td>
                  <td>
                    {b && <ActionForm action={setPrice}>
                      <input type="hidden" name="branchId" value={b.id} /><input type="hidden" name="variantId" value={v.id} />
                      <input name="amount" aria-label={`Novo preço de ${p.variants.length > 1 ? `${p.name} · ${v.name}` : p.name}`} placeholder={price ? (price / 100).toFixed(2).replace('.', ',') : '0,00'} inputMode="decimal" style={{ width: 90 }} required />
                      <Submit className="secondary">Salvar</Submit>
                    </ActionForm>}
                  </td>
                  <td>
                    {b && p.kind !== 'COMBO' && <ActionForm action={adjustStock}>
                      <input type="hidden" name="branchId" value={b.id} /><input type="hidden" name="variantId" value={v.id} />
                      <input name="delta" aria-label={`Ajuste de estoque de ${p.variants.length > 1 ? `${p.name} · ${v.name}` : p.name}`} placeholder="+10 / -2" inputMode="numeric" style={{ width: 80 }} required />
                      <input name="reason" aria-label="Motivo" placeholder="Motivo" style={{ width: 120 }} maxLength={120} />
                      <Submit className="secondary">Ajustar</Submit>
                    </ActionForm>}
                  </td>
                  <td>
                    <ActionForm action={toggleFeatured}>
                      <input type="hidden" name="id" value={p.id} /><input type="hidden" name="version" value={p.version} />
                      <input type="hidden" name="featured" value={String(!p.featured)} />
                      <Submit className="secondary">{p.featured ? 'Tirar destaque' : '★ Destacar'}</Submit>
                    </ActionForm>
                  </td>
                  <td>
                    <ActionForm action={toggleProduct}>
                      <input type="hidden" name="id" value={p.id} /><input type="hidden" name="version" value={p.version} />
                      <input type="hidden" name="active" value={String(!p.active)} />
                      <Submit className={p.active ? 'danger' : 'secondary'}>{p.active ? 'Desativar' : 'Ativar'}</Submit>
                    </ActionForm>
                  </td>
                </tr>
              );
            }))}
            {products.length === 0 && <tr><td colSpan={8} className="empty">Nenhum produto cadastrado.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="grid grid-2" style={{ marginTop: 16 }}>
        <div className="card">
          <h2>Novo produto</h2>
          <ActionForm action={createProduct} className="">
            <div className="grid" style={{ gap: 10 }}>
              <div className="field"><label htmlFor="np-name">Nome</label><input id="np-name" name="name" required minLength={2} maxLength={80} /></div>
              <div className="field"><label htmlFor="np-kind">Tipo</label>
                <select id="np-kind" name="kind" defaultValue="STANDARD">
                  <option value="STANDARD">Produto</option>
                  <option value="COMBO">Combo (o cliente escolhe os itens)</option>
                </select></div>
              <div className="field"><label htmlFor="np-cat">Categoria</label>
                <select id="np-cat" name="categoryId" required>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
              <div className="field"><label htmlFor="np-sku">SKU</label><input id="np-sku" name="sku" required pattern="[A-Za-z0-9._\-]{2,40}" /></div>
              <div className="field"><label htmlFor="np-bar">Código de barras (opcional)</label><input id="np-bar" name="barcode" pattern="\d{8,14}" inputMode="numeric" /></div>
              <div className="field"><label htmlFor="np-desc">Descrição</label><input id="np-desc" name="description" maxLength={400} /></div>
              <Submit>Criar produto</Submit>
            </div>
          </ActionForm>
        </div>
        <div className="card">
          <h2>Nova categoria</h2>
          <ActionForm action={createCategory}>
            <div className="field"><label htmlFor="nc-name">Nome</label><input id="nc-name" name="name" required minLength={2} maxLength={60} /></div>
            <div className="field"><label htmlFor="nc-order">Ordem</label><input id="nc-order" name="sortOrder" type="number" min={0} max={10000} defaultValue={0} style={{ width: 90 }} /></div>
            <Submit>Criar</Submit>
          </ActionForm>
          <h3 style={{ marginTop: 18 }}>Categorias</h3>
          <p className="muted" style={{ fontSize: 13 }}>Aparecem nos terminais pela ordem, da menor para a maior. Desativar esconde todos os produtos da categoria, sem apagar nada.</p>
          {categories.map(c => (
            <div key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 8, opacity: c.active ? 1 : 0.6 }}>
              <ActionForm action={updateCategory}>
                <input type="hidden" name="id" value={c.id} />
                <input name="name" aria-label={`Nome da categoria ${c.name}`} defaultValue={c.name} required minLength={2} maxLength={60} style={{ width: 150 }} />
                <input name="sortOrder" aria-label={`Ordem da categoria ${c.name}`} type="number" min={0} max={10000} defaultValue={c.sortOrder} style={{ width: 80 }} />
                <Submit className="secondary">Salvar</Submit>
              </ActionForm>
              <ActionForm action={updateCategory} confirm={c.active ? `Desativar "${c.name}"? Os produtos dela deixam de ser vendidos.` : undefined}>
                <input type="hidden" name="id" value={c.id} /><input type="hidden" name="active" value={String(!c.active)} />
                <Submit className={c.active ? 'danger' : 'secondary'}>{c.active ? 'Desativar' : 'Ativar'}</Submit>
              </ActionForm>
            </div>
          ))}
          {categories.length === 0 && <p className="empty">Nenhuma categoria.</p>}
        </div>
      </div>
    </>
  );
}
