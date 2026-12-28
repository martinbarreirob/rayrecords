import {
  ACTIVE_RESERVATION_STATUSES,
  fromMinutes,
  tableSetKey,
  toMinutes,
  type AssignResponse,
  type AssignStatsDto,
  type LayoutSuggestionDto,
  type PlanData,
  type Reservation,
  type RestaurantService,
  type Table,
} from '@rayrecords/shared';
import type { CanvasGhost, TableState } from './plan-canvas-logic';

/**
 * Pure logic of the service screen (no Angular): the state of each table at a moment, the
 * timeline (a row per table, a bar per reservation), the proposal of the planner as a diff with the
 * book, and the figures of a layout suggestion.
 */

/** A table is «por liberar» this many minutes before its party is due to leave. */
export const RELEASING_MINUTES = 15;
/** A table is shown «reservada» from this many minutes before its party arrives. */
export const RESERVED_AHEAD_MINUTES = 30;

export const TABLE_STATE_LABELS: Readonly<Record<TableState, string>> = {
  free: 'Libre',
  reserved: 'Reservada',
  seated: 'Ocupada',
  releasing: 'Por liberar',
};

type Booked = Pick<
  Reservation,
  'id' | 'time' | 'durationMinutes' | 'status' | 'tableIds' | 'name' | 'partySize'
>;

/** The active reservations holding a table at `minute` (minutes since midnight), per table. */
function holding(reservations: readonly Booked[], minute: number): Map<string, Booked> {
  const byTable = new Map<string, Booked>();
  for (const r of reservations) {
    if (!ACTIVE_RESERVATION_STATUSES.includes(r.status)) continue;
    const start = toMinutes(r.time);
    const end = start + r.durationMinutes;
    // A seated party holds its table until it is marked finished, even past its planned end.
    const over = minute >= end && r.status !== 'seated';
    if (minute < start - RESERVED_AHEAD_MINUTES || over) continue;
    for (const id of r.tableIds) {
      const current = byTable.get(id);
      // The party at the table wins over one still to come.
      if (!current || toMinutes(current.time) > start) byTable.set(id, r);
    }
  }
  return byTable;
}

/**
 * How each table is at `time`: «ocupada» while a party is planned to be there (seated, or due and
 * not yet seated: «reservada»), «por liberar» in its last 15 minutes, «reservada» from half an hour
 * before a party arrives, «libre» otherwise. A seated party past its end stays «por liberar» until
 * it is marked finished.
 */
export function tableStatesAt(
  plan: Pick<PlanData, 'tables'>,
  reservations: readonly Booked[],
  time: string,
): Record<string, TableState> {
  const minute = toMinutes(time);
  const byTable = holding(reservations, minute);
  const states: Record<string, TableState> = {};
  for (const t of plan.tables) {
    const r = byTable.get(t.id);
    if (!r) {
      states[t.id] = 'free';
      continue;
    }
    const start = toMinutes(r.time);
    const end = start + r.durationMinutes;
    if (minute < start) states[t.id] = 'reserved';
    // Its last minutes, or a seated party past its planned end: due to leave.
    else if (end - minute <= RELEASING_MINUTES) states[t.id] = 'releasing';
    else states[t.id] = r.status === 'seated' ? 'seated' : 'reserved';
  }
  return states;
}

/** The party shown on each table at `time`: «Ana · 4». */
export function tableNotesAt(
  reservations: readonly Booked[],
  time: string,
): Record<string, string> {
  const notes: Record<string, string> = {};
  for (const [tableId, r] of holding(reservations, toMinutes(time))) {
    const first = r.name.split(/\s+/)[0] ?? r.name;
    notes[tableId] = `${first.slice(0, 10)} · ${r.partySize}`;
  }
  return notes;
}

/** Labels in natural order: 2 before 10, then letters. */
export function compareLabels(a: string, b: string): number {
  return a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
}

export interface TimelineBar {
  reservationId: string;
  /** Where it starts and how wide it is, as percentages of the service window. */
  left: number;
  width: number;
  label: string;
  status: Reservation['status'];
  /** Several tables: the same bar on each of their rows, marked as joined («4+5»). */
  joined: string;
}

export interface TimelineRow {
  table: Table;
  bars: TimelineBar[];
}

/** The window of a service the timeline covers: from its start to its end (at least 1 hour). */
export function serviceWindow(service: Pick<RestaurantService, 'start' | 'end'>): {
  start: number;
  end: number;
} {
  const start = toMinutes(service.start);
  return { start, end: Math.max(start + 60, toMinutes(service.end)) };
}

