import {
  DEFAULT_APPOINTMENT_SETTINGS,
  type Appointment,
  type AppointmentStaff,
} from '@rayrecords/shared';
import {
  agendaHours,
  dayAgendas,
  dayHoursLabel,
  dayRows,
  fitLabel,
  freeMinutes,
  fullness,
  hourCells,
  nextTimes,
  outsideHours,
  percentOf,
  placeAppointments,
  slotAt,
  staffState,
  timeSpan,
  weekDays,
  clientProblem,
  whenProblem,
} from './agenda-logic';

const at = (id: string, time: string, minutes: number) => ({ id, time, minutes }) as Appointment;

describe('agenda logic', () => {
  it('the week starts on Monday', () => {
    expect(weekDays('2027-01-17')[0]).toBe('2027-01-11');
    expect(weekDays('2027-01-17')).toHaveLength(7);
  });

  it('draws the opening hours, stretched by what is outside them', () => {
    const open = DEFAULT_APPOINTMENT_SETTINGS.week[0]!;
    expect(agendaHours(open, [])).toEqual({ from: 600, to: 1200 });
    expect(agendaHours(open, [at('a', '08:40', 20)]).from).toBe(480);
    expect(agendaHours([], [])).toEqual({ from: 540, to: 1200 });
    expect(agendaHours([], [at('a', '15:00', 30)])).toEqual({
      from: 540,
      to: 1200,
    });
  });

  it('puts overlapping appointments side by side and the rest at full width', () => {
    const placed = placeAppointments([
      at('a', '10:00', 60),
      at('b', '10:30', 30),
      at('c', '10:45', 30),
      at('d', '11:00', 30),
      at('e', '12:00', 30),
    ]);
    const lanes = Object.fromEntries(placed.map((p) => [p.item.id, [p.lane, p.lanes]]));
    expect(lanes).toEqual({ a: [0, 3], b: [1, 3], c: [2, 3], d: [0, 3], e: [0, 1] });
    const { start, end } = placed.find((p) => p.item.id === 'e')!.stay;
    // Of a day from 10:00 to 20:00.
    expect([start, end].map((m) => percentOf({ from: 600, to: 1200 }, m))).toEqual([20, 25]);
  });

  it('says what is wrong in a form', () => {
    expect(whenProblem('2027-01-17', '')).toBe('Falta el día o la hora');
    expect(whenProblem('2027-01-17', '10:03')).toContain('de 5 en 5');
    expect(whenProblem('2027-01-17', '10:05')).toBe('');
    expect(clientProblem(' ', '')).toContain('nombre');
    expect(clientProblem('Iria', '600')).toContain('teléfono');
    expect(clientProblem('Iria', '')).toBe('');
  });

  it('writes spans, and snaps a press to its slot', () => {
    expect(timeSpan(at('a', '10:45', 30))).toBe('10:45–11:15');
    expect(slotAt(629, 15)).toBe('10:15');
  });

  // Friday 15 January 2027, open 10–14 and 16–20 with one from 10:30 to 11:15.
  const day = '2027-01-15';
  const split = [
    { start: '10:00', end: '14:00' },
    { start: '16:00', end: '20:00' },
  ];
  const hours = { week: Array.from({ length: 7 }, () => split), exceptions: [] };
  const one = { ...at('a', '10:30', 45), date: day };

  it('says when a day opens, or why it does not', () => {
    const closed = { from: day, to: day, label: 'Médico', ranges: [] };
    expect(dayHoursLabel(hours, day)).toBe('10–14 · 16–20');
    expect(dayHoursLabel({ ...hours, exceptions: [closed] }, day)).toBe('Cerrado · Médico');
  });

  it('lists a day with its free stretches and its breaks, today from now on', () => {
    const rows = (minutes: number) =>
      dayRows({ day, ranges: split, items: [one], now: { date: day, minutes }, least: 30 }).map(
        (row) => [row.kind, row.start, row.kind === 'free' ? row.minutes : 0],
      );
    expect(rows(9 * 60)).toEqual([
      ['free', 600, 30],
      ['item', 630, 0],
      ['free', 675, 165],
      ['closed', 840, 0],
      ['free', 960, 240],
    ]);
    expect(rows(13 * 60 + 41)).toEqual([
      ['item', 630, 0],
      ['closed', 840, 0],
      ['free', 960, 240],
    ]);
    const agenda = { person: null, ranges: split, items: [one] };
    expect(fullness([agenda])).toBeCloseTo(45 / 480);
    expect(fullness([{ ...agenda, ranges: [] }])).toBeNull();
  });

  it('offers the first times of each free stretch, whatever notice clients must give', () => {
    const settings = { ...DEFAULT_APPOINTMENT_SETTINGS, ...hours };
    const times = nextTimes({
      settings,
      items: [one],
      minutes: 30,
      // 09:00 in Spain.
      now: new Date('2027-01-15T08:00:00Z'),
      days: [day, '2027-01-16'],
      limit: 3,
    });
    expect(times).toEqual([
      { date: day, time: '10:00' },
      { date: day, time: '11:15' },
      { date: '2027-01-16', time: '10:00' },
    ]);
  });

  it('says whether it fits, and what a change of hours leaves outside', () => {
    const busy = [{ start: 630, end: 675 }];
    expect(fitLabel(split, busy, 600, 30)).toBe('El hueco llega hasta las 10:30.');
    expect(fitLabel(split, busy, 600, 45)).toBe('El hueco acaba a las 10:30: faltan 15 min.');
    expect(fitLabel(split, busy, 640, 30)).toBe('A esa hora ya hay algo apuntado.');
    expect(fitLabel(split, busy, 900, 30)).toBe('Queda fuera del horario de ese día.');
    expect(outsideHours([one], [{ start: '11:00', end: '14:00' }])).toEqual([one]);
    expect(outsideHours([one], split)).toEqual([]);
  });

  describe('of a team', () => {
    const someone = (id: string, patch: Partial<AppointmentStaff> = {}): AppointmentStaff => ({
      id,
      name: id,
      position: '',
      color: 'blue',
      serviceIds: null,
      week: null,
      exceptions: [],
      online: true,
      ...patch,
    });
    const morning = [{ start: '10:00', end: '12:00' }];
    const laura = someone('laura');
    const pablo = someone('pablo', { week: Array.from({ length: 7 }, () => morning) });
    const settings = { ...hours, staff: [laura, pablo] };
    const by = (id: string, staffId: string, time: string, minutes: number) =>
      ({ ...at(id, time, minutes), date: day, staffId, kind: 'appointment' }) as Appointment;
    const items = [
      by('a', 'laura', '10:30', 60),
      by('b', 'pablo', '10:00', 120),
      by('c', 'gone', '17:00', 30),
    ];
    const all = dayAgendas({ settings, people: settings.staff, whole: true, items, day });

    it('gives each person their own, and one to what is of nobody any more', () => {
      expect(all.map((a) => [a.person?.id, a.ranges.length, a.items.map((i) => i.id)])).toEqual([
        ['laura', 2, ['a']],
        ['pablo', 1, ['b']],
        [undefined, 0, ['c']],
      ]);
      const one = dayAgendas({ settings, people: [laura], whole: false, items, day });
      expect(one).toHaveLength(1);
      expect(freeMinutes(one)).toBe(420);
      // The half hour from 10:00 is of no use to an hour long service.
      expect(freeMinutes(one, 0, 60)).toBe(390);
    });

    it('says of each hour who starts, who goes on and who is free', () => {
      const cells = hourCells({
        agendas: all,
        hours: { from: 600, to: 1200 },
        day,
        now: { date: day, minutes: 0 },
        least: 30,
      });
      const at = (hour: number) => cells.find((c) => c.hour === hour * 60)!;
      expect(at(10).starting.map(({ item }) => item.id)).toEqual(['b', 'a']);
      expect(at(10).free.map((f) => [f.person.id, f.from, f.until])).toEqual([['laura', 600, 630]]);
      expect(at(11).going.map(({ item }) => item.id)).toEqual(['b', 'a']);
      expect(at(11).full).toBe(false);
      // Nobody works from 14:00 to 16:00, and there is nothing written.
      expect(at(14)).toBeUndefined();
      expect(at(17).starting.map(({ item }) => item.id)).toEqual(['c']);
      const late = hourCells({
        agendas: all,
        hours: { from: 600, to: 1200 },
        day,
        now: { date: day, minutes: 660 },
        least: 60,
      });
      expect(late[0]).toMatchObject({ past: true, full: false });
    });

    it('says how each person is for an appointment', () => {
      const state = (i: number, start: number, does = true) =>
        staffState(all[i]!, does, { start, end: start + 30 });
      expect(state(0, 600)).toBe('free');
      expect(state(0, 645)).toBe('busy');
      expect(state(1, 960)).toBe('off');
      expect(state(0, 600, false)).toBe('other');
    });
  });
});
