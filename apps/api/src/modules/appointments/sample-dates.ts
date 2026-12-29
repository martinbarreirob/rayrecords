import {
  DEFAULT_TIME_ZONE,
  addDays,
  holdKeys,
  mondayOf,
  stayAt,
  wallTimeIn,
  type Now,
} from '@rayrecords/shared';
import type { AnyBulkWriteOperation, Db } from 'mongodb';
import type { AppointmentDoc, AppointmentSettingsDoc } from '../../db/documents';
import { dataCollections, daysFrom } from '../../db/sample-dates';

/** The closed days of the sample, told from the ones of the business by what they say. */
export const SAMPLE_CLOSURE = 'Cerrado por formación';

/** The status of a sample appointment at `now`: what is over was attended, the rest is still to come. */
export function sampleStatus(
  doc: Pick<AppointmentDoc, 'kind' | 'date' | 'time' | 'minutes' | 'status' | 'ticketId'>,
  now: Now,
): AppointmentDoc['status'] {
  if (doc.kind === 'block' || doc.status === 'cancelled' || doc.ticketId) return doc.status;
  const over =
    doc.date < now.date ||
    (doc.date === now.date && stayAt(doc.time, doc.minutes).end <= now.minutes);
  const attended = doc.status === 'done' || doc.status === 'no_show';
  if (over) return attended ? doc.status : 'done';
  return attended ? 'confirmed' : doc.status;
}

/**
 * Brings the sample appointments (those with `sampleAnchor`, written by the seeder and the demo user)
 * to the week of today: they move by whole weeks, so each stays on a day of the week the business
 * opens, and those already over at this time are marked as attended. Real appointments have no anchor
 * and are never touched; a sample one that ends up over a real one stays beside it. Run when the API
 * starts. Returns how many moved.
 */
export async function shiftSampleAppointments(db: Db, at = new Date()): Promise<number> {
  const now = wallTimeIn(DEFAULT_TIME_ZONE, at);
  const monday = mondayOf(now.date);
  let moved = 0;
  for (const name of await dataCollections(db, 'appointments')) {
    const collection = db.collection<AppointmentDoc>(name);
    const samples = await collection.find({ sampleAnchor: { $exists: true } }).toArray();
    const stale = samples.filter((doc) => doc.sampleAnchor !== monday);
    const ids = stale.map((doc) => doc._id);
    const taken = new Set(
      stale.length > 0 ? await collection.distinct('holds', { _id: { $nin: ids } }) : [],
    );
    // The steps are unique: all are let go first, so none lands on one that has not moved yet.
    if (stale.length > 0)
      await collection.updateMany({ _id: { $in: ids } }, { $unset: { holds: '' } });

    const operations: AnyBulkWriteOperation<AppointmentDoc>[] = [];
    for (const doc of samples) {
      const days = daysFrom(doc.sampleAnchor!, monday);
      const date = addDays(doc.date, days);
      const status = sampleStatus({ ...doc, date }, now);
      if (days === 0) {
        // On the same week only time has gone by: what someone marked by hand stays.
        if (status !== 'done' || doc.status === 'done') continue;
        operations.push({ updateOne: { filter: { _id: doc._id }, update: { $set: { status } } } });
        continue;
      }
      const holds = holdKeys(doc.staffId, date, stayAt(doc.time, doc.minutes));
      const free = status !== 'cancelled' && holds.every((key) => !taken.has(key));
      if (free) for (const key of holds) taken.add(key);
      operations.push({
        updateOne: {
          filter: { _id: doc._id },
          update: {
            $set: {
              date,
              status,
              sampleAnchor: monday,
              createdAt: new Date(doc.createdAt.getTime() + days * 86_400_000),
              ...(free && { holds }),
            },
            $unset: { remindedFor: '' },
          },
        },
      });
    }
    if (operations.length > 0) await collection.bulkWrite(operations, { ordered: false });
    if (stale.length === 0) continue;
    moved += stale.length;
    await shiftClosure(db, name, daysFrom(stale[0]!.sampleAnchor!, monday));
  }
  return moved;
}

/** The closed days of the sample go with its appointments. */
async function shiftClosure(db: Db, appointments: string, days: number): Promise<void> {
  const settings = db.collection<AppointmentSettingsDoc>(
    appointments.replace(/appointments$/, 'appointment_settings'),
  );
  const doc = await settings.findOne({ _id: 'settings' });
  if (!doc?.exceptions?.some((e) => e.label === SAMPLE_CLOSURE)) return;
  const exceptions = doc.exceptions.map((e) =>
    e.label === SAMPLE_CLOSURE ? { ...e, from: addDays(e.from, days), to: addDays(e.to, days) } : e,
  );
  await settings.updateOne({ _id: 'settings' }, { $set: { exceptions } });
}