/**
 * One row per table (in label order) with a bar per active or finished reservation on it. A bar is
 * clipped to the service window; a reservation on several tables shows on each of their rows.
 */
export function timelineRows(
  plan: Pick<PlanData, 'tables'>,
  reservations: readonly Booked[],
  service: Pick<RestaurantService, 'start' | 'end'>,
): TimelineRow[] {
  const { start, end } = serviceWindow(service);
  const span = end - start;
  const labels = new Map(plan.tables.map((t) => [t.id, t.label]));
  const shown = reservations.filter(
    (r) => ACTIVE_RESERVATION_STATUSES.includes(r.status) || r.status === 'finished',
  );
  return [...plan.tables]
    .sort((a, b) => compareLabels(a.label, b.label))
    .map((table) => ({
      table,
      bars: shown
        .filter((r) => r.tableIds.includes(table.id))
        .map((r) => {
          const from = Math.max(start, toMinutes(r.time));
          const to = Math.min(end, toMinutes(r.time) + r.durationMinutes);
          return {
            reservationId: r.id,
            left: ((from - start) / span) * 100,
            width: (Math.max(0, to - from) / span) * 100,
            label: `${r.time} ${r.name} · ${r.partySize}`,
            status: r.status,
            joined:
              r.tableIds.length > 1 ? r.tableIds.map((id) => labels.get(id) ?? id).join('+') : '',
          };
        }),
    }));
}

/** The hours marked over the timeline, as `HH:00` with their position. */
export function hourTicks(service: Pick<RestaurantService, 'start' | 'end'>): {
  label: string;
  left: number;
}[] {
  const { start, end } = serviceWindow(service);
  const ticks: { label: string; left: number }[] = [];
  for (let m = Math.ceil(start / 60) * 60; m <= end; m += 60) {
    ticks.push({ label: fromMinutes(m), left: ((m - start) / (end - start)) * 100 });
  }
  return ticks;
}

/** Where `time` falls in the timeline, as a percentage (clamped). */
export function timePosition(
  time: string,
  service: Pick<RestaurantService, 'start' | 'end'>,
): number {
  const { start, end } = serviceWindow(service);
  return Math.min(100, Math.max(0, ((toMinutes(time) - start) / (end - start)) * 100));
}

export type ProposalChange = 'new' | 'change' | 'lose' | 'same' | 'fixed';

export interface ProposalRow {
  reservation: Reservation;
  before: string[];
  after: string[];
  change: ProposalChange;
  reason: string;
}

export const PROPOSAL_BADGES: Readonly<Record<ProposalChange, { label: string; tone: string }>> = {
  new: { label: 'nueva', tone: 'success' },
  change: { label: 'cambia', tone: 'warning' },
  lose: { label: 'pierde la mesa', tone: 'danger' },
  same: { label: 'igual', tone: '' },
  fixed: { label: 'fija', tone: 'accent' },
};

/**
 * Whether applying the proposal takes its tables from a reservation it leaves unseated: the API
 * clears the tables of every reservation left without one unless it was locked by hand.
 */
function losesTables(reservation: Reservation): boolean {
  return reservation.tableIds.length > 0 && !reservation.locked;
}

/**
 * The proposal against the book: each reservation with its tables now and proposed, marked «nueva»
 * (it had none), «cambia», «pierde la mesa» (left unseated: applying clears its tables), «igual» or
 * «fija» (seated or locked by hand), changes first.
 */
export function proposalRows(
  reservations: readonly Reservation[],
  result: Pick<AssignResponse, 'assignments'> & Partial<Pick<AssignResponse, 'unseated'>>,
): ProposalRow[] {
  const byId = new Map(reservations.map((r) => [r.id, r]));
  const order: Record<ProposalChange, number> = { new: 0, change: 1, lose: 2, same: 3, fixed: 4 };
  const assigned = result.assignments.flatMap((a): ProposalRow[] => {
    const reservation = byId.get(a.reservationId);
    if (!reservation) return [];
    const before = [...reservation.tableIds];
    const change: ProposalChange = a.fixed
      ? 'fixed'
      : before.length === 0
        ? 'new'
        : tableSetKey(before) === tableSetKey(a.tableIds)
          ? 'same'
          : 'change';
    return [{ reservation, before, after: a.tableIds, change, reason: a.reason }];
  });
  const lost = (result.unseated ?? []).flatMap((u): ProposalRow[] => {
    const reservation = byId.get(u.reservationId);
    if (!reservation || !losesTables(reservation)) return [];
    return [
      {
        reservation,
        before: [...reservation.tableIds],
        after: [],
        change: 'lose',
        reason: u.reason,
      },
    ];
  });
  return [...assigned, ...lost].sort(
    (a, b) =>
      order[a.change] - order[b.change] || a.reservation.time.localeCompare(b.reservation.time),
  );
}

