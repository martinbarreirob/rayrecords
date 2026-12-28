import { describe, expect, it } from 'vitest';
import { instantIn, wallTimeIn } from '../dates';
import type { AppointmentSettings } from '../schemas/appointments';
import {
  cancelDeadline,
  freeTimes,
  holdKeys,
  openingHours,
  phoneKey,
  scheduleProblems,
  stayAt,
  weekdayIndex,
} from './availability';
import { bookingSlugProblem } from './booking-slug';
import { addDays } from '../dates';
import { DEFAULT_APPOINTMENT_SETTINGS, MAX_EXCEPTIONS } from './constants';

const settings = (extra: Partial<AppointmentSettings> = {}): AppointmentSettings => ({
  ...structuredClone(DEFAULT_APPOINTMENT_SETTINGS),
  ...extra,
});
/** Monday 11 January 2027, 9:00 in Madrid. */
const NOW = new Date('2027-01-11T08:00:00Z');
const MONDAY = '2027-01-11';
const times = (input: Partial<Parameters<typeof freeTimes>[0]> = {}) =>
  freeTimes({ settings: settings(), date: MONDAY, minutes: 30, busy: [], now: NOW, ...input });

describe('freeTimes', () => {
  it('offers the grid of each stretch, ending inside it', () => {
    const free = times();
    expect(free[0]).toBe('10:00');
    expect(free).toContain('13:30');
    expect(free).not.toContain('13:45');
    expect(free).not.toContain('15:45');
    expect(free.at(-1)).toBe('19:30');
  });

  it('leaves out what overlaps, and lets one start as another ends', () => {
    const free = times({ busy: [stayAt('11:00', 45)] });
    expect(free).toContain('10:30');
    expect(free).not.toContain('10:45');
    expect(free).not.toContain('11:30');
    expect(free).toContain('11:45');
  });

  it('a long service fits in fewer places than a short one', () => {
    const busy = [stayAt('10:30', 30)];
    expect(times({ busy, minutes: 20 })).toContain('10:00');
    expect(times({ busy, minutes: 45 })).not.toContain('10:00');
  });

  it('respects the notice, also across midnight, and the furthest day', () => {
    expect(times({ now: new Date('2027-01-11T10:10:00Z') })[0]).toBe('12:15');
    const day = settings();
    day.rules.minNoticeMinutes = 24 * 60;
    expect(times({ settings: day })).toEqual([]);
    expect(times({ settings: day, date: '2027-01-12' })[0]).toBe('10:00');
    expect(times({ date: '2027-01-10' })).toEqual([]);
    expect(times({ date: '2027-02-10' }).length).toBeGreaterThan(0);
    expect(times({ date: '2027-02-11' })).toEqual([]);
  });

  it('an exception replaces the hours of its days', () => {
    const s = settings({
      exceptions: [
        { from: '2027-01-11', to: '2027-01-12', ranges: [], label: 'Vacaciones' },
        {
          from: '2027-01-17',
          to: '2027-01-17',
          ranges: [{ start: '10:00', end: '11:00' }],
          label: '',
        },
      ],
    });
    expect(times({ settings: s })).toEqual([]);
    expect(times({ settings: s, date: '2027-01-13' }).length).toBeGreaterThan(0);
    expect(times({ settings: s, date: '2027-01-17' })).toEqual(['10:00', '10:15', '10:30']);
  });
});

describe('the week', () => {
  it('starts on Monday', () => {
    expect(weekdayIndex(MONDAY)).toBe(0);
    expect(weekdayIndex('2027-01-17')).toBe(6);
    expect(openingHours(settings(), '2027-01-17')).toEqual([]);
  });
});

describe('holdKeys', () => {
  it('two overlapping stays share a key and two consecutive ones do not', () => {
    const a = holdKeys('main', MONDAY, stayAt('10:00', 30));
    const b = holdKeys('main', MONDAY, stayAt('10:25', 20));
    const c = holdKeys('main', MONDAY, stayAt('10:30', 20));
    expect(a).toHaveLength(6);
    expect(a.some((key) => b.includes(key))).toBe(true);
    expect(a.some((key) => c.includes(key))).toBe(false);
  });
});

describe('time zone', () => {
  it('reads wall-clock times on both sides of the clock change', () => {
    expect(instantIn('2027-03-27', 600, 'Europe/Madrid').toISOString()).toBe(
      '2027-03-27T09:00:00.000Z',
    );
    expect(instantIn('2027-03-28', 600, 'Europe/Madrid').toISOString()).toBe(
      '2027-03-28T08:00:00.000Z',
    );
    expect(wallTimeIn('Europe/Madrid', new Date('2027-03-28T08:00:00Z'))).toEqual({
      date: '2027-03-28',
      minutes: 600,
    });
  });

  it('counts the cancellation deadline back from the start', () => {
    expect(cancelDeadline({ date: MONDAY, time: '10:00' }, 180).toISOString()).toBe(
      '2027-01-11T06:00:00.000Z',
    );
  });
});

describe('scheduleProblems', () => {
  it('accepts the defaults and points at what is wrong', () => {
    expect(scheduleProblems(settings())).toEqual([]);
    const s = settings({
      exceptions: [
        { from: '2027-01-11', to: '2027-01-15', ranges: [], label: '' },
        { from: '2027-01-15', to: '2027-01-16', ranges: [], label: '' },
        { from: '2027-02-02', to: '2027-02-01', ranges: [], label: '' },
      ],
    });
    s.week[0] = [
      { start: '10:00', end: '14:00' },
      { start: '13:00', end: '15:00' },
    ];
    s.week[1] = [{ start: '10:00', end: '10:00' }];
    expect(scheduleProblems(s).map((p) => p.path)).toEqual([
      'week.0',
      'week.1',
      'exceptions.1',
      'exceptions.2',
    ]);
  });

  it('refuses more different days than it can keep', () => {
    const exceptions = Array.from({ length: MAX_EXCEPTIONS + 1 }, (_, i) => {
      const day = addDays('2027-01-11', i);
      return { from: day, to: day, ranges: [], label: '' };
    });
    expect(scheduleProblems(settings({ exceptions })).map((p) => p.path)).toEqual(['exceptions']);
    expect(scheduleProblems(settings({ exceptions: exceptions.slice(1) }))).toEqual([]);
  });
});

describe('phoneKey', () => {
  it('reads the same phone however it is written', () => {
    for (const phone of ['600 11 22 33', '+34 600112233', '0034-600-112-233']) {
      expect(phoneKey(phone)).toBe('600112233');
    }
    expect(phoneKey('346001122')).toBe('346001122');
  });
});

describe('bookingSlugProblem', () => {
  it('takes a plain name and refuses the username, the reserved ones and bad shapes', () => {
    expect(bookingSlugProblem('barberia-pepe', 'pepe')).toBeNull();
    for (const slug of ['pepe', 'admin', 'ab', 'Pepe', 'barbería', '-pepe', 'a--b']) {
      expect(bookingSlugProblem(slug, 'Pepe'), slug).not.toBeNull();
    }
  });
});
