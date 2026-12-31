import {
  APPOINTMENT_STEP_MINUTES,
  addDays,
  bookingOffer,
  exceptionOn,
  freeTimesByStaff,
  fromMinutes,
  isPhone,
  isStepTime,
  mondayOf,
  openMinutes,
  openingHours,
  overlaps,
  stayAt,
  toMinutes,
  workingHours,
  type Appointment,
  type AppointmentService,
  type AppointmentSettings,
  type AppointmentStaff,
  type AppointmentStatus,
  type Now,
  type Stay,
  type TimeRange,
} from '@rayrecords/shared';
import { durationLabel, hoursLabel } from '../../core/day-labels';
import { countLabel } from '../../core/format';

/** Pure logic of the agenda: which days and hours it draws and where each appointment goes. */

export type AgendaView = 'day' | 'week';

export const AGENDA_VIEW_KEY = 'rayrecords.appointments.view';

export function weekDays(date: string): string[] {
  const monday = mondayOf(date);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** What somebody has on a day: when they work and what is written in their agenda. */
export interface DayAgenda {
  /** `null` in the agenda of one person, and for whoever is no longer in the team. */
  person: AppointmentStaff | null;
  ranges: readonly TimeRange[];
  items: readonly Appointment[];
}

/**
 * The agendas of a day: that of the business without `people`, or one for each of them. With the
 * `whole` team, what was of somebody no longer in it goes last, in one of its own.
 */
export function dayAgendas(input: {
  settings: Pick<AppointmentSettings, 'week' | 'exceptions' | 'staff'>;
  people: readonly AppointmentStaff[];
  whole: boolean;
  items: readonly Appointment[];
  day: string;
}): DayAgenda[] {
  const { settings, people, whole, day } = input;
  const items = input.items.filter((item) => item.date === day);
  if (people.length === 0) return [{ person: null, ranges: openingHours(settings, day), items }];
  const agendas: DayAgenda[] = people.map((person) => ({
    person,
    ranges: workingHours(settings, day, person),
    items: items.filter((item) => item.staffId === person.id),
  }));
  const rest = items.filter((item) => !settings.staff.some((p) => p.id === item.staffId));
  if (whole && rest.length > 0) agendas.push({ person: null, ranges: [], items: rest });
  return agendas;
}

/** How many appointments there are, blocks and cancelled ones apart. */
export function countAppointments(items: readonly Appointment[]): number {
  return items.filter((a) => a.kind === 'appointment' && a.status !== 'cancelled').length;
}

/** A day in a few words: «3 citas», or «Cerrado» when nobody works and nothing is in it. */
export function daySummary(agendas: readonly DayAgenda[]) {
  const count = countAppointments(agendas.flatMap((a) => a.items));
  const open = agendas.some((a) => a.ranges.length > 0);
  return { open, title: open || count > 0 ? countLabel(count, 'cita', 'citas') : 'Cerrado' };
}

/**
 * The whole hours to draw: those worked (a usual working day when there are none) and whatever is
 * outside them.
 */
export function agendaHours(
  ranges: readonly TimeRange[],
  appointments: readonly Pick<Appointment, 'time' | 'minutes'>[],
): { from: number; to: number } {
  const open = ranges.map((r) => ({ start: toMinutes(r.start), end: toMinutes(r.end) }));
  if (open.length === 0) open.push({ start: 9 * 60, end: 20 * 60 });
  const stays = [...open, ...appointments.map((a) => stayAt(a.time, a.minutes))];
  const from = Math.floor(Math.min(...stays.map((s) => s.start)) / 60) * 60;
  const to = Math.ceil(Math.max(...stays.map((s) => s.end)) / 60) * 60;
  return { from, to: Math.min(1440, to) };
}

export interface PlacedAppointment {
  item: Appointment;
  /** When it starts and ends, in minutes of the day. */
  stay: Stay;
  /** Which of the `lanes` columns it takes, when several overlap. */
  lane: number;
  lanes: number;
}

/** The appointments of one day, side by side where they overlap. */
export function placeAppointments(items: readonly Appointment[]): PlacedAppointment[] {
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
    const taken = new Set(group.filter((p) => overlaps(stay, p.stay)).map((p) => p.lane));
    let lane = 0;
    while (taken.has(lane)) lane++;
    const entry = { item, stay, lane, lanes: 1 };
    group.push(entry);
    placed.push(entry);
    groupEnd = Math.max(group.length === 1 ? 0 : groupEnd, stay.end);
  }
  close();
  return placed;
}

/** Where a minute of the day goes on the grid, from 0 at its first hour to 100 at its last. */
export function percentOf({ from, to }: { from: number; to: number }, minutes: number): number {
  return ((minutes - from) * 100) / (to - from);
}

