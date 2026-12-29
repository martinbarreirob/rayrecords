import {
  DEFAULT_APPOINTMENT_SETTINGS,
  DEFAULT_TIME_ZONE,
  SAMPLE_SALON_SERVICES,
  openingHours,
  overlaps,
  doesService,
  scheduleProblems,
  stayAt,
  toMinutes,
  wallTimeIn,
  workingHours,
} from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import { SAMPLE_TEAM, buildAppointments, sampleSettings } from './appointments';

// A Wednesday, at 13:00 in Spain.
const now = new Date('2027-01-13T12:00:00Z');
const clock = wallTimeIn(DEFAULT_TIME_ZONE, now);

describe('sample hair salon', () => {
  const settings = sampleSettings(now);
  const appointments = buildAppointments(now, settings);
  const live = appointments.filter((a) => a.status !== 'cancelled');

  it('has valid settings and appointments that never overlap', () => {
    expect(scheduleProblems(settings)).toEqual([]);
    expect(appointments.length).toBeGreaterThan(100);
    const holds = live.flatMap((a) => a.holds!);
    expect(new Set(holds).size).toBe(holds.length);
    for (const a of live) {
      for (const b of live) {
        if (a === b || a.date !== b.date) continue;
        expect(overlaps(stayAt(a.time, a.minutes), stayAt(b.time, b.minutes))).toBe(false);
      }
    }
  });

  it('keeps inside the opening hours, from two weeks ago to four ahead', () => {
    for (const { date, time, minutes } of appointments) {
      const { start, end } = stayAt(time, minutes);
      const open = openingHours(settings, date);
      expect(open.some((r) => toMinutes(r.start) <= start && end <= toMinutes(r.end))).toBe(true);
    }
    const dates = appointments.map((a) => a.date).sort();
    expect(dates[0]! >= '2026-12-28' && dates[0]! < '2027-01-04').toBe(true);
    expect(dates.at(-1)! >= '2027-02-08' && dates.at(-1)! <= '2027-02-14').toBe(true);
  });

  it('has attended what is over at this time of today, and nothing that is to come', () => {
    const clients = live.filter((a) => a.kind === 'appointment');
    const today = clients.filter((a) => a.date === clock.date);
    const over = (a: (typeof clients)[number]) =>
      a.date < clock.date ||
      (a.date === clock.date && stayAt(a.time, a.minutes).end <= clock.minutes);
    expect(today.some(over) && today.some((a) => !over(a))).toBe(true);
    for (const a of clients)
      expect(over(a) ? ['done', 'no_show'] : ['confirmed', 'pending']).toContain(a.status);
    const states = new Set(appointments.map((a) => a.status));
    expect(states.size).toBe(5);
    expect(appointments.some((a) => a.kind === 'block')).toBe(true);
  });

  it('goes around the appointments an agenda already has', () => {
    const own = { ...DEFAULT_APPOINTMENT_SETTINGS, services: SAMPLE_SALON_SERVICES };
    const real = { staffId: 'main', date: '2027-01-14', time: '10:00', minutes: 240 };
    const built = buildAppointments(now, own, [real]).filter(
      (a) => a.date === real.date && a.status !== 'cancelled',
    );
    expect(built.length).toBeGreaterThan(0);
    for (const a of built) expect(toMinutes(a.time)).toBeGreaterThanOrEqual(14 * 60);
  });

  it('gives each person of a team their own, at their hours and of what they do', () => {
    const team = { ...settings, staff: SAMPLE_TEAM };
    expect(scheduleProblems(team)).toEqual([]);
    const built = buildAppointments(now, team).filter((a) => a.status !== 'cancelled');
    const holds = built.flatMap((a) => a.holds!);
    expect(new Set(holds).size).toBe(holds.length);
    for (const person of SAMPLE_TEAM) {
      const own = built.filter((a) => a.staffId === person.id);
      expect(own.length).toBeGreaterThan(20);
      for (const { date, time, minutes, serviceId, staffName } of own) {
        const { start, end } = stayAt(time, minutes);
        expect(staffName).toBe(person.name);
        expect(!serviceId || doesService(person, serviceId)).toBe(true);
        expect(
          workingHours(team, date, person).some(
            (r) => toMinutes(r.start) <= start && end <= toMinutes(r.end),
          ),
        ).toBe(true);
      }
    }
  });
});
