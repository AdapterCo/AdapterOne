const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

/** Money is always integer minor units (centavos) end to end; formatting happens only here. */
export const money = (minor: number | null | undefined) => (typeof minor === 'number' ? brl.format(minor / 100) : '—');
export const when = (iso: string | null | undefined) => (iso ? dt.format(new Date(iso)) : '—');

/** Parses "22,90" / "22.90" / "22" (reais) into integer centavos. */
export function parseMoney(input: string): number | null {
  const s = input.trim().replace(/\s|R\$/g, '');
  if (!/^\d{1,7}([.,]\d{1,2})?$/.test(s)) return null;
  const [int = '0', frac = ''] = s.split(/[.,]/);
  return Number(int) * 100 + Number(frac.padEnd(2, '0'));
}

/** Parses "10" / "12,5" / "7.25" (percent) into integer basis points (1000 = 10%) without floating point. */
export function parsePercentBp(input: string): number | null {
  const s = input.trim().replace(/\s|%/g, '');
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(s)) return null;
  const [int = '0', frac = ''] = s.split(/[.,]/);
  const bp = Number(int) * 100 + Number(frac.padEnd(2, '0'));
  return bp >= 1 && bp <= 10_000 ? bp : null;
}

/** "10,5%" from basis points. */
export const percent = (bp: number) => `${(bp / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

export const ORDER_STATUS: Record<string, [string, string]> = {
  AWAITING_PAYMENT: ['Aguardando pagamento', 'info'],
  PAYMENT_PENDING: ['Pagamento em andamento', 'warn'],
  PAYMENT_UNKNOWN: ['Pagamento incerto', 'bad'],
  PAID: ['Pago', 'ok'],
  CANCELLED: ['Cancelado', ''],
  REFUND_PENDING: ['Estorno pendente', 'warn'],
  REFUNDED: ['Estornado', ''],
};
export const PAYMENT_STATUS: Record<string, [string, string]> = {
  CREATED: ['Criado', ''], PENDING: ['Pendente', 'warn'], AUTHORIZED: ['Autorizado', 'warn'],
  CONFIRMATION_PENDING: ['Confirmação pendente', 'warn'], CONFIRMED: ['Confirmado', 'ok'], DECLINED: ['Recusado', ''],
  CANCELLED: ['Cancelado', ''], UNKNOWN: ['Desconhecido', 'bad'], REVERSAL_PENDING: ['Estorno pendente', 'warn'], REVERSED: ['Estornado', ''],
};
export const ROLE: Record<string, string> = { OWNER: 'Proprietário', MANAGER: 'Gerente', SUPERVISOR: 'Supervisor' };

export function Badge({ map, value }: { map: Record<string, [string, string]>; value: string }) {
  const [label, tone] = map[value] ?? [value, ''];
  return <StatusBadge label={label} tone={tone} />;
}
import { StatusBadge } from '@/components/StatusBadge';

