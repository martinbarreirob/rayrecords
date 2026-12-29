import { describe, expect, it } from 'vitest';
import type { AppointmentStaff } from '../schemas/appointments';
import { scheduleProblems, workingHours } from './availability';
import { DEFAULT_APPOINTMENT_SETTINGS } from './constants';
import { doesService, freeTimesByStaff, newStaffId, setStaffDay, setStaffWeekday } from './staff';

const range = (start: string, end: string) => ({ start, end });
const morning = [range('09:00', '14:00')];
const settings = {
  ...DEFAULT_APPOINTMENT_SETTINGS,
  week: [morning, morning, morning, morning, morning, [], []],
  rules: { ...DEFAULT_APPOINTMENT_SETTINGS.rules, slotMinutes: 60 as const, minNoticeMinutes: 0 },
};
const laura: AppointmentStaff = {
  id: 'main',
  name: 'Laura',
  position: 'Higiene',
  color: 'blue',
  serviceIds: null,
  week: null,
  exceptions: [],
  online: true,
};
const afternoon = [range('12:00', '16:00')];
const andres: AppointmentStaff = {
  ...laura,
  id: 'andres',
  name: 'Andrés',
  position: '',
  serviceIds: ['corte'],
  week: [afternoon, [], afternoon, afternoon, afternoon, [], []],
};
const MONDAY = '2027-01-11';
const TUESDAY = '2027-01-12';

describe('workingHours', () => {
  it('goes by the business until somebody has a week of their own', () => {
    expect(workingHours(settings, MONDAY, laura)).toEqual(morning);
    expect(workingHours(settings, MONDAY, andres)).toEqual(afternoon);
    expect(workingHours(settings, TUESDAY, andres)).toEqual([]);
  });

  it('closes for everybody with the business, whatever each has for that day', () => {
    const closed = {
      ...settings,
      exceptions: [{ from: MONDAY, to: MONDAY, ranges: [], label: 'Fiesta' }],
    };
    const comes = setStaffDay(settings, laura, MONDAY, afternoon);
    expect(workingHours(settings, MONDAY, comes)).toEqual(afternoon);
    expect(workingHours(closed, MONDAY, comes)).toEqual([]);
  });

  it('keeps a week of their own inside the special hours of a day', () => {
    const short = {
      ...settings,
      exceptions: [{ from: MONDAY, to: MONDAY, ranges: [range('10:00', '13:00')], label: '' }],
    };
    expect(workingHours(short, MONDAY, laura)).toEqual([range('10:00', '13:00')]);
    expect(workingHours(short, MONDAY, andres)).toEqual([range('12:00', '13:00')]);
  });
});

describe('changing the hours of a person', () => {
  it('for a day, and leaves nothing behind when it is the usual again', () => {
    const off = setStaffDay(settings, laura, MONDAY, []);
    expect(workingHours(settings, MONDAY, off)).toEqual([]);
    expect(workingHours(settings, TUESDAY, off)).toEqual(morning);
    expect(setStaffDay(settings, off, MONDAY, morning)).toEqual(laura);
  });

  it('for a weekday, which gives them a week of their own', () => {
    const changed = setStaffWeekday(settings, laura, MONDAY, afternoon);
    expect(changed.week?.[0]).toEqual(afternoon);
    expect(changed.week?.slice(1)).toEqual(settings.week.slice(1));
  });
});

describe('newStaffId', () => {
  it('gives the first the appointments there were, and never again', () => {
    expect(newStaffId('Laura', [])).toBe('main');
    expect(newStaffId('Andrés', [laura])).toBe('andres');
    expect(newStaffId('Andrés', [laura, andres])).toBe('andres-2');
    expect(newStaffId('Main', [andres])).toBe('main-2');
  });
});

describe('freeTimesByStaff', () => {
  const now = new Date('2027-01-10T10:00:00Z');
  const ask = (people: AppointmentStaff[], busy = [{ staffId: 'main', start: 720, end: 780 }]) =>
    Object.fromEntries(
      freeTimesByStaff({ settings, people, date: MONDAY, minutes: 60, busy, now }),
    );

  it('puts together the free times of each, saying whose they are', () => {
    expect(ask([laura, andres])).toEqual({
      '09:00': ['main'],
      '10:00': ['main'],
      '11:00': ['main'],
      '12:00': ['andres'],
      '13:00': ['main', 'andres'],
      '14:00': ['andres'],
      '15:00': ['andres'],
    });
  });

  it('without people goes by the hours of the business, and anything taken counts', () => {
    expect(Object.keys(ask([]))).toEqual(['09:00', '10:00', '11:00', '13:00']);
    expect(ask([], [{ staffId: 'andres', start: 540, end: 840 }])).toEqual({});
  });

  it('knows who does what', () => {
    expect(doesService(laura, 'tinte')).toBe(true);
    expect(doesService(andres, 'tinte')).toBe(false);
    expect(doesService(andres, 'corte')).toBe(true);
  });
});

it('finds what is wrong with the hours of a person, and who is repeated', () => {
  const wrong = { ...andres, week: [[range('12:00', '10:00')], [], [], [], [], [], []] };
  expect(scheduleProblems({ ...settings, staff: [laura, laura, wrong] })).toEqual([
    { path: 'staff.1.id', message: 'Persona repetida' },
    { path: 'staff.2.week.0', message: 'El fin debe ser posterior al inicio' },
  ]);
});