/** Where a stay goes on the grid, in percentages of its height. */
export function span(
  hours: { from: number; to: number },
  { start, end }: Stay,
): { top: number; height: number } {
  const top = percentOf(hours, start);
  return { top, height: percentOf(hours, end) - top };
}

/** The start for a press at `minutes` of the day: the slot it falls in. */
export function slotAt(minutes: number, slotMinutes: number): string {
  const slot = Math.floor(minutes / slotMinutes) * slotMinutes;
  return fromMinutes(Math.min(1440 - APPOINTMENT_STEP_MINUTES, Math.max(0, slot)));
}

/** When an appointment ends. */
export function endTime(item: Pick<Appointment, 'time' | 'minutes'>): string {
  return fromMinutes(toMinutes(item.time) + item.minutes);
}

/** «10:00–10:45». */
export function timeSpan(item: Pick<Appointment, 'time' | 'minutes'>): string {
  return `${item.time}–${endTime(item)}`;
}

/** What an appointment is called on the grid: its client, or what a block is for. */
export function itemTitle(item: Pick<Appointment, 'kind' | 'name'>): string {
  return item.name || (item.kind === 'block' ? 'Ocupado' : 'Sin nombre');
}

type Hours = Pick<AppointmentSettings, 'week' | 'exceptions'>;

