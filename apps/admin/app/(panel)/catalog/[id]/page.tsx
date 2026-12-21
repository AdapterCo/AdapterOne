import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, Submit } from '@/components/ActionForm';
import { api } from '@/lib/api';
import { ALLERGENS, NUTRIENTS, WEEKDAYS, clock, decigrams } from '@/lib/format';
import { updateProductAvailability, updateProductInfo } from '../../actions';

/** KSEL-007/008: consumer information of one product, exactly as the establishment declares it. */
export default async function ProductInfoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const products = await api<any[]>('GET', '/v1/admin/products');
  const p = products.find(x => x.id === id);
  if (!p) notFound();
  const branches = await api<any[]>('GET', '/v1/admin/branches');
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
          <div className="eyebrow"><Link href="/catalog">Catálogo</Link> · Produto</div>
          <h1>{p.name}</h1>
          <p>
            Alergênicos e informação nutricional aparecem no totem exatamente como declarados aqui. Nada é calculado ou presumido:
            o que ficar em branco é exibido como “não informado”. A responsabilidade pelo conteúdo é do estabelecimento.
          </p>
        </div>
      </div>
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
              <select id="av-mode" name="mode" defaultValue={p.availability.length ? 'RESTRICTED' : 'ALWAYS'}>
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
                      <select id={`al_${code}`} name={`al_${code}`} defaultValue={state(code)}>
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
    </>
  );
}
