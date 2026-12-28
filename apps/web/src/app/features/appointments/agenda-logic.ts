import {
  APPOINTMENT_STEP_MINUTES,
  addDays,
  exceptionOn,
  freeTimes,
  fromMinutes,
  isPhone,
  isStepTime,
  openMinutes,
  openingHours,
  overlaps,
  stayAt,
  toMinutes,
  type Appointment,
  type AppointmentSettings,
  type Now,
  type Stay,
  type TimeRange,
} from '@rayrecords/shared';
import { durationLabel, hoursLabel } from '../../core/day-labels';
import { mondayOf } from '../../core/month-grid';

/** Pure logic of the agenda: which days and hours it draws and where each appointment goes. */

export type AgendaView = 'day' | 'week';

export const AGENDA_VIEW_KEY = 'rayrecords.appointments.view';

/** Height of a minute. A 20-minute appointment is tall enough for its time and its client. */
export const PX_PER_MINUTE = 1.5;

export function weekDays(date: string): string[] {
  const monday = mondayOf(date);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/**
 * The whole hours to draw: the opening hours of the days (a usual working day when all are closed)
 * and whatever is outside them.
 */
export function agendaHours(
  settings: Pick<AppointmentSettings, 'week' | 'exceptions'>,
  days: readonly string[],
  appointments: readonly Pick<Appointment, 'time' | 'minutes'>[],
): { from: number; to: number } {
  const open = days.flatMap((day) =>
    openingHours(settings, day).map((r) => ({ start: toMinutes(r.start), end: toMinutes(r.end) })),
  );
  if (open.length === 0) open.push({ start: 9 * 60, end: 20 * 60 });
  const stays = [...open, ...appointments.map((a) => stayAt(a.time, a.minutes))];
  const from = Math.floor(Math.min(...stays.map((s) => s.start)) / 60) * 60;
  const to = Math.ceil(Math.max(...stays.map((s) => s.end)) / 60) * 60;
  return { from, to: Math.min(1440, to) };
}

export interface PlacedAppointment {
  item: Appointment;
  /** Minutes from the top of the grid, and the minutes it lasts. */
  top: number;
  height: number;
  /** Which of the `lanes` columns it takes, when several overlap. */
  lane: number;
  lanes: number;
}

/** The appointments of one day, side by side where they overlap. */
export function placeAppointments(
  items: readonly Appointment[],
  gridStart: number,
): PlacedAppointment[] {
  const sorted = [...items].sort(
    (a, b) => a.time.localeCompare(b.time) || b.minutes - a.minutes || a.id.localeCompare(b.id),
  );
  const placed: PlacedAppointment[] = [];
  let group: PlacedAppointment[] = [];
  let groupEnd = -1;
  const close = () => {
    const lanes = Math.max(0, ...group.map((p) => p.lane + 1));
    for (const p of group) p.lanes = lanes;
    group = [];
  };
  for (const item of sorted) {
    const stay = stayAt(item.time, item.minutes);
    if (stay.start >= groupEnd) close();
    const taken = new Set(
      group.filter((p) => overlaps(stay, stayAt(p.item.time, p.item.minutes))).map((p) => p.lane),
    );
    let lane = 0;
    while (taken.has(lane)) lane++;
    const entry = { item, top: stay.start - gridStart, height: item.minutes, lane, lanes: 1 };
    group.push(entry);
    placed.push(entry);
    groupEnd = Math.max(group.length === 1 ? 0 : groupEnd, stay.end);
  }
  close();
  return placed;
}

/** The start for a press at `minutes` of the day: the slot it falls in. */
export function slotAt(minutes: number, slotMinutes: number): string {
  const slot = Math.floor(minutes / slotMinutes) * slotMinutes;
  return fromMinutes(Math.min(1440 - APPOINTMENT_STEP_MINUTES, Math.max(0, slot)));
}

/** «10:00–10:45». */
export function timeSpan(item: Pick<Appointment, 'time' | 'minutes'>): string {
  return `${item.time}–${fromMinutes(toMinutes(item.time) + item.minutes)}`;
}

/** What an appointment is called on the grid: its client, or what a block is for. */
export function itemTitle(item: Pick<Appointment, 'kind' | 'name'>): string {
  return item.name || (item.kind === 'block' ? 'Ocupado' : 'Sin nombre');
}

type Hours = Pick<AppointmentSettings, 'week' | 'exceptions'>;

/** The hours of a day, or that it is closed and why. */
export function dayHoursLabel(settings: Hours, day: string): string {
  const ranges = openingHours(settings, day);
  if (ranges.length > 0) return hoursLabel(ranges);
  const label = exceptionOn(settings, day)?.label;
  return label ? `Cerrado · ${label}` : 'Cerrado';
}

/** The appointments that do not fit in `ranges`, the hours their day is about to have. */
export function outsideHours(
  items: readonly Appointment[],
  ranges: readonly TimeRange[],
): Appointment[] {
  return items.filter((item) => {
    const stay = stayAt(item.time, item.minutes);
    return !ranges.some((r) => toMinutes(r.start) <= stay.start && stay.end <= toMinutes(r.end));
  });
}

/** What takes time in the agenda: everything but the cancelled ones. */
export function busyStays(items: readonly Appointment[]): Stay[] {
  return items
    .filter((item) => item.status !== 'cancelled')
    .map((item) => stayAt(item.time, item.minutes))
    .sort((a, b) => a.start - b.start);
}

/** The open stretches with nobody in them. */
function freeStretches(ranges: readonly TimeRange[], busy: readonly Stay[]): Stay[] {
  const free: Stay[] = [];
  for (const range of ranges) {
    const end = toMinutes(range.end);
    let from = toMinutes(range.start);
    for (const stay of busy) {
      if (stay.end <= from || stay.start >= end) continue;
      if (stay.start > from) free.push({ start: from, end: stay.start });
      from = Math.max(from, stay.end);
    }
    if (from < end) free.push({ start: from, end });
  }
  return free.sort((a, b) => a.start - b.start);
}

/** How full a day is, from 0 to 1; `null` when it is closed. */
export function fullness(ranges: readonly TimeRange[], items: readonly Appointment[]) {
  const open = openMinutes(ranges);
  if (open === 0) return null;
  const free = freeStretches(ranges, busyStays(items)).reduce((sum, s) => sum + s.end - s.start, 0);
  return (open - free) / open;
}

const ceilToStep = (minutes: number) =>
  Math.ceil(minutes / APPOINTMENT_STEP_MINUTES) * APPOINTMENT_STEP_MINUTES;

/** A line of the day on a phone. */
export type DayRow =
  | { kind: 'item'; start: number; item: Appointment }
  | { kind: 'free'; start: number; minutes: number }
  | { kind: 'closed'; start: number; until: number };

/**
 * The day as a list: its appointments and, between them, the free stretches of at least `least`
 * minutes and the breaks. Today's free time starts now.
 */
export function dayRows(input: {
  day: string;
  settings: Hours;
  items: readonly Appointment[];
  now: Now;
  least: number;
}): DayRow[] {
  const { day, settings, items, now, least } = input;
  const ranges = [...openingHours(settings, day)].sort((a, b) => a.start.localeCompare(b.start));
  const from = day < now.date ? 1440 : day === now.date ? ceilToStep(now.minutes) : 0;
  const rows: DayRow[] = items.map((item) => ({ kind: 'item', start: toMinutes(item.time), item }));
  for (const { start, end } of freeStretches(ranges, busyStays(items))) {
    const at = Math.max(start, from);
    if (end - at >= least) rows.push({ kind: 'free', start: at, minutes: end - at });
  }
  ranges.slice(1).forEach((next, i) => {
    const start = toMinutes(ranges[i]!.end);
    const until = toMinutes(next.start);
    if (until > start && until > from) rows.push({ kind: 'closed', start, until });
  });
  const order = { item: 0, closed: 1, free: 2 };
  return rows.sort((a, b) => a.start - b.start || order[a.kind] - order[b.kind]);
}

/** The next starts for `minutes`, a few of each day, for whoever asks for «lo antes posible». */
export function nextTimes(input: {
  settings: Pick<AppointmentSettings, 'week' | 'exceptions' | 'rules'>;
  items: readonly Appointment[];
  minutes: number;
  now: Date;
  days: readonly string[];
  limit?: number;
}): { date: string; time: string }[] {
  const { items, minutes, now, days, limit = 5 } = input;
  // The notice and the furthest day bind the clients, not the business.
  const rules = { ...input.settings.rules, minNoticeMinutes: 0, maxDaysAhead: 365 };
  const settings = { ...input.settings, rules };
  const found: { date: string; time: string }[] = [];
  for (const date of days) {
    const busy = busyStays(items.filter((item) => item.date === date));
    const free = freeTimes({ settings, date, minutes, busy, now });
    // Not one after another: the first of each free stretch says more than four in a row.
    const spread = free.filter((time, i) => {
      const before = free[i - 1];
      return !before || toMinutes(time) - toMinutes(before) > rules.slotMinutes;
    });
    found.push(...spread.slice(0, 2).map((time) => ({ date, time })));
    if (found.length >= limit) break;
  }
  return found.slice(0, limit);
}

/** Whether `minutes` fit from `start` on, in words. */
export function fitLabel(
  ranges: readonly TimeRange[],
  busy: readonly Stay[],
  start: number,
  minutes: number,
): string {
  const gap = freeStretches(ranges, busy).find((s) => s.start <= start && start < s.end);
  if (!gap) {
    const open = ranges.some((r) => toMinutes(r.start) <= start && start < toMinutes(r.end));
    return open ? 'A esa hora ya hay algo apuntado.' : 'Queda fuera del horario de ese día.';
  }
  const missing = start + minutes - gap.end;
  return missing > 0
    ? `El hueco acaba a las ${fromMinutes(gap.end)}: faltan ${durationLabel(missing)}.`
    : `El hueco llega hasta las ${fromMinutes(gap.end)}.`;
}

/** What is wrong with the start typed in a form, if anything. */
export function whenProblem(date: string, time: string): string {
  if (!date || !time) return 'Falta el día o la hora';
  return isStepTime(time)
    ? ''
    : `La hora va de ${APPOINTMENT_STEP_MINUTES} en ${APPOINTMENT_STEP_MINUTES} minutos`;
}

/** What is wrong with the client typed in a form, if anything. */
export function clientProblem(name: string, phone: string): string {
  if (!name.trim()) return 'Escribe el nombre del cliente';
  return !phone.trim() || isPhone(phone.trim()) ? '' : 'El teléfono no es válido';
}
