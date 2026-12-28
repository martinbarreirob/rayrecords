import {
  durationLabel,
  joinSpanish,
  longDayLabel,
  monthTitle,
  relativeDayWord,
  shortDayLabel,
  spanLabel,
  weekLabel,
} from './day-labels';

describe('day labels', () => {
  it('names the day for the date button and for screen readers', () => {
    expect(shortDayLabel('2026-12-10')).toBe('Jue 10 dic');
    expect(shortDayLabel('2026-03-01')).toBe('Dom 1 mar');
    expect(longDayLabel('2026-12-10')).toBe('jueves 10 de diciembre de 2026');
    expect(relativeDayWord('2026-12-10', '2026-12-10')).toBe('Hoy');
    expect(relativeDayWord('2026-12-11', '2026-12-10')).toBe('Mañana');
    expect(relativeDayWord('2026-12-09', '2026-12-10')).toBe('Ayer');
    expect(relativeDayWord('2026-12-24', '2026-12-10')).toBe('');
  });

  it('names the month of the calendar', () => {
    expect(monthTitle('2026-12')).toBe('diciembre 2026');
  });

  it('writes weeks, spans and lengths', () => {
    expect(weekLabel(['2027-01-04', '2027-01-10'])).toBe('4 – 10 ene');
    expect(weekLabel(['2026-12-28', '2027-01-03'])).toBe('28 dic – 3 ene');
    expect(spanLabel('2027-08-02', '2027-08-15')).toBe('Del 2 al 15 de agosto');
    expect(spanLabel('2027-07-28', '2027-08-05')).toBe('Del 28 de julio al 5 de agosto');
    expect([20, 60, 90].map(durationLabel)).toEqual(['20 min', '1 h', '1 h 30 min']);
    expect(joinSpanish(['21:00', '21:15', '21:30'])).toBe('21:00, 21:15 y 21:30');
  });
});
