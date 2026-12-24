import { ActionForm, Submit } from '@/components/ActionForm';
import { StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api';
import { branchScope } from '@/lib/branch';
import { money, when } from '@/lib/format';
import { cancelPromotion, createPromotion } from '../actions';

type Promotion = {
  id: string; branchId: string; variantId: string; amountMinor: number; label: string; startsAt: string; endsAt: string;
  cancelledAt: string | null; regularPriceMinor: number | null; status: 'SCHEDULED' | 'ACTIVE' | 'ENDED' | 'CANCELLED';
  hours?: { weekday: number; startMinute: number; endMinute: number }[];
  inHoursNow?: boolean;
};

const DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const clock = (m: number) => m >= 1440 ? '24:00' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** PRICE-007: "Seg, Qua 17:00–19:00 · Sáb 12:00–15:00" (windows grouped by identical time range). */
function hoursText(ws: NonNullable<Promotion['hours']>) {
  const byRange = new Map<string, number[]>();
  for (const w of ws) {
    const k = `${clock(w.startMinute)}–${clock(w.endMinute)}`;
    byRange.set(k, [...(byRange.get(k) ?? []), w.weekday]);
  }
  return [...byRange].map(([range, days]) => `${days.map(x => DAYS[x]).join(', ')} ${range}`).join(' · ');
}

const STATUS: Record<Promotion['status'], [string, string]> = {
  ACTIVE: ['ok', 'Em vigor'], SCHEDULED: ['warn', 'Agendada'], ENDED: ['', 'Encerrada'], CANCELLED: ['', 'Cancelada'],
};

export default async function PromotionsPage() {
  const { branches, branchId, query } = await branchScope();
  const [promotions, products] = await Promise.all([
    api<Promotion[]>('GET', `/v1/admin/promotions${query}`),
    api<any[]>('GET', '/v1/admin/products'),
  ]);
  const branchName = new Map(branches.map(b => [b.id, b.name]));
  const variants: { id: string; label: string; prices: { branchId: string; amountMinor: number }[] }[] = products.flatMap(p => p.variants.map((v: any) => ({
    id: v.id as string,
    label: p.variants.length > 1 ? `${p.name} · ${v.name}` : (p.name as string),
    prices: v.prices as { branchId: string; amountMinor: number }[],
  })));
  const variantName = new Map(variants.map(v => [v.id, v.label]));
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Ofertas</div>
          <h1>Promoções</h1>
          <p>
            Preço promocional de um item numa loja, por período. A API cobra o preço promocional só enquanto ele estiver em vigor
            e nunca acima do preço normal. O totem mostra o preço riscado e o filtro “Promoções”.
          </p>
        </div>
      </div>

      <div className="card table-scroll">
        <table>
          <thead><tr><th>Item</th><th>Loja</th><th className="num">De</th><th className="num">Por</th><th>Período</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {promotions.map(p => {
              // PRICE-007: inside the period but outside its happy hour → not charged right now.
              const [tone, label] = p.status === 'ACTIVE' && p.inHoursNow === false ? ['warn', 'Fora do horário'] : STATUS[p.status];
              const live = p.status === 'ACTIVE' || p.status === 'SCHEDULED';
              return (
                <tr key={p.id}>
                  <td><b>{variantName.get(p.variantId) ?? 'Item'}</b>{p.label && <div className="muted" style={{ fontSize: 12 }}>{p.label}</div>}</td>
                  <td>{branchName.get(p.branchId) ?? 'Loja'}</td>
                  <td className="num muted">{money(p.regularPriceMinor)}</td>
                  <td className="num"><b>{money(p.amountMinor)}</b></td>
                  <td style={{ fontSize: 13 }}>
                    {when(p.startsAt)} → {when(p.cancelledAt ?? p.endsAt)}
                    {p.hours && p.hours.length > 0 && <div className="muted" style={{ fontSize: 12 }}>Happy hour: {hoursText(p.hours)}</div>}
                  </td>
                  <td><StatusBadge tone={tone} label={label} /></td>
                  <td>
                    {live && (
                      <ActionForm action={cancelPromotion} confirm={`Encerrar a promoção de ${variantName.get(p.variantId) ?? 'item'} agora? Pedidos já feitos mantêm o preço.`}>
                        <input type="hidden" name="id" value={p.id} />
                        <Submit className="danger">Encerrar</Submit>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              );
            })}
            {promotions.length === 0 && <tr><td colSpan={7} className="empty">Nenhuma promoção nos últimos 30 dias.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Nova promoção</h2>
        {branches.length === 0 ? <p className="note">Crie uma loja e defina preços antes.</p> : (
          <ActionForm action={createPromotion} className="">
            <div className="grid grid-2" style={{ gap: 10 }}>
              <div className="field"><label htmlFor="pr-branch">Loja</label>
                <select key={branchId} id="pr-branch" name="branchId" defaultValue={branchId || undefined} required>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
              <div className="field"><label htmlFor="pr-variant">Item (preço normal por loja)</label>
                <select id="pr-variant" name="variantId" required>
                  {variants.map(v => (
                    <option key={v.id} value={v.id}>
                      {v.label}{v.prices.length > 0 ? ` — ${v.prices.map(x => `${branchName.get(x.branchId) ?? 'Loja'}: ${money(x.amountMinor)}`).join(', ')}` : ' — sem preço'}
                    </option>
                  ))}
                </select></div>
              <div className="field"><label htmlFor="pr-price">Preço promocional em R$</label>
                <input id="pr-price" name="price" required inputMode="decimal" placeholder="19,90" /></div>
              <div className="field"><label htmlFor="pr-label">Chamada no totem (opcional)</label>
                <input id="pr-label" name="label" maxLength={40} placeholder="Promoção" /></div>
              <div className="field"><label htmlFor="pr-start">Início (horário de Brasília)</label>
                <input id="pr-start" name="startsAt" type="datetime-local" required /></div>
              <div className="field"><label htmlFor="pr-end">Fim (horário de Brasília)</label>
                <input id="pr-end" name="endsAt" type="datetime-local" required /></div>
            </div>
            <fieldset style={{ border: '1px solid var(--line, #e3e6ea)', borderRadius: 8, padding: '10px 12px', marginTop: 12 }}>
              <legend style={{ fontSize: 13, padding: '0 4px' }}>Happy hour (opcional)</legend>
              <p className="muted" style={{ fontSize: 12.5, margin: '0 0 8px' }}>
                Para valer só em alguns dias e horários dentro do período, marque os dias e o horário (no fuso da loja). Sem dias marcados, vale o período inteiro.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
                {DAYS.map((label, day) => (
                  <label key={day} style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 13 }}>
                    <input type="checkbox" name={`hh_day_${day}`} /> {label}
                  </label>
                ))}
              </div>
              <div className="grid grid-2" style={{ gap: 10, marginTop: 8 }}>
                <div className="field"><label htmlFor="pr-hh-from">Das</label>
                  <input id="pr-hh-from" name="hh_from" type="time" /></div>
                <div className="field"><label htmlFor="pr-hh-to">Até</label>
                  <input id="pr-hh-to" name="hh_to" type="time" /></div>
              </div>
            </fieldset>
            <div style={{ marginTop: 12 }}><Submit>Criar promoção</Submit></div>
          </ActionForm>
        )}
        <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
          Precisa ficar abaixo do preço normal da loja e não pode coincidir com outra promoção do mesmo item na mesma loja.
          Para mudar uma promoção, encerre e crie outra: o histórico fica registrado. Cupons se aplicam sobre o preço promocional.
        </p>
      </div>
    </>
  );
}
