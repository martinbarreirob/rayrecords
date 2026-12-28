import { describe, expect, it } from 'vitest';
import {
  ZOOM_DEFAULT,
  availabilityMessage,
  boardServiceOf,
  boardServices,
  bookTotals,
  buildBoard,
  clampZoom,
  currentService,
  dayLabel,
  defaultSlot,
  groupByTime,
  matchesQuery,
  matchesStatus,
  needsLabels,
  nowTimeIn,
  parseZoom,
  partyLabel,
  reservationsLabel,
  slotNewTime,
  slotOf,
  slotStats,
  slotTimes,
  statusActions,
  statusDoneMessage,
  tableChoiceLabel,
  tableChoices,
  tableLabels,
  tablesLabel,
  takesRoom,
  zoomBounds,
} from './reservations-logic';
import { SETTINGS, planData, reservation, table } from './restaurant-testing';

describe('filters and search', () => {
  it('matches by status, the active ones together', () => {
    expect(matchesStatus({ status: 'seated' }, 'active')).toBe(true);
    expect(matchesStatus({ status: 'finished' }, 'active')).toBe(false);
    expect(matchesStatus({ status: 'no_show' }, 'no_show')).toBe(true);
    expect(matchesStatus({ status: 'cancelled' }, 'all')).toBe(true);
  });

  it('searches every word in name, phone or email, without accents or spaces in phones', () => {
    const r = { name: 'María Peña', phone: '600 123 456', email: 'maria@ejemplo.com' };
    expect(matchesQuery(r, 'pena')).toBe(true);
    expect(matchesQuery(r, 'MARIA pe')).toBe(true);
    expect(matchesQuery(r, '600123')).toBe(true);
    expect(matchesQuery(r, 'ejemplo')).toBe(true);
    expect(matchesQuery(r, 'lopez')).toBe(false);
    expect(matchesQuery(r, '  ')).toBe(true);
  });
});

describe('grouping and totals', () => {
  it('groups by time in order, with the covers of each time', () => {
    const groups = groupByTime([
      reservation({ time: '21:30', partySize: 2 }),
      reservation({ time: '21:00', partySize: 4, createdAt: '2026-12-02T00:00:00.000Z' }),
      reservation({ time: '21:00', partySize: 6, createdAt: '2026-12-01T00:00:00.000Z' }),
    ]);
    expect(groups.map((g) => [g.time, g.items.length, g.covers])).toEqual([
      ['21:00', 2, 10],
      ['21:30', 1, 2],
    ]);
    expect(groups[0]!.items[0]!.partySize).toBe(6);
  });

  it('counts the reservations and covers still expected or seated', () => {
    expect(
      bookTotals([
        reservation({ status: 'confirmed', partySize: 4 }),
        reservation({ status: 'seated', partySize: 2 }),
        reservation({ status: 'cancelled', partySize: 8 }),
      ]),
    ).toEqual({ reservations: 2, covers: 6 });
  });
});

describe('status actions', () => {
  const ids = (actions: ReturnType<typeof statusActions>) => actions.map((a) => a.status);

  it('follows the allowed transitions, the main one first', () => {
    expect(ids(statusActions({ status: 'pending' }))).toEqual([
      'confirmed',
      'cancelled',
      'no_show',
    ]);
    const confirmed = statusActions({ status: 'confirmed' });
    expect(ids(confirmed)).toEqual(['seated', 'cancelled', 'no_show']);
    expect(confirmed[0]).toMatchObject({ label: 'Sentar', primary: true });
    expect(confirmed[1]).toMatchObject({ label: 'Cancelar', danger: true });
    expect(confirmed[2]).not.toHaveProperty('danger');
    expect(ids(statusActions({ status: 'seated' }))).toEqual(['finished']);
    expect(ids(statusActions({ status: 'finished' }))).toEqual([]);
  });

  it('offers to undo a change made today, saying where it goes back to', () => {
    const now = new Date('2026-12-09T21:00:00Z');
    const actions = statusActions(
      { status: 'no_show', previousStatus: 'confirmed', statusChangedAt: '2026-12-09T20:30:00Z' },
      now,
    );
    expect(actions).toEqual([
      { status: 'undo', label: 'Deshacer (volver a confirmada)', icon: 'arrow-back-up' },
    ]);
  });

  it('no undo for a change of another day (the API refuses it), nor without its date', () => {
    const now = new Date('2026-12-09T09:00:00Z');
    expect(
      statusActions(
        { status: 'no_show', previousStatus: 'confirmed', statusChangedAt: '2026-12-08T22:00:00Z' },
        now,
      ),
    ).toEqual([]);
    expect(statusActions({ status: 'no_show', previousStatus: 'confirmed' }, now)).toEqual([]);
    // 23:30 UTC on the 8th is 00:30 on the 9th in Madrid: today there, so it can be undone.
    expect(
      statusActions(
        { status: 'no_show', previousStatus: 'confirmed', statusChangedAt: '2026-12-08T23:30:00Z' },
        now,
      ),
    ).toEqual([{ status: 'undo', label: 'Deshacer (volver a confirmada)', icon: 'arrow-back-up' }]);
  });

  it('says what was done', () => {
    expect(statusDoneMessage('Ana', 'seated')).toBe('Ana: sentados.');
    expect(statusDoneMessage('Ana', 'undo')).toBe('Cambio deshecho: Ana.');
  });
});

