import { buildMonthGrid } from '../../core/month-grid';
import {
  dayParts,
  dayTitle,
  defaultSelection,
  ghostPills,
  groupByDate,
  isOverdueEntry,
  monthTitle,
  rangeKey,
  slideDirection,
  sortDayEntries,
} from './calendar-grid';

describe('calendar-grid', () => {
  it('groupByDate groups by date and ignores items without one', () => {
    const groups = groupByDate([
      { dueDate: '2026-11-04', n: 1 },
      { n: 2 },
      { dueDate: '2026-11-04', n: 3 },
      { dueDate: '2026-11-05', n: 4 },
    ]);
    expect(groups.get('2026-11-04')!.map((e) => e.n)).toEqual([1, 3]);
    expect(groups.get('2026-11-05')!.map((e) => e.n)).toEqual([4]);
    expect(groups.size).toBe(2);
  });

  it('sortDayEntries puts items without a time first, then sorts by time and title', () => {
    const sorted = sortDayEntries([
      { title: 'Cena', time: '21:00' },
      { title: 'Zumo' },
      { title: 'Médico', time: '09:30' },
      { title: 'Ana' },
      { title: 'Banco', time: '09:30' },
    ]);
    expect(sorted.map((e) => e.title)).toEqual(['Ana', 'Zumo', 'Banco', 'Médico', 'Cena']);
  });

  it('isOverdueEntry: only pending items dated before today', () => {
    const today = '2026-11-04';
    expect(isOverdueEntry({ dueDate: '2026-11-03' }, today)).toBe(true);
    expect(isOverdueEntry({ dueDate: '2026-11-04' }, today)).toBe(false);
    expect(isOverdueEntry({ dueDate: '2026-11-03', doneAt: '2026-11-03T10:00:00Z' }, today)).toBe(
      false,
    );
    expect(isOverdueEntry({}, today)).toBe(false);
  });

  it('month and day labels in Spanish', () => {
    expect(monthTitle('2026-11')).toBe('Noviembre de 2026');
    expect(dayTitle('2026-11-04')).toBe('Miércoles, 4 de noviembre');
    expect(dayParts('2026-11-04')).toEqual({ weekday: 'Mié', day: '4' });
    expect(dayParts('2026-11-09').day).toBe('9');
  });

  it('defaultSelection picks today in the current month and day 1 otherwise', () => {
    expect(defaultSelection('2026-11', '2026-11-04')).toBe('2026-11-04');
    expect(defaultSelection('2026-12', '2026-11-04')).toBe('2026-12-01');
  });
});

describe('calendar skeleton', () => {
  it('rangeKey identifies the requested range by its first and last grid day', () => {
    expect(rangeKey(buildMonthGrid('2026-11'))).toBe('2026-10-26..2026-12-06');
    expect(rangeKey(buildMonthGrid('2026-12'))).not.toBe(rangeKey(buildMonthGrid('2026-11')));
  });

  it('ghostPills gives 0, 1 or 2 pills in a stable way', () => {
    const counts = Array.from({ length: 42 }, (_, i) => ghostPills(i).length);
    expect(Math.max(...counts)).toBe(2);
    expect(counts).toContain(0);
    expect(ghostPills(3)).toEqual(ghostPills(3));
    expect(ghostPills(3 + 11)).toEqual(ghostPills(3));
    for (const width of Array.from({ length: 22 }, (_, i) => ghostPills(i)).flat()) {
      expect(width).toBeGreaterThan(0);
      expect(width).toBeLessThanOrEqual(100);
    }
  });
});

describe('slideDirection', () => {
  it('goes down to a later day and up to an earlier one', () => {
    expect(slideDirection('2026-11-10', '2026-11-11')).toBe('down');
    expect(slideDirection('2026-11-10', '2026-11-03')).toBe('up');
  });

  it('follows date order across months and years', () => {
    expect(slideDirection('2026-11-30', '2026-12-01')).toBe('down');
    expect(slideDirection('2026-01-01', '2025-12-31')).toBe('up');
  });

  it('has no direction for the same day', () => {
    expect(slideDirection('2026-11-10', '2026-11-10')).toBeNull();
  });
});
