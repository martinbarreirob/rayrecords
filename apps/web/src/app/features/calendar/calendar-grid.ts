import type { GridDay } from '../../core/month-grid';
import { capital } from '../../core/day-labels';

/** Items grouped by their `dueDate` (those without one are ignored). */
export function groupByDate<T extends { dueDate?: string | undefined }>(
  entries: readonly T[],
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    if (!entry.dueDate) continue;
    const group = groups.get(entry.dueDate);
    if (group) group.push(entry);
    else groups.set(entry.dueDate, [entry]);
  }
  return groups;
}

/** Order within a day: items without a time first, then by time and title. */
export function sortDayEntries<T extends { time?: string | undefined; title: string }>(
  entries: readonly T[],
): T[] {
  return [...entries].sort((a, b) => {
    if (!a.time !== !b.time) return a.time ? 1 : -1;
    if (a.time && b.time && a.time !== b.time) return a.time < b.time ? -1 : 1;
    return a.title.localeCompare(b.title, 'es');
  });
}

/** Overdue: not done and with a date before today. */
export function isOverdueEntry(
  entry: { doneAt?: string | undefined; dueDate?: string | undefined },
  today: string,
): boolean {
  return !entry.doneAt && !!entry.dueDate && entry.dueDate < today;
}

function utcDate(date: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
}

/** A format made once: to make one costs far more than to use it. */
const format = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('es-ES', { ...options, timeZone: 'UTC' });
const MONTH = format({ month: 'long', year: 'numeric' });
const DAY = format({ weekday: 'long', day: 'numeric', month: 'long' });
const WEEKDAY = format({ weekday: 'short' });

/** `2026-11` to `Noviembre de 2026`. */
export function monthTitle(month: string): string {
  return capital(MONTH.format(utcDate(`${month}-01`)));
}

/** `2026-11-04` to `Miércoles, 4 de noviembre`. */
export function dayTitle(date: string): string {
  return capital(DAY.format(utcDate(date)));
}

/** Pieces of a date for the agenda: abbreviated weekday and day number. */
export function dayParts(date: string): { weekday: string; day: string } {
  const weekday = WEEKDAY.format(utcDate(date)).replace('.', '');
  return { weekday: capital(weekday), day: String(Number(date.slice(8))) };
}

/** Day selected when changing month: today if it is that month; otherwise day 1. */
export function defaultSelection(month: string, today: string): string {
  return today.startsWith(month) ? today : `${month}-01`;
}

/** Key of the date range the calendar requests for a month (first and last day of the grid). */
export function rangeKey(weeks: readonly (readonly GridDay[])[]): string {
  return `${weeks[0]![0]!.date}..${weeks.at(-1)!.at(-1)!.date}`;
}

/** Widths (in %) of the ghost pills of cell number `index`: 0, 1 or 2, no randomness so nothing jumps. */
const GHOST_PILLS: readonly (readonly number[])[] = [
  [],
  [82],
  [],
  [64, 90],
  [],
  [],
  [74],
  [],
  [58, 80],
  [],
  [88],
];

export function ghostPills(index: number): readonly number[] {
  return GHOST_PILLS[index % GHOST_PILLS.length]!;
}

export type SlideDirection = 'down' | 'up';

/**
 * Which way the day panel slides in when the selected day changes. The calendar reads top to
 * bottom, so a later date moves down and an earlier date moves up. The dates are ISO
 * (YYYY-MM-DD), so a string comparison is a date comparison. The same day has no direction.
 */
export function slideDirection(from: string, to: string): SlideDirection | null {
  if (from === to) return null;
  return to > from ? 'down' : 'up';
}