describe('labels', () => {
  it('needs, tables and parties', () => {
    expect(needsLabels({ accessible: true, highChair: true, vip: false })).toEqual([
      'Accesible',
      'Trona',
    ]);
    expect(tableLabels(planData(), ['t1', 't2'])).toBe('1+2');
    expect(tableLabels(planData(), ['gone'])).toBe('gone');
    expect(tableLabels(null, [])).toBe('');
    expect(partyLabel(1)).toBe('1 persona');
    expect(partyLabel(6)).toBe('6 personas');
  });

  it('names the day relative to today', () => {
    expect(dayLabel('2026-12-09', '2026-12-09')).toBe('Hoy · miércoles 9 dic');
    expect(dayLabel('2026-12-10', '2026-12-09')).toBe('Mañana · jueves 10 dic');
    expect(dayLabel('2026-12-08', '2026-12-09')).toBe('Ayer · martes 8 dic');
    expect(dayLabel('2026-12-24', '2026-12-09')).toBe('Jueves 24 dic');
  });

  it('reads the clock of a time zone', () => {
    expect(nowTimeIn('Europe/Madrid', new Date('2026-12-09T20:05:00Z'))).toBe('21:05');
  });
});

describe('availability message', () => {
  const base = { serviceId: 'cena', durationMinutes: 105, reason: '' };

  it('fits, with the table it would get', () => {
    expect(
      availabilityMessage({ ...base, fits: true, tableIds: ['t2'], alternatives: [] }, planData()),
    ).toEqual({
      fits: true,
      text: 'Hay sitio (mesa 2)',
    });
  });

  it('does not fit: offers the nearest times', () => {
    expect(
      availabilityMessage(
        { ...base, fits: false, tableIds: [], alternatives: ['21:00', '21:15'] },
        planData(),
      ),
    ).toEqual({ fits: false, text: 'No cabe: prueba a las 21:00 y 21:15' });
    expect(
      availabilityMessage({ ...base, fits: false, tableIds: [], alternatives: [] }, null).text,
    ).toBe('No cabe en este servicio');
    expect(
      availabilityMessage(
        { ...base, serviceId: null, fits: false, tableIds: [], alternatives: [] },
        null,
      ).text,
    ).toBe('A esa hora no hay servicio');
  });
});

describe('current service', () => {
  it('is the one on now, else the next one, else the last', () => {
    expect(currentService(SETTINGS.services, '14:00')?.id).toBe('comida');
    expect(currentService(SETTINGS.services, '18:00')?.id).toBe('cena');
    expect(currentService(SETTINGS.services, '10:00')?.id).toBe('comida');
    expect(currentService(SETTINGS.services, '23:59')?.id).toBe('cena');
  });
});

