import type {
  Appointment,
  AppointmentSettings,
  ScheduleException,
  TimeRange,
} from '../schemas/appointments';
import { DEFAULT_TIME_ZONE, addDays, instantIn, wallTimeIn, type DateOnly } from '../dates';
import { fromMinutes, toMinutes } from '../restaurant/time';
import { APPOINTMENT_STEP_MINUTES, LIVE_APPOINTMENT_STATUSES, MAX_EXCEPTIONS } from './constants';

/** The free times of an agenda: pure logic over the opening hours and what is already taken. */

/** A stretch of a day in minutes since midnight, the end not included. */
export interface Stay {
  start: number;
  end: number;
}

/** Whether a time is on the five-minute grid the agenda works with. */
export const isStepTime = (time: string): boolean =>
  Number(time.slice(3)) % APPOINTMENT_STEP_MINUTES === 0;

/** The step some minutes fall in. */
export const floorToStep = (minutes: number): number =>
  Math.floor(minutes / APPOINTMENT_STEP_MINUTES) * APPOINTMENT_STEP_MINUTES;

/** What the clock of the business says: the day, and the minutes since midnight. */
export interface Now {
  date: DateOnly;
  minutes: number;
}

/** Whether a time has not come yet. */
export function isToCome(item: Pick<Appointment, 'date' | 'time'>, now: Now): boolean {
  return item.date > now.date || (item.date === now.date && toMinutes(item.time) >= now.minutes);
}

/** Whether an appointment is still to happen: its time has not come and nobody cancelled it. */
export function isAhead(
  item: Pick<Appointment, 'kind' | 'status' | 'date' | 'time'>,
  now: Now,
): boolean {
  return (
    item.kind === 'appointment' &&
    LIVE_APPOINTMENT_STATUSES.includes(item.status) &&
    isToCome(item, now)
  );
}

export function stayAt(time: string, minutes: number): Stay {
  const start = toMinutes(time);
  return { start, end: start + minutes };
}

export function overlaps(a: Stay, b: Stay): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Monday is 0, like the `week` of the settings. */
export function weekdayIndex(date: DateOnly): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** The exception covering a day, if any (two never cover the same day, see `scheduleProblems`). */
export function exceptionOn(
  settings: Pick<AppointmentSettings, 'exceptions'>,
  date: DateOnly,
): ScheduleException | undefined {
  return settings.exceptions.find((e) => e.from <= date && date <= e.to);
}

/** The opening hours of a day: those of its exception, or the usual ones of its weekday. */
export function openingHours(
  settings: Pick<AppointmentSettings, 'exceptions' | 'week'>,
  date: DateOnly,
): readonly TimeRange[] {
  return exceptionOn(settings, date)?.ranges ?? settings.week[weekdayIndex(date)] ?? [];
}

/** The first and last day a client may book online on `now`. */
export function bookingWindow(
  settings: Pick<AppointmentSettings, 'rules'>,
  now: Date,
  timeZone = DEFAULT_TIME_ZONE,
): { from: DateOnly; to: DateOnly } {
  const today = wallTimeIn(timeZone, now).date;
  return { from: today, to: addDays(today, settings.rules.maxDaysAhead) };
}

/**
 * The times a client may start a service of `minutes` on `date`: on the grid of each opening
 * stretch, ending inside it, free of everything in `busy`, not before the minimum notice nor after
 * the furthest day.
 */
