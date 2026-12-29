import { ObjectId } from 'mongodb';
import { afterAll, describe, expect, it } from 'vitest';
import type { ReservationDoc } from '../../db/documents';
import { buildRestaurant } from '../../seed/restaurant';
import { createHarness, type Harness } from '../../test/harness';
import { daysFrom, isDataCollection } from '../../db/sample-dates';
import { shiftSampleReservations } from './sample-dates';

describe('sample dates helpers', () => {
  it('counts whole days across months and years, both ways', () => {
    expect(daysFrom('2026-12-09', '2026-12-10')).toBe(1);
    expect(daysFrom('2026-12-30', '2027-01-02')).toBe(3);
    expect(daysFrom('2026-03-01', '2026-02-27')).toBe(-2);
    expect(daysFrom('2026-10-24', '2026-10-26')).toBe(2);
  });

  it('knows the reservations collections of every data prefix and nothing else', () => {
    expect(isDataCollection('reservations', 'reservations')).toBe(true);
    expect(isDataCollection('demo_reservations', 'reservations')).toBe(true);
    expect(isDataCollection('luis_reservations', 'reservations')).toBe(true);
    expect(isDataCollection('Bad_reservations', 'reservations')).toBe(false);
    expect(isDataCollection('reservations_old', 'reservations')).toBe(false);
    expect(isDataCollection('_reservations', 'reservations')).toBe(false);
  });
});

const h = await createHarness();

describe.skipIf(!h)('shiftSampleReservations (integration)', () => {
  const harness = h ?? ({} as Harness);

  afterAll(async () => {
    await h?.close();
  });

  const seededOn = new Date('2026-12-01T10:00:00Z');
  const today = new Date('2026-12-10T10:00:00Z');

  it('moves the sample reservations of every user to today, keeping their offsets and edits', async () => {
    const own = harness.database.collections;
    const demo = await harness.database.forUser('demo_');
    const sample = buildRestaurant(seededOn).reservations;
    // An edit made on the sample: it survives the move.
    sample[0]!.status = 'seated';
    sample[0]!.tableIds = ['t1'];
    await own.reservations.insertMany(sample);
    await demo.reservations.insertMany(buildRestaurant(seededOn).reservations);
    // A real reservation of the same day has no anchor and stays where it is.
    const real: ReservationDoc = {
      ...buildRestaurant(seededOn).reservations[0]!,
      _id: new ObjectId(),
      name: 'Reserva real',
    };
    delete real.sampleAnchor;
    await own.reservations.insertOne(real);

    const result = await shiftSampleReservations(harness.database.db, today);
    expect(result).toEqual({ moved: sample.length * 2, days: 9 });

    for (const collection of [own.reservations, demo.reservations]) {
      const dates = await collection.distinct('date', { sampleAnchor: { $exists: true } });
      expect(dates.sort()).toEqual(['2026-12-10', '2026-12-11']);
      expect(await collection.countDocuments({ sampleAnchor: { $ne: '2026-12-10' } })).toBe(
        collection === own.reservations ? 1 : 0,
      );
    }
    const edited = await own.reservations.findOne({ _id: sample[0]!._id });
    expect(edited).toMatchObject({ status: 'seated', tableIds: ['t1'], date: '2026-12-10' });
    expect(await own.reservations.findOne({ _id: real._id })).toMatchObject({
      date: '2026-12-01',
    });

    // Starting again the same day moves nothing.
    expect(await shiftSampleReservations(harness.database.db, today)).toEqual({
      moved: 0,
      days: 0,
    });
  });
});
