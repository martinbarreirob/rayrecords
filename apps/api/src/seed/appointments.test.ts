import { overlaps, scheduleProblems, stayAt } from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import { buildAppointments } from './appointments';

describe('sample hair salon', () => {
  it('has valid settings and appointments that never overlap', () => {
    const { settings, appointments } = buildAppointments(new Date('2027-01-13T09:00:00Z'));
    expect(scheduleProblems(settings)).toEqual([]);
    expect(appointments.length).toBeGreaterThan(50);
    const holds = appointments.flatMap((a) => a.holds!);
    expect(new Set(holds).size).toBe(holds.length);
    for (const a of appointments) {
      for (const b of appointments) {
        if (a === b || a.date !== b.date) continue;
        expect(overlaps(stayAt(a.time, a.minutes), stayAt(b.time, b.minutes))).toBe(false);
      }
    }
  });
});
