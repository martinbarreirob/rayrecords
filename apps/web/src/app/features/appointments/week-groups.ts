import {
  WEEKDAY_LABELS,
  openMinutes,
  rangesProblem,
  sameRanges,
  toMinutes,
  type Stay,
  type TimeRange,
} from '@rayrecords/shared';
import { capital, durationLabel, joinSpanish } from '../../core/day-labels';
import { countLabel } from '../../core/format';

/** The usual week by groups: the days that share their hours are changed at once. */
export interface WeekGroup {
  /** Weekdays from Monday, 0 to 6. A day is in one group at most; in none, it is closed. */
  days: readonly number[];
  ranges: TimeRange[];
}

export function groupWeek(week: readonly TimeRange[][]): WeekGroup[] {
  const groups: WeekGroup[] = [];
  week.forEach((ranges, day) => {
    if (ranges.length === 0) return;
    const same = groups.findIndex((g) => sameRanges(g.ranges, ranges));
    if (same < 0) groups.push({ days: [day], ranges: [...ranges] });
    else groups[same] = { ...groups[same]!, days: [...groups[same]!.days, day] };
  });
  return groups;
}

export function weekOf(groups: readonly WeekGroup[]): TimeRange[][] {
  return Array.from({ length: 7 }, (_, day) => [
    ...(groups.find((g) => g.days.includes(day))?.ranges ?? []),
  ]);
}

/** Puts a day in a group, taking it out of the one it was in, or closes it if it was already there. */
export function toggleDay(groups: readonly WeekGroup[], index: number, day: number): WeekGroup[] {
  const here = groups[index]!.days.includes(day);
  return groups.map((g, i) => {
    const days = g.days.filter((d) => d !== day);
    return { ...g, days: i === index && !here ? [...days, day].sort((a, b) => a - b) : days };
  });
}

/** The names of the weekdays with no hours. */
const freeWeekdays = (week: readonly TimeRange[][]): string[] =>
  WEEKDAY_LABELS.filter((_, i) => week[i]!.length === 0).map((d) => d.toLowerCase());

/** «Domingo cerrado», «Sábado y domingo cerrados»; nothing when it opens every day. */
export function closedLabel(week: readonly TimeRange[][]): string {
  const closed = freeWeekdays(week);
  if (closed.length === 0) return '';
  if (closed.length === 7) return 'Todo cerrado';
  return capital(`${joinSpanish(closed)} cerrado${closed.length > 1 ? 's' : ''}`);
}

/** «Libra sábado y domingo»; nothing for whoever comes every day. */
export function restLabel(week: readonly TimeRange[][]): string {
  const off = freeWeekdays(week);
  if (off.length === 0) return '';
  return off.length === 7 ? 'No trabaja ningún día' : `Libra ${joinSpanish(off)}`;
}

/** «6 días». */
export function daysLabel(week: readonly TimeRange[][]): string {
  return countLabel(week.filter((ranges) => ranges.length > 0).length, 'día', 'días');
}

/** From the first minute to the last that any of some weeks opens, to draw them at one scale. */
export function weekSpan(weeks: readonly (readonly TimeRange[][])[]): Stay {
  const ranges = weeks.flat(2);
  if (ranges.length === 0) return { start: 0, end: 1440 };
  return {
    start: Math.min(...ranges.map((r) => toMinutes(r.start))),
    end: Math.max(...ranges.map((r) => toMinutes(r.end))),
  };
}

export function weekTotal(week: readonly TimeRange[][]): string {
  return durationLabel(week.reduce((sum, ranges) => sum + openMinutes(ranges), 0));
}

export function groupsProblem(groups: readonly WeekGroup[]): string | null {
  for (const g of groups) {
    const problem = g.days.length > 0 && rangesProblem(g.ranges);
    if (problem) return problem;
  }
  return null;
}