export function freeTimes(input: {
  settings: Pick<AppointmentSettings, 'exceptions' | 'week' | 'rules'>;
  date: DateOnly;
  minutes: number;
  busy: readonly Stay[];
  now: Date;
  timeZone?: string;
}): string[] {
  const { settings, date, minutes, busy, now, timeZone = DEFAULT_TIME_ZONE } = input;
  const window = bookingWindow(settings, now, timeZone);
  if (date < window.from || date > window.to) return [];
  const { slotMinutes, minNoticeMinutes } = settings.rules;
  const earliest = wallTimeIn(timeZone, new Date(now.getTime() + minNoticeMinutes * 60_000));
  if (date < earliest.date) return [];
  const notBefore = date === earliest.date ? earliest.minutes : 0;
  const times: string[] = [];
  for (const range of openingHours(settings, date)) {
    const end = toMinutes(range.end);
    for (let t = toMinutes(range.start); t + minutes <= end; t += slotMinutes) {
      if (t < notBefore) continue;
      const stay = { start: t, end: t + minutes };
      if (!busy.some((other) => overlaps(stay, other))) times.push(fromMinutes(t));
    }
  }
  return times;
}

/**
 * The keys of the steps a stay takes. A unique index over them is what makes a double booking
 * impossible: two requests for overlapping times share at least one key, and only one is stored.
 */
export function holdKeys(staffId: string, date: DateOnly, stay: Stay): string[] {
  const keys: string[] = [];
  for (let t = floorToStep(stay.start); t < stay.end; t += APPOINTMENT_STEP_MINUTES) {
    keys.push(`${staffId}|${date}|${t}`);
  }
  return keys;
}

/** Until when the client may cancel on their own. */
export function cancelDeadline(
  appointment: { date: DateOnly; time: string },
  cancelNoticeMinutes: number,
  timeZone = DEFAULT_TIME_ZONE,
): Date {
  const start = instantIn(appointment.date, toMinutes(appointment.time), timeZone);
  return new Date(start.getTime() - cancelNoticeMinutes * 60_000);
}

export interface ScheduleProblem {
  path: string;
  message: string;
}

/** What is wrong with the stretches of one day: each must end after it starts and none overlap. */
export function rangesProblem(ranges: readonly TimeRange[]): string | null {
  const sorted = ranges
    .map((r) => ({ start: toMinutes(r.start), end: toMinutes(r.end) }))
    .sort((a, b) => a.start - b.start);
  if (sorted.some((r) => r.end <= r.start)) return 'El fin debe ser posterior al inicio';
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.start < sorted[i - 1]!.end) return 'Los tramos se solapan';
  }
  return null;
}

/** What is wrong with the settings as a whole; the API refuses them and the form shows it. */
export function scheduleProblems(
  settings: Pick<AppointmentSettings, 'week' | 'exceptions' | 'services'>,
): ScheduleProblem[] {
  const problems: ScheduleProblem[] = [];
  settings.week.forEach((ranges, i) => {
    const message = rangesProblem(ranges);
    if (message) problems.push({ path: `week.${i}`, message });
  });
  if (settings.exceptions.length > MAX_EXCEPTIONS) {
    const message = `Como mucho, ${MAX_EXCEPTIONS} días distintos`;
    problems.push({ path: 'exceptions', message });
  }
  settings.exceptions.forEach((e, i) => {
    const message =
      e.to < e.from
        ? 'El último día no puede ser anterior al primero'
        : settings.exceptions.some((o, j) => j < i && o.from <= e.to && e.from <= o.to)
          ? 'Coincide con otra excepción'
          : rangesProblem(e.ranges);
    if (message) problems.push({ path: `exceptions.${i}`, message });
  });
  const ids = new Set<string>();
  settings.services.forEach((s, i) => {
    if (ids.has(s.id)) problems.push({ path: `services.${i}.id`, message: 'Servicio repetido' });
    ids.add(s.id);
  });
  return problems;
}

/** What tells one client from another: their phone or, without one, their email. */
export const clientKey = (client: {
  phone?: string | undefined;
  email?: string | undefined;
}): string | undefined => (client.phone ? phoneKey(client.phone) : client.email);

/** A phone as its digits, without the Spanish prefix, so the ways of writing it compare equal. */
export function phoneKey(phone: string): string {
  return phone.replace(/\D/g, '').replace(/^(?:00)?34(?=\d{9}$)/, '');
}
