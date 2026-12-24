import { ActionForm, Submit } from '@/components/ActionForm';
import { StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api';
import { branchScope } from '@/lib/branch';
import { money, when } from '@/lib/format';
import { cancelPriceChange, createPriceChange } from '../actions';

type PriceChange = {
  id: string; branchId: string; variantId: string; amountMinor: number; effectiveAt: string;
  status: 'PENDING' | 'APPLIED' | 'CANCELLED'; previousMinor: number | null; currentPriceMinor: number | null;
  appliedAt: string | null; cancelledAt: string | null;
};

const STATUS: Record<PriceChange['status'], [string, string]> = {
  PENDING: ['warn', 'Agendada'], APPLIED: ['ok', 'Aplicada'], CANCELLED: ['', 'Cancelada'],
};

export default async function PriceChangesPage() {
  const { branches, branchId, query } = await branchScope();
  const [changes, products] = await Promise.all([
    api<PriceChange[]>('GET', `/v1/admin/price-changes${query}`),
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
          <div className="eyebrow">Preços</div>
          <h1>Preços agendados</h1>
          <p>
            Troca do preço normal de um item numa loja a partir de uma data e hora. A API aplica a mudança no horário marcado,
            antes de calcular qualquer pedido, e os terminais recebem o novo catálogo na sincronização seguinte.
          </p>
        </div>
      </div>

      <div className="card table-scroll">
        <table>
          <thead><tr><th>Item</th><th>Loja</th><th className="num">De</th><th className="num">Para</th><th>A partir de</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {changes.map(c => {
              const [tone, label] = STATUS[c.status];
              // Before it applies, "De" is the current price; after, the price it replaced.
              const from = c.status === 'APPLIED' ? c.previousMinor : c.currentPriceMinor;
              return (
                <tr key={c.id}>
                  <td><b>{variantName.get(c.variantId) ?? 'Item'}</b></td>
                  <td>{branchName.get(c.branchId) ?? 'Loja'}</td>
                  <td className="num muted">{money(from)}</td>
                  <td className="num"><b>{money(c.amountMinor)}</b></td>
                  <td style={{ fontSize: 13 }}>
                    {when(c.effectiveAt)}
                    {c.appliedAt && <div className="muted" style={{ fontSize: 12 }}>aplicada {when(c.appliedAt)}</div>}
                  </td>
                  <td><StatusBadge tone={tone} label={label} /></td>
                  <td>
                    {c.status === 'PENDING' && (
                      <ActionForm action={cancelPriceChange} confirm={`Cancelar a mudança de preço de ${variantName.get(c.variantId) ?? 'item'}? O preço atual continua valendo.`}>
                        <input type="hidden" name="id" value={c.id} />
                        <Submit className="danger">Cancelar</Submit>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              );
            })}
            {changes.length === 0 && <tr><td colSpan={7} className="empty">Nenhuma mudança agendada ou recente.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Agendar mudança de preço</h2>
        {branches.length === 0 ? <p className="note">Crie uma loja e defina preços antes.</p> : (
          <ActionForm action={createPriceChange} className="">
            <div className="grid grid-2" style={{ gap: 10 }}>
              <div className="field"><label htmlFor="pc-branch">Loja</label>
                <select key={branchId} id="pc-branch" name="branchId" defaultValue={branchId || undefined} required>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
              <div className="field"><label htmlFor="pc-variant">Item (preço atual por loja)</label>
                <select id="pc-variant" name="variantId" required>
                  {variants.map(v => (
                    <option key={v.id} value={v.id}>
                      {v.label}{v.prices.length > 0 ? ` — ${v.prices.map(x => `${branchName.get(x.branchId) ?? 'Loja'}: ${money(x.amountMinor)}`).join(', ')}` : ' — sem preço'}
                    </option>
                  ))}
                </select></div>
              <div className="field"><label htmlFor="pc-price">Novo preço em R$</label>
                <input id="pc-price" name="price" required inputMode="decimal" placeholder="24,90" /></div>
              <div className="field"><label htmlFor="pc-at">A partir de (horário de Brasília)</label>
                <input id="pc-at" name="effectiveAt" type="datetime-local" required /></div>
            </div>
            <div style={{ marginTop: 12 }}><Submit>Agendar</Submit></div>
          </ActionForm>
        )}
        <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
          O item precisa já ter preço na loja. A data precisa ser futura, até 366 dias. Pedidos já feitos mantêm o preço deles.
          Uma troca feita no Catálogo depois da mudança agendada vale por cima dela. Promoções continuam valendo enquanto
          estiverem abaixo do novo preço normal.
        </p>
      </div>
    </>
  );
}
