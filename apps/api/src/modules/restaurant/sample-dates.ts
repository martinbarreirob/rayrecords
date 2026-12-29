import { DEFAULT_TIME_ZONE, addDays, todayIn } from '@rayrecords/shared';
import type { AnyBulkWriteOperation, Db } from 'mongodb';
import type { ReservationDoc } from '../../db/documents';
import { dataCollections, daysFrom } from '../../db/sample-dates';

export interface ShiftResult {
  /** Reservations moved, over every user's collection. */
  moved: number;
  /** Days the oldest of them was moved by (0 when none moved). */
  days: number;
}

/**
 * Moves the sample reservations (those with `sampleAnchor`, written by the seeder and the demo user)
 * so the day they were laid out for becomes today: what was today stays today, tomorrow stays
 * tomorrow, and the planner and the reservations screen always have something to show. Each keeps
 * its status, tables and edits; only `date` moves. Real reservations have no anchor and are never
 * touched. Run when the API starts.
 */
export async function shiftSampleReservations(db: Db, now = new Date()): Promise<ShiftResult> {
  const today = todayIn(DEFAULT_TIME_ZONE, now);
  const result: ShiftResult = { moved: 0, days: 0 };
  for (const name of await dataCollections(db, 'reservations')) {
    const collection = db.collection<ReservationDoc>(name);
    const stale = await collection
      .find(
        { sampleAnchor: { $exists: true, $ne: today } },
        { projection: { date: 1, sampleAnchor: 1 } },
      )
      .toArray();
    const operations: AnyBulkWriteOperation<ReservationDoc>[] = stale.map((doc) => {
      const days = daysFrom(doc.sampleAnchor!, today);
      if (Math.abs(days) > Math.abs(result.days)) result.days = days;
      return {
        updateOne: {
          // The anchor in the filter makes a second run at the same time a no-op.
          filter: { _id: doc._id, sampleAnchor: doc.sampleAnchor },
          update: { $set: { date: addDays(doc.date, days), sampleAnchor: today } },
        },
      };
    });
    if (operations.length === 0) continue;
    const written = await collection.bulkWrite(operations, { ordered: false });
    result.moved += written.modifiedCount;
  }
  return result;
}
