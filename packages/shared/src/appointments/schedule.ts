import type { AppointmentSettings, ScheduleException, TimeRange } from '../schemas/appointments';
import { addDays, type DateOnly } from '../dates';
import { toMinutes } from '../restaurant/time';
import { weekdayIndex } from './availability';

/**
 * Changing the hours from a day of the agenda. An exception can cover several days and two never
 * cover the same one, so changing a day first cuts it out of the one it is in.
 */

type Exceptions = readonly ScheduleException[];
type Hours = Pick<AppointmentSettings, 'week' | 'exceptions'>;

export const sameRanges = (a: readonly TimeRange[], b: readonly TimeRange[]): boolean =>
  a.length === b.length && a.every((r, i) => r.start === b[i]!.start && r.end === b[i]!.end);

const byDate = (a: ScheduleException, b: ScheduleException) => (a.from < b.from ? -1 : 1);

/** The exceptions without the days `from`–`to`: one that goes past them keeps its other days. */
export function clearDays(exceptions: Exceptions, from: DateOnly, to: DateOnly) {
  return exceptions.flatMap((e): ScheduleException[] => {
    if (e.to < from || to < e.from) return [e];
    return [
      ...(e.from < from ? [{ ...e, to: addDays(from, -1) }] : []),
      ...(to < e.to ? [{ ...e, from: addDays(to, 1) }] : []),
    ];
  });
}

/** Gives the days `from`–`to` hours of their own, or none. */
export function setDays(
  exceptions: Exceptions,
  days: { from: DateOnly; to: DateOnly; ranges?: TimeRange[]; label?: string },
): ScheduleException[] {
  const { from, to, ranges = [], label = '' } = days;
  return [...clearDays(exceptions, from, to), { from, to, ranges, label }].sort(byDate);
}

/** The hours of one day only; the usual ones of its weekday need no exception. */
export function setDay(hours: Hours, date: DateOnly, ranges: TimeRange[]): ScheduleException[] {
  return sameRanges(ranges, hours.week[weekdayIndex(date)] ?? [])
    ? clearDays(hours.exceptions, date, date)
    : setDays(hours.exceptions, { from: date, to: date, ranges });
}

/** The usual hours of the weekday of `date`, which stops being different itself. */
export function setWeekday(hours: Hours, date: DateOnly, ranges: TimeRange[]): Hours {
  const weekday = weekdayIndex(date);
  return {
    week: hours.week.map((day, i) => (i === weekday ? ranges : day)),
    exceptions: clearDays(hours.exceptions, date, date),
  };
}

export function openMinutes(ranges: readonly TimeRange[]): number {
  return ranges.reduce((sum, r) => sum + Math.max(0, toMinutes(r.end) - toMinutes(r.start)), 0);
}
