import {
  ERASED_CLIENT_NAME,
  LIVE_APPOINTMENT_STATUSES,
  addMonths,
  clientKey,
  isToCome,
  type AppointmentClient,
  type Now,
} from '@rayrecords/shared';
import type { Filter } from 'mongodb';
import type { Collections } from '../../db/client';
import type { AppointmentDoc } from '../../db/documents';

/*
 * The clients of a business. There is no list of them to keep: they are whoever the appointments
 * say, told apart by `clientKey`; only the note about each is stored on its own.
 */

/** What is read of an appointment to know its client. */
type ClientAppointment = Pick<
  AppointmentDoc,
  '_id' | 'date' | 'time' | 'status' | 'name' | 'phone' | 'phoneKey' | 'email' | 'priceCents'
>;
const PROJECTION = {
  date: 1,
  time: 1,
  status: 1,
  name: 1,
  phone: 1,
  phoneKey: 1,
  email: 1,
  priceCents: 1,
} as const;

/** An appointment that says how to reach its client; one with just a name cannot be told apart. */
const REACHABLE: Filter<AppointmentDoc> = {
  kind: 'appointment',
  $or: [{ phoneKey: { $exists: true } }, { email: { $exists: true } }],
};

/** The clients of some appointments, in date order, with `notes` by key. The latest comes first. */
function groupClients(
  appointments: Iterable<ClientAppointment>,
  notes: ReadonlyMap<string, string>,
  now: Now,
): AppointmentClient[] {
  const clients = new Map<string, AppointmentClient>();
  for (const doc of appointments) {
    const key = clientKey(doc);
    if (!key) continue;
    const client = clients.get(key) ?? {
      id: '',
      name: '',
      note: notes.get(key) ?? '',
      visits: 0,
      missed: 0,
      cancelled: 0,
      spentCents: 0,
      lastVisit: null,
      next: null,
    };
    client.id = doc._id.toHexString();
    client.name = doc.name;
    if (doc.phone) client.phone = doc.phone;
    if (doc.email) client.email = doc.email;
    if (doc.status === 'done') {
      client.visits += 1;
      client.spentCents += doc.priceCents ?? 0;
      client.lastVisit = doc.date;
    } else if (doc.status === 'no_show') client.missed += 1;
    else if (doc.status === 'cancelled') client.cancelled += 1;
    else if (!client.next && isToCome(doc, now)) client.next = { date: doc.date, time: doc.time };
    // Back to the end: the map stays in the order of the latest appointment of each.
    clients.delete(key);
    clients.set(key, client);
  }
  return [...clients.values()].reverse();
}

/** The clients of the appointments of some days, or of all there are. */
export async function listClients(
  c: Collections,
  now: Now,
  date?: { $gte: string; $lte: string },
): Promise<AppointmentClient[]> {
  const [docs, notes] = await Promise.all([
    c.appointments
      .find({ ...REACHABLE, ...(date && { date }) })
      .project<ClientAppointment>(PROJECTION)
      .sort({ date: 1, time: 1 })
      .toArray(),
    c.appointmentClients.find().toArray(),
  ]);
  return groupClients(docs, new Map(notes.map((n) => [n._id, n.note])), now);
}

/** The appointments of the client with that key. */
export const ofClient = (key: string): Filter<AppointmentDoc> => ({
  kind: 'appointment',
  ...(key.includes('@') ? { email: key, phoneKey: { $exists: false } } : { phoneKey: key }),
});

export async function hasAppointmentToCome(c: Collections, key: string, now: Now) {
  const live = await c.appointments
    .find({
      ...ofClient(key),
      date: { $gte: now.date },
      status: { $in: [...LIVE_APPOINTMENT_STATUSES] },
    })
    .toArray();
  return live.some((doc) => isToCome(doc, now));
}

/**
 * Makes appointments forget whose they were. They stay, with their service and price, so the
 * figures of the business do not change; their private links stop working.
 */
async function forget(c: Collections, filter: Filter<AppointmentDoc>): Promise<number> {
  const { modifiedCount } = await c.appointments.updateMany(filter, {
    $set: { name: ERASED_CLIENT_NAME, updatedAt: new Date() },
    $unset: { phone: '', phoneKey: '', email: '', notes: '', token: '', emailFailed: '' },
  });
  return modifiedCount;
}

/** Erases the data of one client, as they may ask for. */
export async function eraseClient(c: Collections, key: string): Promise<void> {
  await forget(c, ofClient(key));
  await c.appointmentClients.deleteOne({ _id: key });
}

/**
 * Erases the data of the clients from the appointments older than `keepMonths`, and the notes about
 * whoever has none left. How many appointments it changed.
 */
export async function eraseOldClients(
  c: Collections,
  keepMonths: number,
  today: string,
): Promise<number> {
  const erased = await forget(c, {
    kind: 'appointment',
    date: { $lt: addMonths(today, -keepMonths) },
    $or: [
      { name: { $ne: ERASED_CLIENT_NAME } },
      { phoneKey: { $exists: true } },
      { email: { $exists: true } },
      { notes: { $exists: true } },
    ],
  });
  if (erased > 0) {
    const [phones, emails] = await Promise.all([
      c.appointments.distinct('phoneKey'),
      c.appointments.distinct('email'),
    ]);
    const left = [...phones, ...emails].filter((key) => key !== undefined);
    await c.appointmentClients.deleteMany({ _id: { $nin: left } });
  }
  return erased;
}
