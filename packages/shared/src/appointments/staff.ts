import type { AppointmentSettings, AppointmentStaff, TimeRange } from '../schemas/appointments';
import type { DateOnly } from '../dates';
import { freeSlug } from '../slug';
import { bookingOffer, freeTimes, workingHours, type Stay } from './availability';
import { DEFAULT_STAFF_ID } from './constants';
import { clearDays, sameRanges, setDays, setWeekday } from './schedule';

/** The people of a team: what each does and when, and who can take an appointment. */

type Hours = Pick<AppointmentSettings, 'week' | 'exceptions'>;

export function doesService(
  person: Pick<AppointmentStaff, 'serviceIds'>,
  serviceId: string,
): boolean {
  return person.serviceIds === null || person.serviceIds.includes(serviceId);
}

/**
 * The id of someone new: their name, with a number when taken. The first of all takes the one of the
 * agenda of one person, and with it the appointments there were.
 */
export function newStaffId(name: string, staff: readonly { id: string }[]): string {
  if (staff.length === 0) return DEFAULT_STAFF_ID;
  // The one of the first is never given again: it would bring somebody else's appointments.
  const taken = (id: string) => id === DEFAULT_STAFF_ID || staff.some((p) => p.id === id);
  return freeSlug(name, 'persona', taken);
}

/** Hours of their own for one day; those they would have anyway need nothing kept. */
export function setStaffDay(
  hours: Hours,
  person: AppointmentStaff,
  date: DateOnly,
  ranges: TimeRange[],
): AppointmentStaff {
  const exceptions = clearDays(person.exceptions, date, date);
  const usual = workingHours(hours, date, { ...person, exceptions });
  return {
    ...person,
    exceptions: sameRanges(ranges, usual)
      ? exceptions
      : setDays(exceptions, { from: date, to: date, ranges }),
  };
}

/** The usual hours of a weekday, which gives a week of their own to whoever had the business one. */
export function setStaffWeekday(
  hours: Hours,
  person: AppointmentStaff,
  date: DateOnly,
  ranges: TimeRange[],
): AppointmentStaff {
  return { ...person, ...setWeekday({ ...person, week: person.week ?? hours.week }, date, ranges) };
}

/** What is taken on a day, with whom. */
export type StaffStay = Stay & { staffId: string };

/**
 * When a service of `minutes` may start on a day and with whom, in the order of the team: the free
 * times (`freeTimes`) of each of `people`, the whole team, that `can` do it. Without a team, those of
 * the business, where whatever is taken takes the time of everyone.
 */
export function freeTimesByStaff(input: {
  settings: Pick<AppointmentSettings, 'exceptions' | 'week' | 'rules'>;
  people: readonly AppointmentStaff[];
  can?: ((person: AppointmentStaff) => boolean) | undefined;
  date: DateOnly;
  minutes: number;
  busy: readonly StaffStay[];
  now: Date;
  offer?: ReturnType<typeof bookingOffer>;
}): Map<string, string[]> {
  const { people, can = () => true, busy, ...given } = input;
  const rest = { ...given, offer: given.offer ?? bookingOffer(given.settings, given.now) };
  const times = new Map<string, string[]>();
  if (people.length === 0) {
    for (const time of freeTimes({ ...rest, busy })) times.set(time, [DEFAULT_STAFF_ID]);
    return times;
  }
  for (const person of people.filter(can)) {
    const own = busy.filter((stay) => stay.staffId === person.id);
    for (const time of freeTimes({ ...rest, person, busy: own })) {
      times.set(time, [...(times.get(time) ?? []), person.id]);
    }
  }
  return new Map([...times].sort(([a], [b]) => a.localeCompare(b)));
}
