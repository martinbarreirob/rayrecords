import { randomBytes } from 'node:crypto';
import {
  DEFAULT_APPOINTMENT_SETTINGS,
  DEFAULT_STAFF_ID,
  DEFAULT_TIME_ZONE,
  SAMPLE_SALON_SERVICES,
  addDays,
  doesService,
  freeTimes,
  holdKeys,
  mondayOf,
  phoneKey,
  slugify,
  stayAt,
  todayIn,
  wallTimeIn,
  type AppointmentSettings,
  type AppointmentStaff,
  type Stay,
} from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import type { Collections } from '../db/client';
import type { AppointmentDoc, AppointmentSettingsDoc, BookingPageDoc } from '../db/documents';
import { loadSettings } from '../modules/appointments/agenda';
import { SAMPLE_CLOSURE, sampleStatus } from '../modules/appointments/sample-dates';
import { createRng } from './rng';

const CLIENTS = [
  'Iria Castro',
  'Mateo Rey',
  'Sabela Otero',
  'Hugo Pereira',
  'Noa Vidal',
  'Brais Lema',
  'Uxía Souto',
  'Adrián Pazos',
  'Lucía Ferro',
  'Xoel Rivas',
];

/** The same person always calls from the same phone, so the sample has regular clients. */
const PHONES = CLIENTS.map((_, i) => `600 ${210 + i * 37} ${140 + i * 53}`);

/** Appointments wanted a day in each week, from two weeks ago to four ahead: the next ones fill first. */
const WEEKS = [6, 6, 8, 7, 5, 3, 2];
const PAST_WEEKS = 2;

/** A stretch taken by no client, on some days. */
const BREAKS = ['Proveedor', 'Médico', 'Recado'];

/** The people of the sample salon when it is one of a team. */
export const SAMPLE_TEAM: AppointmentStaff[] = [
  { name: 'Laura Méndez', position: 'Peluquería', color: 'blue' },
  {
    name: 'Andrés Pardo',
    position: 'Barbería',
    color: 'violet',
    serviceIds: ['corte-sencillo', 'corte-y-barba', 'solo-barba'],
    week: [
      [{ start: '10:00', end: '14:00' }],
      [{ start: '10:00', end: '14:00' }],
      [],
      [{ start: '16:00', end: '20:00' }],
      [
        { start: '10:00', end: '14:00' },
        { start: '16:00', end: '20:00' },
      ],
      [{ start: '10:00', end: '14:00' }],
      [],
    ],
  },
  { name: 'Sofía Ramos', position: 'Peluquería', color: 'teal' },
  { name: 'Pablo Otero', position: '', color: 'amber', online: false },
].map((person, i) => ({
  id: i === 0 ? DEFAULT_STAFF_ID : slugify(person.name),
  serviceIds: null,
  week: null,
  exceptions: [],
  online: true,
  ...person,
})) as AppointmentStaff[];

type SampleSettings = AppointmentSettings & AppointmentSettingsDoc;

/** The settings of the sample hair salon: the example services, the default hours and some days off. */
export function sampleSettings(now: Date): SampleSettings {
  const today = todayIn(DEFAULT_TIME_ZONE, now);
  return {
    _id: 'settings',
    ...structuredClone(DEFAULT_APPOINTMENT_SETTINGS),
    services: [
      ...structuredClone(SAMPLE_SALON_SERVICES),
      {
        id: 'tinte',
        name: 'Tinte',
        minutes: 90,
        priceCents: 3500,
        fromPrice: true,
        online: true,
        color: 'rose',
      },
    ],
    exceptions: [
      { from: addDays(today, 18), to: addDays(today, 20), ranges: [], label: SAMPLE_CLOSURE },
    ],
    updatedAt: now,
  };
}

/**
 * The sample appointments for `settings`, by whole weeks around the one of `now`, inside the opening
 * hours and never one over another nor over what is already `taken`. Those over by `now` were attended,
 * but for a few that did not come; among the ones ahead some are still to confirm, and there is one
 * cancelled a week and a break every few days. In a team, as many for each person as they have room for.
 */
