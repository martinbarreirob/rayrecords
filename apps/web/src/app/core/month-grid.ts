import { addDays, weekdayIndex } from '@rayrecords/shared';

/** A month as a calendar draws it: its weeks from Monday, and the day the keyboard moves to. */

export interface GridDay {
  date: string;
  /** Part of the month on screen (the others fill the first and last week). */
  inMonth: boolean;
}

/** The heads of the columns, from Monday. */
export const WEEKDAY_HEADS = [
  { short: 'L', long: 'lunes' },
  { short: 'M', long: 'martes' },
  { short: 'X', long: 'miércoles' },
  { short: 'J', long: 'jueves' },
  { short: 'V', long: 'viernes' },
  { short: 'S', long: 'sábado' },
  { short: 'D', long: 'domingo' },
] as const;

export const mondayOf = (date: string): string => addDays(date, -weekdayIndex(date));

/** `YYYY-MM` shifted by `delta` months. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

/** Monthly grid by weeks, starting on Monday; includes the days of the neighboring months. */
export function buildMonthGrid(month: string): GridDay[][] {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = `${month}-01`;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const offset = weekdayIndex(first);
  const start = addDays(first, -offset);
  const weeks = Math.ceil((offset + daysInMonth) / 7);

  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const date = addDays(start, w * 7 + d);
      return { date, inMonth: date.startsWith(month) };
    }),
  );
}

/** The day a key leads to: the arrows by day and week, Home and End to the ends of the week. */
export function arrowTarget(date: string, key: string): string | null {
  const weekday = weekdayIndex(date);
  const steps: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -7,
    ArrowDown: 7,
    Home: -weekday,
    End: 6 - weekday,
  };
  const step = steps[key];
  return step === undefined ? null : addDays(date, step);
}
