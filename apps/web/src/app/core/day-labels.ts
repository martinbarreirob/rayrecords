import {
  MONTH_NAMES,
  WEEKDAY_LABELS,
  addDays,
  toMinutes,
  weekdayIndex,
  type TimeRange,
} from '@rayrecords/shared';
import { countLabel } from './format';

/** How days, hours and lengths are written. Pure, so any screen builds its labels from here. */

const MONTHS_SHORT = MONTH_NAMES.map((m) => (m === 'septiembre' ? 'sept' : m.slice(0, 3)));

export interface DayParts {
  weekday: string;
  /** «Jue». */
  weekdayShort: string;
  day: number;
  month: string;
  monthShort: string;
  year: number;
}

export function dayParts(date: string): DayParts {
  const [year, m, day] = date.split('-').map(Number) as [number, number, number];
  const weekday = WEEKDAY_LABELS[weekdayIndex(date)]!;
  return {
    weekday: weekday.toLowerCase(),
    weekdayShort: weekday.slice(0, 3),
    day,
    month: MONTH_NAMES[m - 1]!,
    monthShort: MONTHS_SHORT[m - 1]!,
    year,
  };
}

/** «Jue 10 dic»: the label of a date button. */
export function shortDayLabel(date: string): string {
  const { weekdayShort, day, monthShort } = dayParts(date);
  return `${weekdayShort} ${day} ${monthShort}`;
}

/** «Jue 10»: a day of the week on screen, whose month is already said. */
export function weekDayLabel(date: string): string {
  const { weekdayShort, day } = dayParts(date);
  return `${weekdayShort} ${day}`;
}

/** «Jueves 7», for a day whose month is already on screen. */
export function dayInWeek(date: string): string {
  const { weekday, day } = dayParts(date);
  return `${capital(weekday)} ${day}`;
}

/** «jueves 10 de diciembre de 2026»: what a day of a calendar reads aloud. */
export function longDayLabel(date: string): string {
  const { weekday, day, month, year } = dayParts(date);
  return `${weekday} ${day} de ${month} de ${year}`;
}

/** «Jueves 7 de enero». */
export function dayTitle(date: string): string {
  const { weekday, day, month } = dayParts(date);
  return `${capital(weekday)} ${day} de ${month}`;
}

/** «Hoy», «Mañana», «Ayer» or nothing. */
export function relativeDayWord(date: string, today: string): string {
  if (date === today) return 'Hoy';
  if (date === addDays(today, 1)) return 'Mañana';
  if (date === addDays(today, -1)) return 'Ayer';
  return '';
}

/** «diciembre 2026» for a `YYYY-MM` month. */
export function monthTitle(month: string): string {
  const { month: name, year } = dayParts(`${month}-01`);
  return `${name} ${year}`;
}

/** «4 – 10 ene», «28 dic – 3 ene». */
export function weekLabel(days: readonly string[]): string {
  const a = dayParts(days[0]!);
  const b = dayParts(days.at(-1)!);
  const first = a.monthShort === b.monthShort ? a.day : `${a.day} ${a.monthShort}`;
  return `${first} – ${b.day} ${b.monthShort}`;
}

/** «Del 2 al 15 de agosto», «Del 28 de julio al 5 de agosto», «El 6 de enero». */
export function spanLabel(from: string, to: string): string {
  const a = dayParts(from);
  const b = dayParts(to);
  if (from === to) return `El ${a.day} de ${a.month}`;
  const first = a.month === b.month ? a.day : `${a.day} de ${a.month}`;
  return `Del ${first} al ${b.day} de ${b.month}`;
}

/** «jueves», and «los jueves», «los sábados». */
export function weekdayName(date: string): { one: string; every: string } {
  const { weekday: one } = dayParts(date);
  return { one, every: `los ${one.endsWith('s') ? one : `${one}s`}` };
}

/** «45 min», «1 h», «1 h 30 min». */
export function durationLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h > 0 && `${h} h`, (m > 0 || h === 0) && `${m} min`].filter(Boolean).join(' ');
}

/** «6 meses», «1 año», «2 años». */
export function monthsLabel(months: number): string {
  const [n, one, many] = months % 12 ? [months, 'mes', 'meses'] : [months / 12, 'año', 'años'];
  return countLabel(n, one, many);
}

/** «10–14 · 16–20:30». */
export function hoursLabel(ranges: readonly TimeRange[], between = ' · '): string {
  const short = (time: string) =>
    `${+time.slice(0, 2)}${time.endsWith(':00') ? '' : time.slice(2)}`;
  return [...ranges]
    .sort((a, b) => toMinutes(a.start) - toMinutes(b.start))
    .map((r) => `${short(r.start)}–${short(r.end)}`)
    .join(between);
}

/** «a, b y c». */
export function joinSpanish(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

export function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
