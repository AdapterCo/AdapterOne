import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, Submit } from '@/components/ActionForm';
import { ProductPhoto } from '@/components/ProductPhoto';
import { api } from '@/lib/api';
import { ALLERGENS, NUTRIENTS, WEEKDAYS, clock, decigrams, money, percent } from '@/lib/format';
import { createModifier, createModifierGroup, createMultibuyOffer, createQuantityDiscount, createVariant, disableMultibuyOffer, disableQuantityDiscount, setModifierActive, updateProductAvailability, updateProductDetails, updateProductInfo, updateRelatedProducts, updateVariant } from '../../actions';

const groupRule = (min: number, max: number) =>
  min === 1 && max === 1 ? 'escolha única obrigatória' : min === 0 ? `opcional, até ${max}` : min === max ? `escolha ${min}` : `escolha de ${min} a ${max}`;

/** KSEL-007/008: consumer information of one product, exactly as the establishment declares it. */
export default async function ProductInfoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const products = await api<any[]>('GET', '/v1/admin/products');
  const p = products.find(x => x.id === id);
  if (!p) notFound();
  const [categories, branches, modifiers, tiers, offers] = await Promise.all([
    api<any[]>('GET', '/v1/admin/categories'),
    api<any[]>('GET', '/v1/admin/branches'),
    api<any[]>('GET', `/v1/admin/products/${encodeURIComponent(id)}/modifiers`),
    api<any[]>('GET', `/v1/admin/products/${encodeURIComponent(id)}/quantity-discounts`),
    api<any[]>('GET', `/v1/admin/products/${encodeURIComponent(id)}/multibuy-offers`),
  ]);
  const activeTiers = tiers.filter(t => t.active);
  // KSEL-006: items a combo option can point at (variants of active regular products).
  const isCombo = p.kind === 'COMBO';
  const components = products.filter(x => x.kind !== 'COMBO' && x.active)
    .flatMap(x => x.variants.filter((v: any) => v.active).map((v: any) => ({ id: v.id as string, label: v.name === x.name ? x.name : `${x.name} — ${v.name}` })))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  const componentName = new Map(components.map(c => [c.id, c.label]));
  // KUI-008: an already chosen product stays listed even if it was deactivated later.
  const suggestible = products.filter(x => x.id !== p.id && (x.active || p.relatedProductIds.includes(x.id)));
  const activeOffer = offers.find(o => o.active);
  const zones = [...new Set(branches.map(b => b.timezone as string))];
  const byDay = new Map<number, { startMinute: number; endMinute: number }[]>();
  for (const w of p.availability) byDay.set(w.weekday, [...(byDay.get(w.weekday) ?? []), w]);
  const multiPeriod = [...byDay.values()].some(l => l.length > 1);
  const state = (code: string) => (p.allergens.includes(code) ? 'CONTAINS' : p.mayContain.includes(code) ? 'MAY_CONTAIN' : '');
  const shown = (key: string, unit: string) => {
    const v = p.nutrition?.[key];
    return v == null ? '' : unit === 'g' ? decigrams(v) : String(v);
  };
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><Link href="/catalog">Catálogo</Link> · {isCombo ? 'Combo' : 'Produto'}</div>
          <h1>{p.name}</h1>
          <p>
            Alergênicos e informação nutricional aparecem no totem exatamente como declarados aqui. Nada é calculado ou presumido:
            o que ficar em branco é exibido como “não informado”. A responsabilidade pelo conteúdo é do estabelecimento.
          </p>
        </div>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Dados do produto</h2>
        <ActionForm action={updateProductDetails}>
          <input type="hidden" name="id" value={p.id} /><input type="hidden" name="version" value={p.version} />
          <div className="field"><label htmlFor="pd-name">Nome</label><input id="pd-name" name="name" defaultValue={p.name} required minLength={2} maxLength={80} /></div>
          <div className="field"><label htmlFor="pd-cat">Categoria</label>
            <select key={p.categoryId} id="pd-cat" name="categoryId" defaultValue={p.categoryId}>
              {categories.map(c => <option key={c.id} value={c.id}>{c.name}{c.active ? '' : ' (desativada)'}</option>)}
            </select></div>
          <div className="field" style={{ flex: '1 1 260px' }}><label htmlFor="pd-desc">Descrição</label><input id="pd-desc" name="description" defaultValue={p.description} maxLength={400} /></div>
          <Submit>Salvar dados</Submit>
        </ActionForm>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Variações</h2>
        <p className="muted" style={{ fontSize: 13 }}>
          Tamanhos, sabores ou cores, cada um com SKU, preço e estoque próprios. Com mais de uma, o terminal mostra “{p.name} · nome da variação”.
          O SKU não muda, porque identifica o item nas planilhas. Preço e estoque ficam no <Link href="/catalog">Catálogo</Link>.
        </p>
        {p.variants.map((v: any) => (
          <div key={v.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap', marginTop: 10, opacity: v.active ? 1 : 0.6 }}>
            <ActionForm action={updateVariant}>
              <input type="hidden" name="id" value={v.id} /><input type="hidden" name="productId" value={p.id} />
              <div className="field"><label htmlFor={'va-n-' + v.id}>Nome (SKU <code>{v.sku}</code>)</label>
                <input id={'va-n-' + v.id} name="name" defaultValue={v.name} required maxLength={80} /></div>
              <div className="field"><label htmlFor={'va-b-' + v.id}>Código de barras</label>
                <input id={'va-b-' + v.id} name="barcode" defaultValue={v.barcode ?? ''} pattern="\d{8,14}" title="8 a 14 números" inputMode="numeric" /></div>
              <Submit className="secondary">Salvar variação</Submit>
            </ActionForm>
            {(p.variants.length > 1 || !v.active) && (
              <ActionForm action={updateVariant}>
                <input type="hidden" name="id" value={v.id} /><input type="hidden" name="productId" value={p.id} />
                <input type="hidden" name="active" value={String(!v.active)} />
                <Submit className={v.active ? 'danger' : 'secondary'}>{v.active ? 'Desativar' : 'Ativar'}</Submit>
              </ActionForm>
            )}
          </div>
        ))}
        {p.variants.length < 30 && (
          <>
            <h3 style={{ marginTop: 18 }}>Nova variação</h3>
            {p.variants.length === 1 && p.variants[0].name === p.name && (
              <p className="note">A variação atual tem o nome do produto. Antes de criar outra, dê a ela um nome próprio, como “Pequeno” ou “Lata 350 ml”.</p>
            )}
            <ActionForm action={createVariant}>
              <input type="hidden" name="productId" value={p.id} />
              <div className="field"><label htmlFor="nv-name">Nome</label><input id="nv-name" name="name" required maxLength={80} placeholder="Ex.: Grande" /></div>
              <div className="field"><label htmlFor="nv-sku">SKU</label><input id="nv-sku" name="sku" required pattern="[A-Za-z0-9._\-]{2,40}" /></div>
              <div className="field"><label htmlFor="nv-bar">Código de barras (opcional)</label><input id="nv-bar" name="barcode" pattern="\d{8,14}" title="8 a 14 números" inputMode="numeric" /></div>
              <Submit>Criar variação</Submit>
            </ActionForm>
          </>
        )}
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Sugerir junto</h2>
        <p className="muted" style={{ fontSize: 13 }}>
          Quando este produto está no pedido, o totem oferece até quatro outros, uma única vez, antes de finalizar. Vale também para combos.
          O totem não oferece o que já está no pedido, esgotado ou fora do horário. O caixa não mostra sugestões.
        </p>
        <ActionForm action={updateRelatedProducts}>
          <input type="hidden" name="id" value={p.id} /><input type="hidden" name="version" value={p.version} />
          {[0, 1, 2, 3].map(n => (
            <div className="field" key={n}><label htmlFor={'rel-' + n}>{n + 1}ª sugestão</label>
              <select key={p.relatedProductIds[n] ?? ''} id={'rel-' + n} name={'related_' + n} defaultValue={p.relatedProductIds[n] ?? ''}>
                <option value="">Nenhuma</option>
                {suggestible.map(x => <option key={x.id} value={x.id}>{x.name}{x.active ? '' : ' (desativado)'}</option>)}
              </select></div>
          ))}
          <Submit>Salvar sugestões</Submit>
        </ActionForm>
      </div>
      <ProductPhoto id={p.id} name={p.name} sha256={p.image?.sha256 ?? null} />
      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Disponibilidade</h2>
        <p className="muted" style={{ fontSize: 13 }}>
          Onde e quando o produto pode ser vendido. O servidor recusa pedidos fora disso mesmo que um terminal mostre o produto.
          Horários no fuso da loja ({zones.join(', ') || 'America/Sao_Paulo'}). A disponibilidade por loja continua sendo definida pelo preço da loja.
        </p>
        {multiPeriod && <p className="note">Este produto tem mais de um período em algum dia (definido pela API); salvar aqui mantém só o primeiro de cada dia.</p>}
        <ActionForm action={updateProductAvailability} className="">
          <input type="hidden" name="id" value={p.id} />
          <input type="hidden" name="version" value={p.version} />
          <div className="inline" style={{ gap: 16, flexWrap: 'wrap' }}>
            <label><input type="checkbox" name="ch_KIOSK" defaultChecked={p.channels.includes('KIOSK')} /> Totem (autoatendimento)</label>
            <label><input type="checkbox" name="ch_PDV" defaultChecked={p.channels.includes('PDV')} /> Caixa (PDV)</label>
            <div className="field"><label htmlFor="av-mode">Horário</label>
              <select key={p.availability.length ? 'R' : 'A'} id="av-mode" name="mode" defaultValue={p.availability.length ? 'RESTRICTED' : 'ALWAYS'}>
                <option value="ALWAYS">Sempre disponível</option>
                <option value="RESTRICTED">Somente nos horários abaixo</option>
              </select>
            </div>
          </div>
          <table style={{ marginTop: 8 }}>
            <thead><tr><th>Dia</th><th>Das</th><th>Até</th></tr></thead>
            <tbody>
              {WEEKDAYS.map((label, day) => {
                const w = byDay.get(day)?.[0];
                return (
                  <tr key={day}>
                    <td>{label}</td>
                    <td><input type="time" name={`from_${day}`} aria-label={`${label}: início`} defaultValue={w ? clock(w.startMinute) : ''} /></td>
                    <td><input type="time" name={`to_${day}`} aria-label={`${label}: fim`} defaultValue={w ? clock(w.endMinute) : ''} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted" style={{ fontSize: 12.5 }}>Dia em branco = não vende nesse dia. “Até 00:00” = até o fim do dia.</p>
          <Submit>Salvar disponibilidade</Submit>
        </ActionForm>
      </div>
      <ActionForm action={updateProductInfo} className="">
        <input type="hidden" name="id" value={p.id} />
        <input type="hidden" name="version" value={p.version} />
        <div className="grid grid-2">
          <div className="card">
            <h2>Alergênicos</h2>
            <p className="muted" style={{ fontSize: 13 }}>“Contém” para ingrediente presente; “Pode conter” para risco de contaminação cruzada.</p>
            <table>
              <thead><tr><th>Alergênico</th><th>Declaração</th></tr></thead>
              <tbody>
                {ALLERGENS.map(([code, label]) => (
                  <tr key={code}>
                    <td><label htmlFor={`al_${code}`}>{label}</label></td>
                    <td>
                      <select key={state(code)} id={`al_${code}`} name={`al_${code}`} defaultValue={state(code)}>
                        <option value="">Não declarado</option>
                        <option value="CONTAINS">Contém</option>
                        <option value="MAY_CONTAIN">Pode conter</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card">
            <h2>Informação nutricional</h2>
            <p className="muted" style={{ fontSize: 13 }}>Valores por porção. Gramas aceitam uma casa decimal (ex.: 12,5). Deixe tudo em branco para não exibir a tabela.</p>
            <div className="field"><label htmlFor="portion">Porção</label>
              <input id="portion" name="portion" maxLength={60} placeholder="Ex.: 1 unidade (180 g)" defaultValue={p.nutrition?.portion ?? ''} />
            </div>
            <div className="grid" style={{ gap: 8, marginTop: 8 }}>
              {NUTRIENTS.map(([key, label, unit]) => (
                <div className="field" key={key}>
                  <label htmlFor={key}>{label} ({unit})</label>
                  <input id={key} name={key} inputMode={unit === 'g' ? 'decimal' : 'numeric'} defaultValue={shown(key, unit)} style={{ width: 140 }} />
                </div>
              ))}
            </div>
          </div>
        </div>
        <div style={{ marginTop: 16 }}><Submit>Salvar informações</Submit></div>
      </ActionForm>
      <div className="card" style={{ marginTop: 16 }}>
        <h2>Desconto por quantidade</h2>
        <p className="muted" style={{ fontSize: 13 }}>
          Faixas progressivas: vale a maior faixa atingida somando as unidades do produto no pedido (todas as variações).
          O desconto incide sobre o preço base, sem adicionais, e não se soma a uma promoção: o item em promoção fica só com
          a promoção. Cupons são aplicados depois. Vale em todas as lojas e canais; o servidor calcula, o terminal só exibe.
        </p>
        {activeTiers.length > 0 ? (
          <table>
            <thead><tr><th>A partir de</th><th>Desconto</th><th></th></tr></thead>
            <tbody>
              {activeTiers.map(t => (
                <tr key={t.id}>
                  <td>{t.minQuantity} unidades</td>
                  <td>{percent(t.percentBp)}</td>
                  <td>
                    <ActionForm action={disableQuantityDiscount} className="">
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="productId" value={p.id} />
                      <Submit className="danger">Desativar</Submit>
                    </ActionForm>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="note">Sem desconto por quantidade.</p>}
        {activeOffer && <p className="note">Este produto tem a oferta "leve {activeOffer.buyQuantity}, pague {activeOffer.payQuantity}"; desative-a para usar faixas.</p>}
        {activeTiers.length < 5 && !activeOffer && (
          <ActionForm action={createQuantityDiscount} className="">
            <input type="hidden" name="productId" value={p.id} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 10 }}>
              <div className="field" style={{ margin: 0, width: 150 }}><label htmlFor="qd-min">A partir de (unidades)</label>
                <input id="qd-min" name="minQuantity" type="number" min={2} max={99} required /></div>
              <div className="field" style={{ margin: 0, width: 150 }}><label htmlFor="qd-pct">Desconto (%)</label>
                <input id="qd-pct" name="percent" inputMode="decimal" placeholder="10" required /></div>
              <Submit>Adicionar faixa</Submit>
            </div>
          </ActionForm>
        )}
        <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>Até 5 faixas, de 2 a 99 unidades e até 90%. Uma quantidade maior precisa de um desconto maior.</p>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h2>Leve X, pague Y</h2>
        <p className="muted" style={{ fontSize: 13 }}>
          A cada X unidades do produto no pedido (somando as variações), X − Y saem de graça; as grátis são sempre as de menor
          preço, e os adicionais continuam cobrados. Itens em promoção não entram na conta. Não se combina com desconto por
          quantidade no mesmo produto. Cupons são aplicados depois. O servidor calcula; o terminal só exibe.
        </p>
        {activeOffer ? (
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <b>Leve {activeOffer.buyQuantity}, pague {activeOffer.payQuantity}</b>
            <span className="muted" style={{ fontSize: 12.5 }}>desde {new Date(activeOffer.createdAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</span>
            <ActionForm action={disableMultibuyOffer} className="">
              <input type="hidden" name="id" value={activeOffer.id} />
              <input type="hidden" name="productId" value={p.id} />
              <Submit className="danger">Desativar</Submit>
            </ActionForm>
          </div>
        ) : activeTiers.length > 0 ? (
          <p className="note">Este produto tem desconto por quantidade ativo; desative as faixas para criar esta oferta.</p>
        ) : (
          <ActionForm action={createMultibuyOffer} className="">
            <input type="hidden" name="productId" value={p.id} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div className="field" style={{ margin: 0, width: 120 }}><label htmlFor="mb-buy">Leve (unidades)</label>
                <input id="mb-buy" name="buyQuantity" type="number" min={2} max={20} placeholder="3" required /></div>
              <div className="field" style={{ margin: 0, width: 120 }}><label htmlFor="mb-pay">Pague (unidades)</label>
                <input id="mb-pay" name="payQuantity" type="number" min={1} max={19} placeholder="2" required /></div>
              <Submit>Criar oferta</Submit>
            </div>
          </ActionForm>
        )}
        <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>De 2 a 20 unidades; uma oferta ativa por produto.</p>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h2>{isCombo ? 'Itens do combo' : 'Adicionais e ingredientes'}</h2>
        {isCombo && <p className="muted" style={{ fontSize: 13 }}>
          Crie um grupo obrigatório para cada escolha (ex.: “Lanche”, “Bebida”, mínimo e máximo 1) e ligue cada opção a um item
          do cardápio. O combo é cobrado pelo preço dele na loja, mais o acréscimo da opção (ex.: batata grande + R$ 3,00).
          O estoque é baixado dos itens escolhidos; o combo não tem estoque próprio e aparece esgotado quando um grupo obrigatório
          fica sem itens disponíveis.
        </p>}
        <p className="muted" style={{ fontSize: 13 }}>
          Grupos de escolha mostrados no totem ao adicionar o produto: adicionais com acréscimo, ingredientes para retirar (R$ 0,00)
          ou uma escolha obrigatória como o ponto da carne. O servidor confere as regras e cobra os acréscimos; pedidos já feitos
          guardam o que foi escolhido. Grupos e opções não são apagados: desative para tirar do totem.
        </p>
        {modifiers.map(g => (
          <div key={g.id} style={{ borderTop: '1px solid var(--line, #e2e8e1)', paddingTop: 10, marginTop: 10, opacity: g.active ? 1 : 0.6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <b>{g.name}</b>
              <span className="muted" style={{ fontSize: 13 }}>{groupRule(g.minSelect, g.maxSelect)}{g.active ? '' : ' · desativado'}</span>
              <ActionForm action={setModifierActive} className="">
                <input type="hidden" name="kind" value="group" />
                <input type="hidden" name="id" value={g.id} />
                <input type="hidden" name="productId" value={p.id} />
                <input type="hidden" name="active" value={String(!g.active)} />
                <Submit className={g.active ? 'secondary' : ''}>{g.active ? 'Desativar grupo' : 'Reativar grupo'}</Submit>
              </ActionForm>
            </div>
            <ul style={{ margin: '6px 0 8px', paddingLeft: 18 }}>
              {g.options.map((o: any) => (
                <li key={o.id} style={{ opacity: o.active ? 1 : 0.6, display: 'flex', gap: 10, alignItems: 'center', marginBottom: 4 }}>
                  <span>{o.name}</span>
                  {o.componentVariantId && <span className="badge">item: {componentName.get(o.componentVariantId) ?? 'inativo'}</span>}
                  <span className="muted">{o.priceMinor > 0 ? '+ ' + money(o.priceMinor) : 'sem acréscimo'}{o.active ? '' : ' · desativada'}</span>
                  <ActionForm action={setModifierActive} className="">
                    <input type="hidden" name="kind" value="option" />
                    <input type="hidden" name="id" value={o.id} />
                    <input type="hidden" name="productId" value={p.id} />
                    <input type="hidden" name="active" value={String(!o.active)} />
                    <Submit className="secondary">{o.active ? 'Desativar' : 'Reativar'}</Submit>
                  </ActionForm>
                </li>
              ))}
              {g.options.length === 0 && <li className="muted">Sem opções: o grupo só aparece no totem com pelo menos uma opção ativa.</li>}
            </ul>
            {g.active && (
              <ActionForm action={createModifier} className="">
                <input type="hidden" name="groupId" value={g.id} />
                <input type="hidden" name="productId" value={p.id} />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <div className="field" style={{ margin: 0 }}><label htmlFor={'mo-n-' + g.id}>Nova opção</label>
                    <input id={'mo-n-' + g.id} name="name" required maxLength={40} placeholder="Ex.: Bacon, Sem cebola" /></div>
                  {isCombo && <div className="field" style={{ margin: 0 }}><label htmlFor={'mo-c-' + g.id}>Item do cardápio</label>
                    <select id={'mo-c-' + g.id} name="componentVariantId" defaultValue="">
                      <option value="">Nenhum (só uma escolha)</option>
                      {components.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                    </select></div>}
                  <div className="field" style={{ margin: 0, width: 140 }}><label htmlFor={'mo-p-' + g.id}>Acréscimo em R$</label>
                    <input id={'mo-p-' + g.id} name="price" inputMode="decimal" placeholder="0,00" /></div>
                  <Submit>Adicionar opção</Submit>
                </div>
              </ActionForm>
            )}
          </div>
        ))}
        {modifiers.length === 0 && <p className="note">Nenhum grupo. O produto vai direto para o carrinho.</p>}
        <h3 style={{ marginTop: 16 }}>Novo grupo</h3>
        <ActionForm action={createModifierGroup} className="">
          <input type="hidden" name="productId" value={p.id} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="field" style={{ margin: 0 }}><label htmlFor="mg-name">Nome</label>
              <input id="mg-name" name="name" required maxLength={40} placeholder="Ex.: Adicionais, Retirar" /></div>
            <div className="field" style={{ margin: 0, width: 110 }}><label htmlFor="mg-min">Mínimo</label>
              <input id="mg-min" name="minSelect" type="number" min={0} max={10} defaultValue={0} required /></div>
            <div className="field" style={{ margin: 0, width: 110 }}><label htmlFor="mg-max">Máximo</label>
              <input id="mg-max" name="maxSelect" type="number" min={1} max={10} defaultValue={1} required /></div>
            <div className="field" style={{ margin: 0, width: 110 }}><label htmlFor="mg-sort">Ordem</label>
              <input id="mg-sort" name="sortOrder" type="number" min={0} max={1000} defaultValue={modifiers.length} /></div>
            <Submit>Criar grupo</Submit>
          </div>
        </ActionForm>
        <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>Mínimo 1 torna a escolha obrigatória. Mínimo e máximo 1 vira escolha única no totem.</p>
      </div>
    </>
  );
}
