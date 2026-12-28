import { arrowTarget, buildMonthGrid, shiftMonth } from './month-grid';

describe('month-grid', () => {
  it('shiftMonth crosses years', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-11', 0)).toBe('2026-11');
    expect(shiftMonth('2026-05', -17)).toBe('2024-12');
  });

  it('November 2026 starts on a Sunday: the first week starts on Monday, October 26', () => {
    const grid = buildMonthGrid('2026-11');
    expect(grid[0]![0]).toEqual({ date: '2026-10-26', inMonth: false });
    expect(grid[0]![6]).toEqual({ date: '2026-11-01', inMonth: true });
    expect(grid).toHaveLength(6);
    expect(grid.at(-1)![6]!.date).toBe('2026-12-06');
  });

  it('February 2027 (28 days, starts on Monday) takes exactly 4 weeks', () => {
    const grid = buildMonthGrid('2027-02');
    expect(grid).toHaveLength(4);
    expect(grid[0]![0]).toEqual({ date: '2027-02-01', inMonth: true });
    expect(grid[3]![6]).toEqual({ date: '2027-02-28', inMonth: true });
  });

  it('each week has seven days and every day of the month appears once', () => {
    const grid = buildMonthGrid('2026-08');
    expect(grid.every((week) => week.length === 7)).toBe(true);
    expect(grid.flat().filter((d) => d.inMonth)).toHaveLength(31);
  });

  it('arrowTarget moves by days and weeks and crosses months', () => {
    expect(arrowTarget('2026-11-30', 'ArrowRight')).toBe('2026-12-01');
    expect(arrowTarget('2026-12-01', 'ArrowLeft')).toBe('2026-11-30');
    expect(arrowTarget('2026-11-04', 'ArrowDown')).toBe('2026-11-11');
    expect(arrowTarget('2026-11-04', 'ArrowUp')).toBe('2026-10-28');
    expect(arrowTarget('2026-11-04', 'Escape')).toBeNull();
  });

  it('arrowTarget: Home and End go to the Monday and Sunday of the week', () => {
    // November 4, 2026 is a Wednesday.
    expect(arrowTarget('2026-11-04', 'Home')).toBe('2026-11-02');
    expect(arrowTarget('2026-11-04', 'End')).toBe('2026-11-08');
    expect(arrowTarget('2026-11-08', 'Home')).toBe('2026-11-02');
    expect(arrowTarget('2026-11-02', 'End')).toBe('2026-11-08');
  });
});
