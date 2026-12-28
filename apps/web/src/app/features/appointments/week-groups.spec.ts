import { closedLabel, groupWeek, toggleDay, weekOf, weekTotal } from './week-groups';

const split = [
  { start: '10:00', end: '14:00' },
  { start: '16:00', end: '20:00' },
];
const morning = [{ start: '10:00', end: '14:00' }];
const week = [split, split, split, split, split, morning, []];

describe('the usual week by groups', () => {
  it('joins the days with the same hours and gives the same week back', () => {
    const groups = groupWeek(week);
    expect(groups.map((g) => g.days)).toEqual([[0, 1, 2, 3, 4], [5]]);
    expect(weekOf(groups)).toEqual(week);
    expect(closedLabel(week)).toBe('Domingo cerrado');
    expect(weekTotal(week)).toBe('44 h');
  });

  it('a day is only in one group: pressing it moves it, and pressing it again closes it', () => {
    const moved = toggleDay(groupWeek(week), 1, 4);
    expect(moved.map((g) => g.days)).toEqual([
      [0, 1, 2, 3],
      [4, 5],
    ]);
    const closed = weekOf(toggleDay(moved, 1, 4));
    expect(closed[4]).toEqual([]);
    expect(closedLabel(closed)).toBe('Viernes y domingo cerrados');
  });
});
