import { addDays, type DateOnly } from '@rayrecords/shared';

/** The days a dashboard looks at: the period, which ends today, and as many right before it. */
export interface Span {
  from: DateOnly;
  to: DateOnly;
  previousFrom: DateOnly;
  days: number;
}

export function spanOf(days: number, today: DateOnly): Span {
  const from = addDays(today, -(days - 1));
  return { from, to: today, previousFrom: addDays(from, -days), days };
}

/** Where a day falls: in the period, in the one before it, or in neither. */
export function partOf(span: Span, date: DateOnly): 'period' | 'previous' | null {
  if (date > span.to || date < span.previousFrom) return null;
  return date < span.from ? 'previous' : 'period';
}

/**
 * Adds figures up over a span: each day of the period, the whole of it and the one before. `keys`
 * are the figures, all of them zero to begin with.
 */
export function tally<K extends string>(span: Span, keys: readonly K[]) {
  type Figures = Record<K, number>;
  const zero = () => Object.fromEntries(keys.map((key) => [key, 0])) as Figures;
  const byDay = new Map<DateOnly, Figures>();
  for (let offset = 0; offset < span.days; offset++) byDay.set(addDays(span.from, offset), zero());
  const totals = zero();
  const previous = zero();
  return {
    totals,
    previous,
    today: byDay.get(span.to)!,
    days: () => [...byDay].map(([date, figures]) => ({ date, ...figures })),
    add(date: DateOnly, figures: Partial<Figures>): void {
      const part = partOf(span, date);
      if (!part) return;
      for (const sum of part === 'previous' ? [previous] : [totals, byDay.get(date)!]) {
        for (const key of keys) sum[key] += figures[key] ?? 0;
      }
    },
  };
}

const INCOME = ['totalCents', 'tickets', 'visits'] as const;

/** What came in, where every service adds its part. */
export const incomeTally = (span: Span) => tally(span, INCOME);
export type IncomeTally = ReturnType<typeof incomeTally>;