describe('table choices', () => {
  // t1 and t2 touch (a combination), t3 stands apart.
  const plan = planData({ tables: [table('t1', 2, 2), table('t2', 2.8, 2), table('t3', 6, 6)] });
  const target = { date: '2026-12-09', time: '21:00', durationMinutes: 90, partySize: 4 };

  it('lists tables and combinations, free and fitting first', () => {
    // A couple: a table alone fits, the join (from one more than a table alone) does not.
    const choices = tableChoices(plan, SETTINGS, [], { ...target, partySize: 2 });
    expect(choices.map((c) => c.label)).toContain('1+2');
    expect(choices[0]).toMatchObject({ fits: true, busyWith: null });
    expect(choices.find((c) => c.label === '1+2')!.fits).toBe(false);
  });

  it('marks a table held at an overlapping time (with the buffer), not its own or another day', () => {
    const book = [
      reservation({ id: 'x'.repeat(24), name: 'Eva', time: '22:30', tableIds: ['t3'] }),
      reservation({ name: 'Otro día', date: '2026-12-10', time: '21:00', tableIds: ['t1'] }),
      reservation({ name: 'Cancelada', time: '21:00', tableIds: ['t2'], status: 'cancelled' }),
    ];
    const choices = tableChoices(plan, SETTINGS, book, target);
    const t3 = choices.find((c) => c.label === '3')!;
    // 21:00 + 90 + 15 min buffer ends at 22:45: Eva at 22:30 overlaps.
    expect(t3.busyWith).toMatchObject({ name: 'Eva', time: '22:30' });
    expect(tableChoiceLabel(t3)).toBe('Mesa 3 · 2 a 4 personas · ocupada por Eva (22:30)');
    expect(choices.find((c) => c.label === '1')!.busyWith).toBeNull();
    expect(choices.find((c) => c.label === '2')!.busyWith).toBeNull();
    // Editing Eva herself: her own table is free for her.
    const mine = tableChoices(plan, SETTINGS, book, { ...target, id: 'x'.repeat(24) });
    expect(mine.find((c) => c.label === '3')!.busyWith).toBeNull();
  });
});

describe('zoom levels', () => {
  it('keeps the level within the window: 1 to 4, a phone 3 to 4', () => {
    expect(ZOOM_DEFAULT).toBe(3);
    expect(clampZoom(0)).toBe(1);
    expect(clampZoom(5)).toBe(4);
    expect(clampZoom(2)).toBe(2);
    expect(clampZoom(1, true)).toBe(3);
    expect(clampZoom(4, true)).toBe(4);
    expect(clampZoom(Number.NaN)).toBe(3);
    expect(zoomBounds()).toEqual({ min: 1, max: 4 });
    expect(zoomBounds(true)).toEqual({ min: 3, max: 4 });
  });

  it('reads the remembered level, the default when missing or wrong', () => {
    expect(parseZoom('1')).toBe(1);
    expect(parseZoom('4')).toBe(4);
    expect(parseZoom(null)).toBe(3);
    expect(parseZoom('')).toBe(3);
    expect(parseZoom('7')).toBe(3);
    expect(parseZoom('2.5')).toBe(3);
    expect(parseZoom('grande')).toBe(3);
  });
});