export function buildAppointments(
  now: Date,
  settings: AppointmentSettings = sampleSettings(now),
  taken: readonly Pick<AppointmentDoc, 'staffId' | 'date' | 'time' | 'minutes'>[] = [],
): AppointmentDoc[] {
  if (settings.services.length === 0) return [];
  const clock = wallTimeIn(DEFAULT_TIME_ZONE, now);
  const anchor = mondayOf(clock.date);
  const rng = createRng(77);
  const everyTime = {
    ...settings,
    rules: { ...settings.rules, minNoticeMinutes: 0, maxDaysAhead: 365 },
  };
  const appointments: AppointmentDoc[] = [];
  // Without people the agenda is of one, and whatever is taken is theirs.
  const people = settings.staff.length > 0 ? settings.staff : [undefined];
  WEEKS.flatMap((wanted, week) =>
    Array.from({ length: 7 }, (_, day) =>
      people.map((person) => ({ wanted, day, offset: (week - PAST_WEEKS) * 7 + day, person })),
    ).flat(),
  ).forEach(({ wanted, day, offset, person }) => {
    const staffId = person?.id ?? DEFAULT_STAFF_ID;
    const services = settings.services.filter((s) => !person || doesService(person, s.id));
    if (services.length === 0) return;
    const date = addDays(anchor, offset);
    const busy: Stay[] = taken
      .filter((a) => a.date === date && (!person || a.staffId === staffId))
      .map((a) => stayAt(a.time, a.minutes));
    /** A free time of the day for `minutes`, or none. */
    const place = (minutes: number) => {
      const free = freeTimes({
        settings: everyTime,
        ...(person && { person }),
        date,
        minutes,
        busy,
        // As seen on the eve, so the whole day is on offer.
        now: new Date(`${addDays(date, -1)}T12:00:00Z`),
      });
      return free.length > 0 ? rng.pick(free) : undefined;
    };
    const add = (
      time: string,
      minutes: number,
      rest: Pick<AppointmentDoc, 'kind' | 'name' | 'status'> & Partial<AppointmentDoc>,
    ) => {
      const stay = stayAt(time, minutes);
      const cancelled = rest.status === 'cancelled';
      if (!cancelled) busy.push(stay);
      const createdAt = new Date(
        now.getTime() + (Math.min(offset, 0) - rng.int(1, 6)) * 86_400_000,
      );
      const doc: AppointmentDoc = {
        _id: new ObjectId(),
        staffId,
        ...(person && { staffName: person.name }),
        date,
        time,
        minutes,
        source: 'manual',
        sampleAnchor: anchor,
        createdAt,
        updatedAt: createdAt,
        ...rest,
        ...(!cancelled && { holds: holdKeys(staffId, date, stay) }),
      };
      appointments.push({ ...doc, status: sampleStatus(doc, clock) });
    };

    if (day % 3 === 1) {
      const time = place(30);
      if (time) add(time, 30, { kind: 'block', name: rng.pick(BREAKS), status: 'confirmed' });
    }
    for (let n = 0; n < wanted; n++) {
      const service = rng.pick(services);
      const time = place(service.minutes);
      if (!time) continue;
      const name = rng.pick(CLIENTS);
      const phone = PHONES[CLIENTS.indexOf(name)]!;
      const chance = rng.next();
      const past = date < clock.date;
      add(time, service.minutes, {
        kind: 'appointment',
        serviceId: service.id,
        serviceName: service.name,
        ...(service.priceCents != null && { priceCents: service.priceCents }),
        name,
        phone,
        phoneKey: phoneKey(phone),
        status:
          n === 0 && day === 2
            ? 'cancelled'
            : past && chance < 0.1
              ? 'no_show'
              : !past && chance < 0.12
                ? 'pending'
                : 'confirmed',
        source: rng.next() < 0.6 ? 'online' : 'manual',
        token: randomBytes(32).toString('base64url'),
      });
    }
  });
  return appointments;
}

/** The sample salon into `c`, whose appointment collections must be empty. */
export async function seedAppointments(c: Collections, now = new Date()) {
  const settings = sampleSettings(now);
  const appointments = buildAppointments(now, settings);
  await c.appointmentSettings.insertOne(settings);
  await c.appointments.insertMany(appointments);
  return { settings, appointments };
}

/**
 * The sample appointments into an agenda in use: with its own services and hours, or those of the
 * sample when it has none, and around the appointments it has. Earlier sample ones are replaced.
 * With `team` they are of its people, or of the sample ones when it has none.
 */
export async function fillAppointments(
  c: Collections,
  now = new Date(),
  team = false,
): Promise<number> {
  let settings: AppointmentSettings = await loadSettings(c);
  const missing: Partial<AppointmentSettings> = {
    ...(settings.services.length === 0 && { services: sampleSettings(now).services }),
    ...(team && settings.staff.length === 0 && { staff: structuredClone(SAMPLE_TEAM) }),
  };
  if (Object.keys(missing).length > 0) {
    await c.appointmentSettings.updateOne(
      { _id: 'settings' },
      { $set: { ...missing, updatedAt: now } },
      { upsert: true },
    );
  }
  settings = { ...settings, ...missing, ...(!team && { staff: [] }) };
  await c.appointments.deleteMany({ sampleAnchor: { $exists: true } });
  const taken = await c.appointments.find({ status: { $ne: 'cancelled' } }).toArray();
  const appointments = buildAppointments(now, settings, taken);
  if (appointments.length > 0) await c.appointments.insertMany(appointments);
  return appointments.length;
}

/** The public page of the sample salon at `slug`, for the user `userId`. */
export async function seedBookingPage(
  shared: Collections,
  userId: ObjectId,
  slug: string,
  now = new Date(),
): Promise<void> {
  const page: Omit<BookingPageDoc, '_id'> = {
    userId,
    slugs: [slug],
    enabled: true,
    name: 'Peluquería Lúa',
    intro: 'Cortes, barba y color. Reserva en un minuto y ven a tu hora.',
    address: 'Rúa Nova 18, Santiago de Compostela',
    phone: '981 555 012',
    email: '',
    legalName: 'Lúa Peluqueros, S. L.',
    taxId: 'B00000000',
    createdAt: now,
    updatedAt: now,
  };
  await shared.bookingPages.replaceOne({ userId }, page, { upsert: true });
}
