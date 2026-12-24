import type { AvailabilityWindow } from '@adapter/contracts';

/** A customer who was already ordering when the store closed may still finish the order. */
export const CLOSING_GRACE_MINUTES = 10;

const inside = (ws: AvailabilityWindow[], weekday: number, minute: number) =>
  ws.some(w => w.weekday === weekday && minute >= w.startMinute && minute < w.endMinute);

/** MORG-002: no windows = always open. Weekday and minute are the branch's local time. */
export const isOpen = (ws: AvailabilityWindow[], weekday: number, minute: number) => ws.length === 0 || inside(ws, weekday, minute);

export function acceptsOrders(ws: AvailabilityWindow[], weekday: number, minute: number) {
  if (isOpen(ws, weekday, minute)) return true;
  const before = minute - CLOSING_GRACE_MINUTES;
  return before >= 0 ? inside(ws, weekday, before) : inside(ws, (weekday + 6) % 7, before + 1440);
}

/** The next time the store opens, counted from a moment when it is closed. */
export function nextOpening(ws: AvailabilityWindow[], weekday: number, minute: number) {
  for (let daysAhead = 0; daysAhead <= 7; daysAhead++) {
    const day = (weekday + daysAhead) % 7;
    const starts = ws.filter(w => w.weekday === day && (daysAhead > 0 || w.startMinute > minute)).map(w => w.startMinute);
    if (starts.length) return { daysAhead, weekday: day, startMinute: Math.min(...starts) };
  }
  return null;
}