/** The hours of a day, or that it is closed and why; with a `person`, those they work. */
export function dayHoursLabel(settings: Hours, day: string, person?: AppointmentStaff): string {
  const ranges = workingHours(settings, day, person);
  if (ranges.length > 0) return hoursLabel(ranges);
  if (person && openingHours(settings, day).length > 0) {
    return exceptionOn(person, day)?.label || 'Libra';
  }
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
export function freeStretches(ranges: readonly TimeRange[], busy: readonly Stay[]): Stay[] {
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

/**
 * The minutes nobody has taken in some agendas, from the minute `from` on, in stretches of at least
 * `least`: what is shorter is of no use.
 */
export function freeMinutes(agendas: readonly DayAgenda[], from = 0, least = 0): number {
  return agendas
    .flatMap(({ ranges, items }) => freeStretches(ranges, busyStays(items)))
    .map((s) => s.end - Math.max(s.start, from))
    .filter((minutes) => minutes > 0 && minutes >= least)
    .reduce((sum, minutes) => sum + minutes, 0);
}

/** How full a day is, from 0 to 1; `null` when nobody works. */
export function fullness(agendas: readonly DayAgenda[]): number | null {
  const open = agendas.reduce((sum, { ranges }) => sum + openMinutes(ranges), 0);
  return open === 0 ? null : (open - freeMinutes(agendas)) / open;
}

/** The minutes of a day that are already gone. */
export function gone(day: string, now: Now): number {
  return day < now.date ? 1440 : day === now.date ? ceilToStep(now.minutes) : 0;
}

/** An hour of the week of a whole team: who starts in it, who goes on and who is free. */
export interface HourCell {
  hour: number;
  starting: readonly { item: Appointment; person: AppointmentStaff | null }[];
  going: readonly { item: Appointment; person: AppointmentStaff | null }[];
  /** With room for the shortest service from some minute of the hour, and until when. */
  free: readonly { person: AppointmentStaff; from: number; until: number }[];
  past: boolean;
  /** Somebody works and nobody has room. */
  full: boolean;
}

/** The hours of a day in which somebody works or there is something written. */
export function hourCells(input: {
  agendas: readonly DayAgenda[];
  hours: { from: number; to: number };
  day: string;
  now: Now;
  least: number;
}): HourCell[] {
  const { agendas, hours, day, now, least } = input;
  const from = gone(day, now);
  const written = agendas
    .flatMap(({ person, items }) =>
      items.map((item) => ({ item, person, stay: stayAt(item.time, item.minutes) })),
    )
    .sort((a, b) => a.stay.start - b.stay.start);
  const gaps = agendas.flatMap(({ person, ranges, items }) =>
    person ? freeStretches(ranges, busyStays(items)).map((stay) => ({ person, stay })) : [],
  );
  const cells: HourCell[] = [];
  for (let hour = hours.from; hour < hours.to; hour += 60) {
    const whole = { start: hour, end: hour + 60 };
    const inside = written.filter(({ stay }) => overlaps(stay, whole));
    const open = agendas.some(({ ranges }) =>
      ranges.some((r) => overlaps({ start: toMinutes(r.start), end: toMinutes(r.end) }, whole)),
    );
    if (!open && inside.length === 0) continue;
    const free = gaps.flatMap(({ person, stay }) => {
      const start = Math.max(stay.start, hour, from);
      return start < whole.end && stay.end - start >= least
        ? [{ person, from: start, until: stay.end }]
        : [];
    });
    const past = whole.end <= from;
    cells.push({
      hour,
      starting: inside.filter(({ stay }) => stay.start >= hour),
      going: inside.filter(({ stay }) => stay.start < hour),
      free,
      past,
      full: open && !past && free.length === 0,
    });
  }
  return cells;
}

/** What several people's hours cover together, for the shade of the closed time. */
export function mergeRanges(ranges: readonly TimeRange[]): Stay[] {
  const merged: Stay[] = [];
  const sorted = ranges
    .map((r) => ({ start: toMinutes(r.start), end: toMinutes(r.end) }))
    .sort((a, b) => a.start - b.start);
  for (const stay of sorted) {
    const last = merged.at(-1);
    if (last && stay.start <= last.end) last.end = Math.max(last.end, stay.end);
    else merged.push({ ...stay });
  }
  return merged;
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
  ranges: readonly TimeRange[];
  items: readonly Appointment[];
  now: Now;
  least: number;
}): DayRow[] {
  const { day, items, now, least } = input;
  const ranges = [...input.ranges].sort((a, b) => a.start.localeCompare(b.start));
  const from = gone(day, now);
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

/**
 * The next starts for `minutes`, a few of each day, for whoever asks for «lo antes posible». In a
 * team (`people`), when any of those who `can` do it is free.
 */
export function nextTimes(input: {
  settings: Pick<AppointmentSettings, 'week' | 'exceptions' | 'rules'>;
  people?: readonly AppointmentStaff[];
  can?: (person: AppointmentStaff) => boolean;
  items: readonly Appointment[];
  minutes: number;
  now: Date;
  days: readonly string[];
  limit?: number;
}): { date: string; time: string }[] {
  const { items, people = [], can, minutes, now, days, limit = 5 } = input;
  // The notice and the furthest day bind the clients, not the business.
  const rules = { ...input.settings.rules, minNoticeMinutes: 0, maxDaysAhead: 365 };
  const settings = { ...input.settings, rules };
  const offer = bookingOffer(settings, now);
  const found: { date: string; time: string }[] = [];
  for (const date of days) {
    const busy = items
      .filter((item) => item.date === date && item.status !== 'cancelled')
      .map((item) => ({ ...stayAt(item.time, item.minutes), staffId: item.staffId }));
    const free = [
      ...freeTimesByStaff({ settings, people, can, date, minutes, busy, now, offer }).keys(),
    ];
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

/** How somebody of the team is for an appointment being written. */
export type StaffState = 'free' | 'busy' | 'off' | 'other';

export const STAFF_STATE_LABELS: Readonly<Record<StaffState, string>> = {
  free: 'libre',
  busy: 'con cita',
  off: 'no trabaja',
  other: 'no lo hace',
};

export function staffState(agenda: DayAgenda, does: boolean, stay: Stay): StaffState {
  if (!does) return 'other';
  const { ranges, items } = agenda;
  if (busyStays(items).some((other) => overlaps(stay, other))) return 'busy';
  const inside = mergeRanges(ranges).some((r) => r.start <= stay.start && stay.end <= r.end);
  return inside ? 'free' : 'off';
}

/** What can be said of an appointment from the state it is in. */
export function nextStatuses(
  status: AppointmentStatus | undefined,
): { status: AppointmentStatus; label: string }[] {
  switch (status) {
    case 'pending':
      return [{ status: 'confirmed', label: 'Confirmar' }];
    case 'confirmed':
      return [
        { status: 'no_show', label: 'No vino' },
        { status: 'done', label: 'Atendida' },
      ];
    // Marked by mistake: it goes back to be as it was.
    case 'no_show':
      return [{ status: 'confirmed', label: 'Quitar «No vino»' }];
    default:
      return [{ status: 'confirmed', label: 'Quitar «Atendida»' }];
  }
}

/** Whether the till can charge it: its service says what it is there. */
export function hasProduct(
  item: Pick<Appointment, 'serviceId' | 'status'>,
  services: readonly AppointmentService[],
): boolean {
  return (
    item.status !== 'cancelled' &&
    services.some((s) => s.id === item.serviceId && s.productId !== undefined)
  );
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

/** «3 citas» of a day or, when it is `shut`, «Cerrado · Festivo · 1 cita». */
export function dayLine(
  settings: AppointmentSettings,
  day: string,
  items: readonly Appointment[],
  shut = openingHours(settings, day).length === 0,
): string {
  const count = countAppointments(items);
  const appointments = count > 0 ? countLabel(count, 'cita', 'citas') : 'Sin citas';
  if (!shut) return appointments;
  const label = exceptionOn(settings, day)?.label;
  return ['Cerrado', label, count > 0 && appointments].filter(Boolean).join(' · ');
}