describe('board by service and half hour', () => {
  const services = boardServices(SETTINGS.services);

  it('takes the services of the settings in time order with their half hours', () => {
    expect(services.map((s) => s.id)).toEqual(['comida', 'cena']);
    const reversed = boardServices([...SETTINGS.services].reverse());
    expect(reversed.map((s) => s.id)).toEqual(['comida', 'cena']);
    // Cena 20:00 to a last seating at 22:45: six half hours, the last one 22:30.
    expect(slotTimes(services[1]!)).toEqual(['20:00', '20:30', '21:00', '21:30', '22:00', '22:30']);
    // A service starting at 13:15 opens with the 13:00 half hour.
    expect(slotTimes({ start: '13:15', lastSeating: '14:00' })).toEqual([
      '13:00',
      '13:30',
      '14:00',
    ]);
    expect(slotOf('21:15')).toBe('21:00');
    expect(slotOf('21:45')).toBe('21:30');
    expect(slotOf('21:30')).toBe('21:30');
  });

  it('without services makes up lunch and dinner split at 17:00 from the day', () => {
    expect(boardServices([], [{ time: '13:30' }, { time: '14:45' }, { time: '21:15' }])).toEqual([
      { id: 'comida', name: 'Comida', start: '13:30', lastSeating: '14:45' },
      { id: 'cena', name: 'Cena', start: '21:15', lastSeating: '21:15' },
    ]);
    expect(boardServices([]).map((s) => [s.start, s.lastSeating])).toEqual([
      ['13:00', '15:30'],
      ['20:00', '22:30'],
    ]);
  });

  it('puts a reservation in its service, else the one of its time, else the nearest', () => {
    expect(boardServiceOf(services, { time: '21:00', serviceId: 'cena' })?.id).toBe('cena');
    expect(boardServiceOf(services, { time: '14:00', serviceId: 'gone' })?.id).toBe('comida');
    // Forced at 17:30: 2 h after the last seating of lunch, 2 h 30 before dinner.
    expect(boardServiceOf(services, { time: '17:30', serviceId: 'gone' })?.id).toBe('comida');
    expect(boardServiceOf(services, { time: '23:30', serviceId: 'gone' })?.id).toBe('cena');
  });

  it('lays every slot, empty ones too, in time order and by creation inside a slot', () => {
    const board = buildBoard(services, [
      reservation({ name: 'Tarde', time: '21:15', createdAt: '2026-12-01T00:00:00.000Z' }),
      reservation({ name: 'Antes', time: '21:00', createdAt: '2026-12-02T00:00:00.000Z' }),
      reservation({ name: 'Mismo', time: '21:00', createdAt: '2026-12-01T00:00:00.000Z' }),
      reservation({ name: 'Comida', time: '14:00', serviceId: 'comida' }),
      reservation({ name: 'Forzada', time: '23:15', serviceId: 'cena' }),
    ]);
    const names = (id: string) =>
      board
        .find((b) => b.id === id)!
        .slots.map((s) => [s.time, s.items.map((r) => r.name)] as const);
    expect(names('comida')).toContainEqual(['14:00', ['Comida']]);
    expect(names('cena')).toEqual([
      ['20:00', []],
      ['20:30', []],
      ['21:00', ['Mismo', 'Antes', 'Tarde']],
      ['21:30', []],
      ['22:00', []],
      ['22:30', []],
      // Out of the service's slots (forced): a slot of its own, in order.
      ['23:00', ['Forzada']],
    ]);
  });

  it('counts a slot: arrivals and covers without cancelled or no-shows, tables in use', () => {
    const day = [
      reservation({ time: '20:00', partySize: 2, durationMinutes: 90, tableIds: ['t1'] }),
      reservation({ time: '21:00', partySize: 4, tableIds: ['t2'], status: 'seated' }),
      reservation({ time: '21:15', partySize: 3, tableIds: ['t3', 't4'] }),
      reservation({ time: '21:00', partySize: 8, tableIds: ['t5'], status: 'cancelled' }),
      reservation({ time: '21:00', partySize: 6, tableIds: ['t6'], status: 'no_show' }),
      reservation({ time: '21:00', partySize: 2, tableIds: [] }),
    ];
    const [board] = buildBoard([services[1]!], day);
    const at = (time: string) => board!.slots.find((s) => s.time === time)!;
    // 20:00 + 90 min still holds t1 until 21:30.
    expect(slotStats(at('21:00'), day)).toEqual({ reservations: 3, covers: 9, tables: 4 });
    expect(slotStats(at('20:00'), day)).toEqual({ reservations: 1, covers: 2, tables: 1 });
    expect(slotStats(at('22:30'), day)).toEqual({ reservations: 0, covers: 0, tables: 3 });
    expect(takesRoom({ status: 'finished' })).toBe(true);
    expect(takesRoom({ status: 'no_show' })).toBe(false);
    expect(reservationsLabel(1)).toBe('1 reserva');
    expect(reservationsLabel(0)).toBe('0 reservas');
    expect(tablesLabel(1)).toBe('1 mesa');
    expect(tablesLabel(3)).toBe('3 mesas');
  });

  it('adds from a slot at its time, kept inside the service', () => {
    expect(slotNewTime('21:30', services[1])).toBe('21:30');
    expect(slotNewTime('13:00', { start: '13:15', lastSeating: '15:30' })).toBe('13:15');
    expect(slotNewTime('23:00', services[1])).toBe('22:45');
    expect(slotNewTime('21:30', undefined)).toBe('21:30');
  });

  it('opens a phone on the slot going on now, else the first with reservations', () => {
    const slots = [
      { time: '20:00', items: [] },
      { time: '20:30', items: [1] },
      { time: '21:00', items: [] },
    ];
    expect(defaultSlot(slots, '20:40')).toBe('20:30');
    expect(defaultSlot(slots, '19:00')).toBe('20:00');
    expect(defaultSlot(slots, '23:00')).toBe('20:30');
    expect(defaultSlot(slots, null)).toBe('20:30');
    expect(defaultSlot([{ time: '13:00', items: [] }], null)).toBe('13:00');
    expect(defaultSlot([], null)).toBeUndefined();
  });
});
