import {
  MAX_RANGE_DAYS,
  addDays,
  daysBetween,
  monthEndOf,
  monthOf,
  toMinutes,
  type PublicBookingPage,
} from '@rayrecords/shared';
import {
  dayInWeek,
  dayTitle,
  durationLabel,
  relativeDayWord,
  shortDayLabel,
} from '../../core/day-labels';
import { servicePrice } from '../../core/format';

/** What the booking page works out by itself: pure, with no clock nor requests. */

/** The days in sight at once. */
export const STRIP_DAYS = 6;
/** The afternoon starts here, after lunch. */
const AFTERNOON = 15 * 60;

/** The days of a month that can be booked. */
export function monthRange(month: string, from: string, to: string): { from: string; to: string } {
  const first = `${month}-01`;
  const last = monthEndOf(first);
  return { from: first > from ? first : from, to: last < to ? last : to };
}

/** Where the stretch of `size` days that `date` is in starts, laid one after another since `from`. */
function stretchStart(date: string, from: string, size: number): string {
  // `daysBetween` counts both ends.
  const past = daysBetween(from, date) - 1;
  return addDays(from, past - (past % size));
}

/** The first day of the strip that `date` is in: they are turned whole. */
export function stripStart(date: string, from: string): string {
  return stretchStart(date, from, STRIP_DAYS);
}

/** The days asked for at once to know the times of `date`: as many as the API gives. */
export function askedDays(date: string, from: string, to: string): { from: string; to: string } {
  const start = stretchStart(date, from, MAX_RANGE_DAYS);
  const end = addDays(start, MAX_RANGE_DAYS - 1);
  return { from: start, to: end < to ? end : to };
}

export function stripDays(start: string): string[] {
  return Array.from({ length: STRIP_DAYS }, (_, i) => addDays(start, i));
}

export interface TimesPart {
  title: string;
  icon: 'sun' | 'sunset-2';
  times: readonly string[];
}

/** The times of a day in its morning and its afternoon, without the one that has none. */
export function timesByPart(times: readonly string[]): TimesPart[] {
  const morning = times.filter((time) => toMinutes(time) < AFTERNOON);
  const afternoon = times.filter((time) => toMinutes(time) >= AFTERNOON);
  return [
    { title: 'Por la mañana', icon: 'sun' as const, times: morning },
    { title: 'Por la tarde', icon: 'sunset-2' as const, times: afternoon },
  ].filter((part) => part.times.length > 0);
}

/** «Hoy», «Mañana», «Jueves 7» or, in another month, «Vie 5 mar», with its time: what the card at the foot has room for. */
export function shortWhen(date: string, time: string, today: string): string {
  const day = monthOf(date) === monthOf(today) ? dayInWeek(date) : shortDayLabel(date);
  return `${relativeDayWord(date, today) || day} a las ${time}`;
}

/** «Hoy, miércoles 30 de diciembre», or only the day when it is further away. */
export function fullDay(date: string, today: string): string {
  const word = relativeDayWord(date, today);
  const title = dayTitle(date);
  return word ? `${word}, ${title.toLowerCase()}` : title;
}

/** «45 min · 12,00 €». */
export function serviceDetail(
  service: Pick<PublicBookingPage['services'][number], 'minutes' | 'priceCents' | 'fromPrice'>,
): string {
  return [durationLabel(service.minutes), servicePrice(service)].filter(Boolean).join(' · ');
}
