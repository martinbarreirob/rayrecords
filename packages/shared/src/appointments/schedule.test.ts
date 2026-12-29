import { describe, expect, it } from 'vitest';
import { openingHours, scheduleProblems } from './availability';
import { DEFAULT_APPOINTMENT_SETTINGS } from './constants';
import { clearDays, openMinutes, setDay, setDays, setWeekday } from './schedule';

const { week } = DEFAULT_APPOINTMENT_SETTINGS;
const morning = [{ start: '10:00', end: '14:00' }];
/** Monday to Sunday. */
const holidays = { from: '2027-01-11', to: '2027-01-17', ranges: [], label: 'Vacaciones' };

describe('changing the hours from a day', () => {
  it('cuts a day out of the holidays it is in and keeps the others', () => {
    const exceptions = setDay({ week, exceptions: [holidays] }, '2027-01-13', morning);
    expect(exceptions.map((e) => [e.from, e.to, e.label])).toEqual([
      ['2027-01-11', '2027-01-12', 'Vacaciones'],
      ['2027-01-13', '2027-01-13', ''],
      ['2027-01-14', '2027-01-17', 'Vacaciones'],
    ]);
    expect(scheduleProblems({ week, exceptions, services: [], staff: [] })).toEqual([]);
    expect(openingHours({ week, exceptions }, '2027-01-13')).toEqual(morning);
    expect(openingHours({ week, exceptions }, '2027-01-14')).toEqual([]);
  });

  it('back to the usual hours leaves no exception behind', () => {
    const exceptions = setDay({ week, exceptions: [] }, '2027-01-13', morning);
    expect(exceptions).toHaveLength(1);
    expect(setDay({ week, exceptions }, '2027-01-13', [...week[2]!])).toEqual([]);
  });

  it('for every week changes the usual hours and frees that day', () => {
    const before = { week, exceptions: setDay({ week, exceptions: [] }, '2027-01-13', []) };
    const after = setWeekday(before, '2027-01-13', morning);
    expect(after.exceptions).toEqual([]);
    expect(openingHours(after, '2027-01-20')).toEqual(morning);
    expect(after.week[1]).toEqual(week[1]);
  });

  it('closing several days takes the place of what they had', () => {
    const exceptions = setDays([holidays], {
      from: '2027-01-15',
      to: '2027-01-20',
      label: 'Médico',
    });
    expect(exceptions.map((e) => [e.from, e.to, e.label])).toEqual([
      ['2027-01-11', '2027-01-14', 'Vacaciones'],
      ['2027-01-15', '2027-01-20', 'Médico'],
    ]);
    expect(clearDays(exceptions, '2027-01-01', '2027-01-31')).toEqual([]);
  });

  it('adds up the open time', () => {
    expect(openMinutes([...morning, { start: '16:00', end: '20:30' }])).toBe(510);
  });
});
