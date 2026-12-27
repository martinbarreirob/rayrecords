import {
  addDays,
  fromMinutes,
  openingHours,
  overlaps,
  stayAt,
  toMinutes,
  weekdayIndex,
  type Appointment,
  type AppointmentSettings,
} from '@rayrecords/shared';

/** Pure logic of the agenda: which days and hours it draws and where each appointment goes. */

export type AgendaView = 'day' | 'week';

export const AGENDA_VIEW_KEY = 'rayrecords.appointments.view';

/** Height of a minute. A 20-minute appointment is tall enough for its time and its client. */
export const PX_PER_MINUTE = 1.5;

/** The days on screen: the one picked, or its week from Monday. */
export function agendaDays(date: string, view: AgendaView): string[] {
  if (view === 'day') return [date];
  const monday = addDays(date, -weekdayIndex(date));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/**
 * The whole hours to draw: the opening hours of the days (a usual working day when all are closed)
 * and whatever is outside them.
 */
export function agendaHours(
  settings: Pick<AppointmentSettings, 'week' | 'exceptions'>,
  days: readonly string[],
  appointments: readonly Pick<Appointment, 'time' | 'minutes'>[],
): { from: number; to: number } {
  const open = days.flatMap((day) =>
    openingHours(settings, day).map((r) => ({ start: toMinutes(r.start), end: toMinutes(r.end) })),
  );
  if (open.length === 0) open.push({ start: 9 * 60, end: 20 * 60 });
  const stays = [...open, ...appointments.map((a) => stayAt(a.time, a.minutes))];
  const from = Math.floor(Math.min(...stays.map((s) => s.start)) / 60) * 60;
  const to = Math.ceil(Math.max(...stays.map((s) => s.end)) / 60) * 60;
  return { from, to: Math.min(1440, to) };
}

export interface PlacedAppointment {
  item: Appointment;
  /** Minutes from the top of the grid, and the minutes it lasts. */
  top: number;
  height: number;
  /** Which of the `lanes` columns it takes, when several overlap. */
  lane: number;
  lanes: number;
}

/** The appointments of one day, side by side where they overlap. */
export function placeAppointments(
  items: readonly Appointment[],
  gridStart: number,
): PlacedAppointment[] {
  const sorted = [...items].sort(
    (a, b) => a.time.localeCompare(b.time) || b.minutes - a.minutes || a.id.localeCompare(b.id),
  );
  const placed: PlacedAppointment[] = [];
  let group: PlacedAppointment[] = [];
  let groupEnd = -1;
  const close = () => {
    const lanes = Math.max(0, ...group.map((p) => p.lane + 1));
    for (const p of group) p.lanes = lanes;
    group = [];
  };
  for (const item of sorted) {
    const stay = stayAt(item.time, item.minutes);
    if (stay.start >= groupEnd) close();
    const taken = new Set(
      group.filter((p) => overlaps(stay, stayAt(p.item.time, p.item.minutes))).map((p) => p.lane),
    );
    let lane = 0;
    while (taken.has(lane)) lane++;
    const entry = { item, top: stay.start - gridStart, height: item.minutes, lane, lanes: 1 };
    group.push(entry);
    placed.push(entry);
    groupEnd = Math.max(group.length === 1 ? 0 : groupEnd, stay.end);
  }
  close();
  return placed;
}

/** The start for a press at `minutes` of the day: the slot it falls in. */
export function slotAt(minutes: number, slotMinutes: number): string {
  const slot = Math.floor(minutes / slotMinutes) * slotMinutes;
  return fromMinutes(Math.min(1440 - 5, Math.max(0, slot)));
}

/** «10:00–10:45». */
export function timeSpan(item: Pick<Appointment, 'time' | 'minutes'>): string {
  return `${item.time}–${fromMinutes(toMinutes(item.time) + item.minutes)}`;
}

/** «45 min», «1 h», «1 h 30 min». */
export function durationLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h > 0 && `${h} h`, (m > 0 || h === 0) && `${m} min`].filter(Boolean).join(' ');
}

/** What an appointment is called on the grid: its client, or what a block is for. */
export function itemTitle(item: Pick<Appointment, 'kind' | 'name'>): string {
  return item.name || (item.kind === 'block' ? 'Ocupado' : 'Sin nombre');
}
