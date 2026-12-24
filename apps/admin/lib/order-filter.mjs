/** Order search filters, kept in the page address. Anything invalid is dropped here; the API validates again. */
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const STATUSES = ['AWAITING_PAYMENT', 'PAYMENT_PENDING', 'PAYMENT_UNKNOWN', 'PAID', 'CANCELLED'];

const isDate = v => DATE.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);

/** @param {Record<string, string | string[] | undefined>} q
 *  @returns {{ status: string, channel: string, from: string, to: string, number: string, before: string }} */
export function readFilter(q) {
  const s = k => (typeof q[k] === 'string' ? q[k].trim() : '');
  const keep = (v, ok) => (ok ? v : '');
  let from = keep(s('from'), isDate(s('from')));
  let to = keep(s('to'), isDate(s('to')));
  if (from && to && from > to) [from, to] = [to, from];
  return {
    status: keep(s('status'), STATUSES.includes(s('status'))), channel: keep(s('channel'), ['KIOSK', 'PDV'].includes(s('channel'))),
    from, to, number: keep(s('number'), /^[1-9]\d{0,8}$/.test(s('number'))), before: keep(s('before'), UUID.test(s('before'))),
  };
}

/** @param {Record<string, string>} f */
export function toQuery(f) {
  const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  return q ? '?' + q : '';
}

/** Today in the store's time zone, minus `back` days. @param {string} timeZone @param {number} back @param {Date} now */
export function storeDay(timeZone, back = 0, now = new Date()) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return new Date(Date.parse(today) - back * 86_400_000).toISOString().slice(0, 10);
}
