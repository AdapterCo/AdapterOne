const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

/** Money is always integer minor units (centavos) end to end; formatting happens only here. */
export const money = (minor: number | null | undefined) => (typeof minor === 'number' ? brl.format(minor / 100) : '—');
export const when = (iso: string | null | undefined, timeZone?: string) => {
  if (!iso) return '—';
  return (timeZone ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone }) : dt).format(new Date(iso));
};
/** "2026-12-24" → "24/12/2026", with no time zone involved. */
export const day = (d: string) => d.split('-').reverse().join('/');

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

/** KSEL-008 allergen codes (closed list, same as the API contract) and their Portuguese labels. */
export const ALLERGENS: [string, string][] = [
  ['GLUTEN', 'Glúten'], ['LACTOSE', 'Lactose'], ['WHEAT', 'Trigo'], ['RYE', 'Centeio'], ['BARLEY', 'Cevada'], ['OATS', 'Aveia'],
  ['CRUSTACEANS', 'Crustáceos'], ['EGGS', 'Ovos'], ['FISH', 'Peixes'], ['PEANUTS', 'Amendoim'], ['SOY', 'Soja'], ['MILK', 'Leite'],
  ['ALMONDS', 'Amêndoa'], ['HAZELNUTS', 'Avelã'], ['CASHEWS', 'Castanha-de-caju'], ['BRAZIL_NUTS', 'Castanha-do-pará'],
  ['MACADAMIAS', 'Macadâmia'], ['WALNUTS', 'Nozes'], ['PECANS', 'Pecã'], ['PISTACHIOS', 'Pistache'], ['PINE_NUTS', 'Pinoli'],
  ['CHESTNUTS', 'Castanhas'], ['NATURAL_LATEX', 'Látex natural'],
];

/** KSEL-007 nutrients: API key, label, unit (g values travel as decigrams). */
export const NUTRIENTS: [string, string, 'kcal' | 'g' | 'mg'][] = [
  ['energyKcal', 'Valor energético', 'kcal'], ['carbohydratesDg', 'Carboidratos', 'g'], ['totalSugarsDg', 'Açúcares totais', 'g'],
  ['addedSugarsDg', 'Açúcares adicionados', 'g'], ['proteinsDg', 'Proteínas', 'g'], ['totalFatDg', 'Gorduras totais', 'g'],
  ['saturatedFatDg', 'Gorduras saturadas', 'g'], ['transFatDg', 'Gorduras trans', 'g'], ['fiberDg', 'Fibras alimentares', 'g'],
  ['sodiumMg', 'Sódio', 'mg'],
];

/** "12,5" → 125 decigrams; integers for kcal/mg. Strings only, no floats. null = invalid. */
export function parseNutrient(input: string, unit: 'kcal' | 'g' | 'mg'): number | null {
  const s = input.trim().replace(/\s/g, '');
  if (unit !== 'g') return /^\d{1,5}$/.test(s) && Number(s) <= (unit === 'kcal' ? 9999 : 99999) ? Number(s) : null;
  if (!/^\d{1,4}([.,]\d)?$/.test(s)) return null;
  const [int = '0', frac = '0'] = s.split(/[.,]/);
  return Number(int) * 10 + Number(frac);
}

/** 125 → "12,5" (inverse of parseNutrient for g). */
export const decigrams = (dg: number) => (dg % 10 === 0 ? String(dg / 10) : `${Math.floor(dg / 10)},${dg % 10}`);

/** CAT-011: weekdays in API order (0 = Sunday). */
export const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

/** "HH:MM" → minute of day; "00:00" as an end means 24:00 (1440). null = invalid. */
export function parseClock(v: string, isEnd = false): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(v.trim());
  if (!m) return null;
  const minute = Number(m[1]) * 60 + Number(m[2]);
  return isEnd && minute === 0 ? 1440 : minute;
}

/** Minute of day → "HH:MM" for <input type="time"> (1440 → "00:00"). */
export const clock = (minute: number) =>
  minute >= 1440 ? '00:00' : `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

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
export const METHOD: Record<string, string> = { PIX: 'Pix', DEBIT: 'Débito', CREDIT: 'Crédito' };
export const CHANNEL: Record<string, string> = { KIOSK: 'One Kiosk', PDV: 'One POS' };
export const ROLE: Record<string, string> = { OWNER: 'Proprietário', MANAGER: 'Gerente', SUPERVISOR: 'Supervisor' };

export function Badge({ map, value }: { map: Record<string, [string, string]>; value: string }) {
  const [label, tone] = map[value] ?? [value, ''];
  return <StatusBadge label={label} tone={tone} />;
}
import { StatusBadge } from '@/components/StatusBadge';

export const STATES = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];
export const cnpj = (v: string | null | undefined) => (v ?? '').replace(/^(..)(...)(...)(....)(..)$/, '$1.$2.$3/$4-$5');
export const phone = (v: string | null | undefined) => (v ?? '').replace(/^(\d\d)(\d{4,5})(\d{4})$/, '($1) $2-$3');
export const postalCode = (v: string | null | undefined) => (v ?? '').replace(/^(\d{5})(\d{3})$/, '$1-$2');
