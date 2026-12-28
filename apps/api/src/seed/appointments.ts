import { randomBytes } from 'node:crypto';
import {
  DEFAULT_APPOINTMENT_SETTINGS,
  DEFAULT_STAFF_ID,
  DEFAULT_TIME_ZONE,
  SAMPLE_SALON_SERVICES,
  addDays,
  freeTimes,
  holdKeys,
  phoneKey,
  stayAt,
  todayIn,
  type AppointmentSettings,
  type Stay,
} from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import type { Collections } from '../db/client';
import type { AppointmentDoc, AppointmentSettingsDoc, BookingPageDoc } from '../db/documents';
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

const PAST_DAYS = 10;
const AHEAD_DAYS = 14;

/**
 * The sample hair salon: the example services, the default hours, a day off, ten days behind and two
 * weeks ahead with appointments that never overlap, and a lunch-hour block tomorrow or so.
 */
export function buildAppointments(now: Date): {
  settings: AppointmentSettings & AppointmentSettingsDoc;
  appointments: AppointmentDoc[];
} {
  const today = todayIn(DEFAULT_TIME_ZONE, now);
  const rng = createRng(77);
  const settings: AppointmentSettings & AppointmentSettingsDoc = {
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
      {
        from: addDays(today, 18),
        to: addDays(today, 20),
        ranges: [],
        label: 'Cerrado por formación',
      },
    ],
    updatedAt: now,
  };
  const everyTime = {
    ...settings,
    rules: { ...settings.rules, minNoticeMinutes: 0, maxDaysAhead: 365 },
  };
  const appointments: AppointmentDoc[] = [];
  for (let offset = -PAST_DAYS; offset <= AHEAD_DAYS; offset++) {
    const date = addDays(today, offset);
    const busy: Stay[] = [];
    const wanted = offset <= 0 ? 7 : Math.max(1, 7 - Math.floor(offset / 2));
    for (let n = 0; n < wanted; n++) {
      const service = rng.pick(settings.services);
      const free = freeTimes({
        settings: everyTime,
        date,
        minutes: service.minutes,
        busy,
        // As seen on the eve, so the whole day is on offer.
        now: new Date(`${addDays(date, -1)}T12:00:00Z`),
      });
      if (free.length === 0) continue;
      const time = rng.pick(free);
      const stay = stayAt(time, service.minutes);
      busy.push(stay);
      const name = rng.pick(CLIENTS);
      const phone = PHONES[CLIENTS.indexOf(name)]!;
      const createdAt = new Date(now.getTime() - rng.int(1, 6) * 86_400_000);
      const missed = rng.next() < 0.1;
      appointments.push({
        _id: new ObjectId(),
        staffId: DEFAULT_STAFF_ID,
        kind: 'appointment',
        date,
        time,
        minutes: service.minutes,
        serviceId: service.id,
        serviceName: service.name,
        priceCents: service.priceCents!,
        name,
        phone,
        phoneKey: phoneKey(phone),
        status: offset < 0 ? (missed ? 'no_show' : 'done') : 'confirmed',
        source: rng.next() < 0.6 ? 'online' : 'manual',
        holds: holdKeys(DEFAULT_STAFF_ID, date, stay),
        token: randomBytes(32).toString('base64url'),
        createdAt,
        updatedAt: createdAt,
      });
    }
  }
  return { settings, appointments };
}

/** Into `c`, whose appointment collections must be empty. */
export async function seedAppointments(c: Collections, now = new Date()) {
  const built = buildAppointments(now);
  await c.appointmentSettings.insertOne(built.settings);
  await c.appointments.insertMany(built.appointments);
  return built;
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
