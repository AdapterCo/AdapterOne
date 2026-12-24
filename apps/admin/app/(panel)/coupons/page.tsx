import { ActionForm, Submit } from '@/components/ActionForm';
import { StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api';
import { branchScope } from '@/lib/branch';
import { money, percent, when } from '@/lib/format';
import { createCoupon, setCouponActive } from '../actions';

type Coupon = {
  id: string; code: string; description: string; kind: 'PERCENT' | 'FIXED'; percentBp: number | null; amountMinor: number | null;
  maxDiscountMinor: number | null; minSubtotalMinor: number; channels: ('KIOSK' | 'PDV')[]; branchId: string | null;
  startsAt: string | null; endsAt: string | null; maxUses: number | null; usesCount: number; active: boolean;
};

const CHANNEL: Record<string, string> = { KIOSK: 'Totem', PDV: 'Caixa' };

export default async function CouponsPage() {
  const { branches, branchId, query } = await branchScope();
  const [coupons] = await Promise.all([
    api<Coupon[]>('GET', `/v1/admin/coupons${query}`),
  ]);
  const branchName = new Map(branches.map(b => [b.id, b.name]));
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Ofertas</div>
          <h1>Cupons</h1>
          <p>O desconto é sempre calculado pela API no momento do pedido; o totem e o caixa só enviam o código. Um cupom por pedido.</p>
        </div>
      </div>

      <div className="card table-scroll">
        <table>
          <thead><tr><th>Código</th><th>Desconto</th><th>Regras</th><th>Validade</th><th>Usos</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {coupons.map(c => (
              <tr key={c.id}>
                <td><b>{c.code}</b>{c.description && <div className="muted" style={{ fontSize: 12 }}>{c.description}</div>}</td>
                <td>
                  {c.kind === 'PERCENT' ? percent(c.percentBp!) : money(c.amountMinor)}
                  {c.maxDiscountMinor !== null && <div className="muted" style={{ fontSize: 12 }}>até {money(c.maxDiscountMinor)}</div>}
                </td>
                <td style={{ fontSize: 13 }}>
                  {c.channels.map(ch => CHANNEL[ch]).join(' e ')}
                  <div className="muted">{c.branchId ? branchName.get(c.branchId) ?? 'Loja' : 'Todas as lojas'}</div>
                  {c.minSubtotalMinor > 0 && <div className="muted">pedido mínimo {money(c.minSubtotalMinor)}</div>}
                </td>
                <td style={{ fontSize: 13 }}>
                  {c.startsAt || c.endsAt ? <>{c.startsAt ? when(c.startsAt) : 'agora'} → {c.endsAt ? when(c.endsAt) : 'sem fim'}</> : <span className="muted">Sem prazo</span>}
                </td>
                <td>{c.usesCount}{c.maxUses !== null && <span className="muted"> / {c.maxUses}</span>}</td>
                <td><StatusBadge tone={c.active ? 'ok' : ''} label={c.active ? 'Ativo' : 'Desativado'} /></td>
                <td>
                  <ActionForm action={setCouponActive} confirm={c.active ? `Desativar ${c.code}? Novos pedidos não poderão usá-lo.` : undefined}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="active" value={String(!c.active)} />
                    <Submit className={c.active ? 'danger' : 'secondary'}>{c.active ? 'Desativar' : 'Reativar'}</Submit>
                  </ActionForm>
                </td>
              </tr>
            ))}
            {coupons.length === 0 && <tr><td colSpan={7} className="empty">Nenhum cupom cadastrado.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Novo cupom</h2>
        <ActionForm action={createCoupon} className="">
          <div className="grid grid-2" style={{ gap: 10 }}>
            <div className="field"><label htmlFor="cp-code">Código</label>
              <input id="cp-code" name="code" required minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9_\-]{2,31}" style={{ textTransform: 'uppercase' }} /></div>
            <div className="field"><label htmlFor="cp-desc">Descrição (aparece para o cliente)</label>
              <input id="cp-desc" name="description" maxLength={120} /></div>
            <div className="field"><label htmlFor="cp-kind">Tipo</label>
              <select id="cp-kind" name="kind" defaultValue="PERCENT"><option value="PERCENT">Percentual (%)</option><option value="FIXED">Valor fixo (R$)</option></select></div>
            <div className="field"><label htmlFor="cp-value">Desconto (ex.: 10 para 10% ou 5,00 para R$ 5,00)</label>
              <input id="cp-value" name="value" required inputMode="decimal" /></div>
            <div className="field"><label htmlFor="cp-cap">Desconto máximo em R$ (só percentual, opcional)</label>
              <input id="cp-cap" name="maxDiscount" inputMode="decimal" /></div>
            <div className="field"><label htmlFor="cp-min">Pedido mínimo em R$ (opcional)</label>
              <input id="cp-min" name="minSubtotal" inputMode="decimal" /></div>
            <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Canais</legend>
              <label style={{ marginRight: 14 }}><input type="checkbox" name="channels" value="KIOSK" defaultChecked /> Totem</label>
              <label><input type="checkbox" name="channels" value="PDV" defaultChecked /> Caixa</label>
            </fieldset>
            <div className="field"><label htmlFor="cp-branch">Loja</label>
              <select key={branchId} id="cp-branch" name="branchId" defaultValue={branchId}><option value="">Todas as lojas</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
            <div className="field"><label htmlFor="cp-start">Início (horário de Brasília, opcional)</label>
              <input id="cp-start" name="startsAt" type="datetime-local" /></div>
            <div className="field"><label htmlFor="cp-end">Fim (horário de Brasília, opcional)</label>
              <input id="cp-end" name="endsAt" type="datetime-local" /></div>
            <div className="field"><label htmlFor="cp-uses">Limite total de usos (opcional)</label>
              <input id="cp-uses" name="maxUses" type="number" min={1} max={1000000} /></div>
          </div>
          <div style={{ marginTop: 12 }}><Submit>Criar cupom</Submit></div>
        </ActionForm>
        <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
          Percentuais são arredondados para baixo no centavo. Um cupom nunca zera o pedido. Pedidos cancelados ou expirados devolvem o uso.
        </p>
      </div>
    </>
  );
}
