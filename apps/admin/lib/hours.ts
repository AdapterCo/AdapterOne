/** MORG-002: the API stores [start, end) windows per weekday; the panel edits periods that may pass midnight. */
export interface Window { weekday: number; startMinute: number; endMinute: number }
export interface Period { start: number; end: number }

/** end <= start means the period goes on into the next day; an end of 00:00 is the end of the same day. */
export function toWindows(byDay: Period[][]): Window[] {
  return byDay.flatMap((periods, weekday) => periods.flatMap(({ start, end }) => {
    if (end > start) return [{ weekday, startMinute: start, endMinute: end }];
    const first = { weekday, startMinute: start, endMinute: 1440 };
    return end === 0 ? [first] : [first, { weekday: (weekday + 1) % 7, startMinute: 0, endMinute: end }];
  }));
}

/** Inverse of toWindows: a window from 00:00 joins the previous day's period that ends at midnight. */
export function toPeriods(ws: Window[]): Period[][] {
  const days: Window[][] = Array.from({ length: 7 }, (_, d) => ws.filter(w => w.weekday === d).sort((a, b) => a.startMinute - b.startMinute));
  // Joined only when the result reads as "passes midnight" (its end comes before its start).
  const tail = (d: number) => {
    const last = days[d]!.at(-1), next = days[(d + 1) % 7]![0];
    return last?.endMinute === 1440 && last.startMinute > 0 && next?.startMinute === 0 && next.endMinute <= last.startMinute ? next : undefined;
  };
  return days.map((list, d) => {
    const joined = tail((d + 6) % 7);
    return list.filter(w => w !== joined).map(w => ({ start: w.startMinute, end: w === list.at(-1) && tail(d) ? tail(d)!.endMinute : w.endMinute }));
  });
}
