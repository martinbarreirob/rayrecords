import { DEFAULT_APPOINTMENT_SETTINGS, type Appointment } from '@rayrecords/shared';
import {
  agendaDays,
  agendaHours,
  durationLabel,
  placeAppointments,
  slotAt,
  timeSpan,
} from './agenda-logic';

const at = (id: string, time: string, minutes: number) => ({ id, time, minutes }) as Appointment;

describe('agenda logic', () => {
  it('the week starts on Monday', () => {
    expect(agendaDays('2027-01-17', 'week')[0]).toBe('2027-01-11');
    expect(agendaDays('2027-01-17', 'week')).toHaveLength(7);
    expect(agendaDays('2027-01-17', 'day')).toEqual(['2027-01-17']);
  });

  it('draws the opening hours, stretched by what is outside them', () => {
    const settings = DEFAULT_APPOINTMENT_SETTINGS;
    expect(agendaHours(settings, ['2027-01-11'], [])).toEqual({ from: 600, to: 1200 });
    expect(agendaHours(settings, ['2027-01-11'], [at('a', '08:40', 20)]).from).toBe(480);
    expect(agendaHours(settings, ['2027-01-17'], [])).toEqual({ from: 540, to: 1200 });
    expect(agendaHours(settings, ['2027-01-17'], [at('a', '15:00', 30)])).toEqual({
      from: 540,
      to: 1200,
    });
  });

  it('puts overlapping appointments side by side and the rest at full width', () => {
    const placed = placeAppointments(
      [
        at('a', '10:00', 60),
        at('b', '10:30', 30),
        at('c', '10:45', 30),
        at('d', '11:00', 30),
        at('e', '12:00', 30),
      ],
      600,
    );
    const lanes = Object.fromEntries(placed.map((p) => [p.item.id, [p.lane, p.lanes]]));
    expect(lanes).toEqual({ a: [0, 3], b: [1, 3], c: [2, 3], d: [0, 3], e: [0, 1] });
    expect(placed.find((p) => p.item.id === 'e')!.top).toBe(120);
  });

  it('writes spans and lengths, and snaps a press to its slot', () => {
    expect(timeSpan(at('a', '10:45', 30))).toBe('10:45–11:15');
    expect([20, 60, 90].map(durationLabel)).toEqual(['20 min', '1 h', '1 h 30 min']);
    expect(slotAt(629, 15)).toBe('10:15');
  });
});
