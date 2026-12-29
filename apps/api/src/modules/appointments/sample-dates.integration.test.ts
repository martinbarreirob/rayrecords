import { addDays, weekdayIndex } from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import { afterAll, describe, expect, it } from 'vitest';
import type { AppointmentDoc } from '../../db/documents';
import { fillAppointments, seedAppointments } from '../../seed/appointments';
import { createHarness, type Harness } from '../../test/harness';
import { SAMPLE_CLOSURE, sampleStatus, shiftSampleAppointments } from './sample-dates';

describe('sampleStatus', () => {
  const now = { date: '2027-01-13', minutes: 13 * 60 };
  const at = (time: string, status: AppointmentDoc['status'], more = {}) =>
    sampleStatus({ kind: 'appointment', date: now.date, time, minutes: 30, status, ...more }, now);

  it('attends what is over, reopens what is to come and leaves the rest', () => {
    expect(at('12:30', 'confirmed')).toBe('done');
    expect(at('12:35', 'confirmed')).toBe('confirmed');
    expect(at('12:00', 'no_show')).toBe('no_show');
    expect(at('17:00', 'done')).toBe('confirmed');
    expect(at('17:00', 'pending')).toBe('pending');
    expect(at('17:00', 'done', { ticketId: new ObjectId() })).toBe('done');
    expect(at('10:00', 'cancelled')).toBe('cancelled');
    expect(at('10:00', 'confirmed', { kind: 'block' })).toBe('confirmed');
  });
});

const h = await createHarness();

describe.skipIf(!h)('shiftSampleAppointments (integration)', () => {
  const harness = h ?? ({} as Harness);

  afterAll(async () => {
    await h?.close();
  });

  // A Wednesday, and the Friday of two weeks later.
  const seededOn = new Date('2027-01-13T09:00:00Z');
  const later = new Date('2027-01-29T15:00:00Z');

  it('brings the sample to this week by whole weeks, around the real ones', async () => {
    const own = harness.database.collections;
    const demo = await harness.database.forUser('demo_');
    const { appointments } = await seedAppointments(own, seededOn);
    await seedAppointments(demo, seededOn);
    // A real one, where a sample one is going to land.
    const target = appointments.find((a) => a.date === '2027-01-15' && a.holds)!;
    const real: AppointmentDoc = {
      ...target,
      _id: new ObjectId(),
      date: '2027-01-29',
      name: 'Cita real',
      token: 'real',
      holds: target.holds!.map((key) => key.replace('2027-01-15', '2027-01-29')),
    };
    delete real.sampleAnchor;
    // The sample of that day gives way: it was not there when the real one was booked.
    await own.appointments.deleteMany({ date: '2027-01-29' });
    await own.appointments.insertOne(real);
    const count = await own.appointments.countDocuments({ sampleAnchor: { $exists: true } });

    expect(await shiftSampleAppointments(harness.database.db, later)).toBe(
      count + appointments.length,
    );
    for (const doc of appointments) {
      const moved = await own.appointments.findOne({ _id: doc._id });
      if (!moved) continue;
      expect(moved.date).toBe(addDays(doc.date, 14));
      expect(weekdayIndex(moved.date)).toBe(weekdayIndex(doc.date));
      expect(moved.sampleAnchor).toBe('2027-01-25');
    }
    // Beside the real one, which keeps its time for itself.
    const beside = await own.appointments.findOne({ _id: target._id });
    expect(beside).toMatchObject({ date: '2027-01-29' });
    expect(beside!.holds).toBeUndefined();
    expect(await own.appointments.findOne({ _id: real._id })).toEqual(real);
    // Nothing attended is still to come.
    expect(
      await demo.appointments.countDocuments({
        date: { $gt: '2027-01-29' },
        status: { $in: ['done', 'no_show'] },
      }),
    ).toBe(0);
    const closure = (await demo.appointmentSettings.findOne({ _id: 'settings' }))!.exceptions!;
    expect(closure.find((e) => e.label === SAMPLE_CLOSURE)!.from).toBe('2027-02-14');

    // Starting again moves nothing.
    expect(await shiftSampleAppointments(harness.database.db, later)).toBe(0);
  });

  it('fills an agenda in use without touching its settings nor its appointments', async () => {
    const c = await harness.database.forUser('sara_');
    const { settings, appointments } = await seedAppointments(c, seededOn);
    const kept = appointments.find((a) => a.holds && a.kind === 'appointment')!;
    await c.appointments.updateOne({ _id: kept._id }, { $unset: { sampleAnchor: '' } });
    const count = await fillAppointments(c, seededOn);
    expect(count).toBeGreaterThan(100);
    expect(await c.appointments.countDocuments()).toBe(count + 1);
    expect(await c.appointments.findOne({ _id: kept._id })).toMatchObject({ name: kept.name });
    expect(await c.appointmentSettings.findOne({ _id: 'settings' })).toEqual(settings);
  });
});
