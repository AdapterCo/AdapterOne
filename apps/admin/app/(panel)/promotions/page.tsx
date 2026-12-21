import { ActionForm, Submit } from '@/components/ActionForm';
import { StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api';
import { money, when } from '@/lib/format';
import { cancelPromotion, createPromotion } from '../actions';

type Promotion = {
  id: string; branchId: string; variantId: string; amountMinor: number; label: string; startsAt: string; endsAt: string;
  cancelledAt: string | null; regularPriceMinor: number | null; status: 'SCHEDULED' | 'ACTIVE' | 'ENDED' | 'CANCELLED';
};

const STATUS: Record<Promotion['status'], [string, string]> = {
  ACTIVE: ['ok', 'Em vigor'], SCHEDULED: ['warn', 'Agendada'], ENDED: ['', 'Encerrada'], CANCELLED: ['', 'Cancelada'],
};

export default async function PromotionsPage() {
  const [promotions, branches, products] = await Promise.all([
    api<Promotion[]>('GET', '/v1/admin/promotions'),
    api<{ id: string; name: string }[]>('GET', '/v1/admin/branches'),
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
              const [tone, label] = STATUS[p.status];
              const live = p.status === 'ACTIVE' || p.status === 'SCHEDULED';
              return (
                <tr key={p.id}>
                  <td><b>{variantName.get(p.variantId) ?? 'Item'}</b>{p.label && <div className="muted" style={{ fontSize: 12 }}>{p.label}</div>}</td>
                  <td>{branchName.get(p.branchId) ?? 'Loja'}</td>
                  <td className="num muted">{money(p.regularPriceMinor)}</td>
                  <td className="num"><b>{money(p.amountMinor)}</b></td>
                  <td style={{ fontSize: 13 }}>{when(p.startsAt)} → {when(p.cancelledAt ?? p.endsAt)}</td>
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
                <select id="pr-branch" name="branchId" required>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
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