/** How many reservations applying the proposal would change (new, moved or losing their tables). */
export function proposalChanges(rows: readonly ProposalRow[]): number {
  return rows.filter((r) => r.change === 'new' || r.change === 'change' || r.change === 'lose')
    .length;
}

/** A reservation the proposal leaves without a table: who it is, why, and what it would lose. */
export interface UnseatedRow {
  id: string;
  reservation: Reservation | null;
  reason: string;
  alternatives: string[];
  /** The tables applying takes from it (empty when it had none or is locked). */
  loses: string[];
}

export function unseatedRows(
  reservations: readonly Reservation[],
  result: Pick<AssignResponse, 'unseated'>,
): UnseatedRow[] {
  const byId = new Map(reservations.map((r) => [r.id, r]));
  return result.unseated
    .map((u) => {
      const reservation = byId.get(u.reservationId) ?? null;
      return {
        id: u.reservationId,
        reservation,
        reason: u.reason,
        alternatives: u.alternatives,
        loses: reservation && losesTables(reservation) ? [...reservation.tableIds] : [],
      };
    })
    .sort((a, b) => (a.reservation?.time ?? '').localeCompare(b.reservation?.time ?? ''));
}

/** The ghosts of the tables a layout suggestion moves: where they stand now. */
export function suggestionGhosts(suggestion: Pick<LayoutSuggestionDto, 'moves'>): CanvasGhost[] {
  const last = new Map<string, CanvasGhost>();
  // A table moved twice keeps its first position as the ghost.
  for (const move of suggestion.moves) {
    if (!last.has(move.tableId)) last.set(move.tableId, { tableId: move.tableId, ...move.from });
  }
  return [...last.values()];
}

export interface StatLine {
  label: string;
  before: string;
  after: string;
  /** Whether the change is for the better, worse or nothing. */
  trend: 'better' | 'worse' | 'same';
}

const percent = (value: number) => `${Math.round(value * 100)} %`;
const decimal = (value: number) => value.toFixed(1).replace('.', ',');

/** The figures of a layout suggestion, before and after, with which way is better. */
export function statLines(before: AssignStatsDto, after: AssignStatsDto): StatLine[] {
  const trend = (a: number, b: number, higherIsBetter: boolean): StatLine['trend'] =>
    a === b ? 'same' : b > a === higherIsBetter ? 'better' : 'worse';
  return [
    {
      label: 'Comensales sentados',
      before: `${before.coversSeated} de ${before.coversTotal}`,
      after: `${after.coversSeated} de ${after.coversTotal}`,
      trend: trend(before.coversSeated, after.coversSeated, true),
    },
    {
      label: 'Sillas vacías por mesa',
      before: decimal(before.seatsWastedAvg),
      after: decimal(after.seatsWastedAvg),
      trend: trend(before.seatsWastedAvg, after.seatsWastedAvg, false),
    },
    {
      label: 'Mesas usadas',
      before: String(before.tablesUsed),
      after: String(after.tablesUsed),
      trend: 'same',
    },
    {
      label: 'Ocupación máxima',
      before: percent(before.peakOccupancy),
      after: percent(after.peakOccupancy),
      trend: trend(before.peakOccupancy, after.peakOccupancy, true),
    },
  ];
}

/** The moments of a service the slider offers: every 15 minutes from its start to its end. */
export function sliderTimes(
  service: Pick<RestaurantService, 'start' | 'end'>,
  step = 15,
): string[] {
  const { start, end } = serviceWindow(service);
  const times: string[] = [];
  for (let m = start; m <= end; m += step) times.push(fromMinutes(m));
  return times;
}

/** The slider's starting point: now if it is inside the service, else its start. */
export function initialTime(
  service: Pick<RestaurantService, 'start' | 'end'>,
  nowTime: string,
  isToday: boolean,
): string {
  const times = sliderTimes(service);
  if (!isToday) return times[0]!;
  const now = toMinutes(nowTime);
  const { start, end } = serviceWindow(service);
  if (now < start || now > end) return times[0]!;
  return fromMinutes(start + Math.floor((now - start) / 15) * 15);
}
