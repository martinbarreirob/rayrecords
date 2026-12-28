import {
  ACTIVE_RESERVATION_STATUSES,
  DEFAULT_TIME_ZONE,
  RESERVATION_STATUS_LABELS,
  RESERVATION_TRANSITIONS,
  fromMinutes,
  seatingOptions,
  stayOf,
  toMinutes,
  todayIn,
  type Availability,
  type PlanData,
  type Reservation,
  type ReservationNeeds,
  type ReservationSource,
  type ReservationStatus,
  type RestaurantService,
  type RestaurantSettings,
} from '@rayrecords/shared';
import { capital, dayParts, joinSpanish, relativeDayWord } from '../../core/day-labels';
import { normalizeText } from '../../core/text';
import type { IconName } from '../../core/ui/tabler-icons.generated';

/**
 * Pure logic of the reservation book (no Angular): grouping, filters, the status actions a
 * reservation offers, labels and the availability message. The page only draws them.
 */

export type StatusFilter = 'all' | 'active' | ReservationStatus;

export const SOURCE_LABELS: Readonly<Record<ReservationSource, string>> = {
  phone: 'Teléfono',
  walk_in: 'Sin reserva',
  web: 'Web',
  other: 'Otro',
};

/** The badge colour of each status (`.badge` modifiers). */
export const STATUS_BADGE: Readonly<Record<ReservationStatus, string>> = {
  pending: 'warning',
  confirmed: 'accent dot',
  seated: 'success',
  finished: '',
  no_show: 'danger',
  cancelled: '',
};

export function matchesStatus(r: Pick<Reservation, 'status'>, filter: StatusFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'active') return ACTIVE_RESERVATION_STATUSES.includes(r.status);
  return r.status === filter;
}

/** Whether every word of `query` is in the name, phone or email (spaces in phones ignored). */
export function matchesQuery(
  r: Pick<Reservation, 'name' | 'phone' | 'email'>,
  query: string,
): boolean {
  const words = normalizeText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalizeText(
    `${r.name} ${r.phone ?? ''} ${(r.phone ?? '').replace(/\s+/g, '')} ${r.email ?? ''}`,
  );
  return words.every((word) => haystack.includes(word));
}

/** Reservations grouped by their time, in time order (and by creation inside a time). */
export function groupByTime<T extends Pick<Reservation, 'time' | 'createdAt' | 'partySize'>>(
  reservations: readonly T[],
): { time: string; items: T[]; covers: number }[] {
  const sorted = [...reservations].sort(
    (a, b) => a.time.localeCompare(b.time) || a.createdAt.localeCompare(b.createdAt),
  );
  const groups: { time: string; items: T[]; covers: number }[] = [];
  for (const r of sorted) {
    const last = groups[groups.length - 1];
    if (last && last.time === r.time) {
      last.items.push(r);
      last.covers += r.partySize;
    } else groups.push({ time: r.time, items: [r], covers: r.partySize });
  }
  return groups;
}

/** Totals for the header: reservations and covers still expected or at the table. */
export function bookTotals(reservations: readonly Pick<Reservation, 'status' | 'partySize'>[]): {
  reservations: number;
  covers: number;
} {
  const active = reservations.filter((r) => ACTIVE_RESERVATION_STATUSES.includes(r.status));
  return { reservations: active.length, covers: active.reduce((sum, r) => sum + r.partySize, 0) };
}

export interface StatusAction {
  status: ReservationStatus | 'undo';
  label: string;
  icon: IconName;
  /** The main action of the state (drawn first and stronger). */
  primary?: true;
  danger?: true;
}

const ACTION_LABELS: Readonly<Record<ReservationStatus, { label: string; icon: IconName }>> = {
  pending: { label: 'Pendiente', icon: 'clock' },
  confirmed: { label: 'Confirmar', icon: 'check' },
  seated: { label: 'Sentar', icon: 'armchair' },
  finished: { label: 'Terminar', icon: 'check' },
  no_show: { label: 'No vino', icon: 'user' },
  cancelled: { label: 'Cancelar', icon: 'x' },
};

/**
 * What a reservation can do from its state, in order: the allowed transitions (the first is the
 * main one) and «Deshacer» when the last change can still be undone.
 */
export function statusActions(
  r: Pick<Reservation, 'status' | 'previousStatus' | 'statusChangedAt'>,
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): StatusAction[] {
  const actions: StatusAction[] = RESERVATION_TRANSITIONS[r.status].map((status, index) => ({
    status,
    ...ACTION_LABELS[status],
    ...(index === 0 && status !== 'cancelled' && { primary: true as const }),
    ...(status === 'cancelled' && { danger: true as const }),
  }));
  // The API undoes only a change made today (in the restaurant's time zone).
  const today =
    !!r.statusChangedAt &&
    todayIn(timeZone, new Date(r.statusChangedAt)) === todayIn(timeZone, now);
  if (r.previousStatus && today) {
    actions.push({
      status: 'undo',
      label: `Deshacer (volver a ${RESERVATION_STATUS_LABELS[r.previousStatus].toLowerCase()})`,
      icon: 'arrow-back-up',
    });
  }
  return actions;
}

/** What a status change says when done. */
export function statusDoneMessage(name: string, status: ReservationStatus | 'undo'): string {
  switch (status) {
    case 'confirmed':
      return `Reserva de ${name} confirmada.`;
    case 'seated':
      return `${name}: sentados.`;
    case 'finished':
      return `${name}: mesa terminada.`;
    case 'no_show':
      return `${name}: marcada como no vino.`;
    case 'cancelled':
      return `Reserva de ${name} cancelada.`;
    case 'undo':
      return `Cambio deshecho: ${name}.`;
    default:
      return `Reserva de ${name} actualizada.`;
  }
}

export function needsLabels(needs: ReservationNeeds): string[] {
  return [
    ...(needs.accessible ? ['Accesible'] : []),
    ...(needs.highChair ? ['Trona'] : []),
    ...(needs.vip ? ['VIP'] : []),
  ];
}

/** «4+5» for the tables of a reservation (their ids when no longer in the plan). */
export function tableLabels(
  plan: Pick<PlanData, 'tables'> | null,
  tableIds: readonly string[],
): string {
  return tableIds.map((id) => plan?.tables.find((t) => t.id === id)?.label ?? id).join('+');
}

/** A way to seat a reservation by hand: a table alone or tables pushed together. */
export interface TableChoice {
  /** Canonical key of the tables (`tableSetKey`). */
  key: string;
  tableIds: string[];
  /** «4» or «4+5». */
  label: string;
  minCovers: number;
  maxCovers: number;
  /** The party is within its covers. */
  fits: boolean;
  /** Another active reservation of the day holding one of its tables at an overlapping time. */
  busyWith: Pick<Reservation, 'id' | 'name' | 'time' | 'partySize'> | null;
}

/**
 * The tables (and enabled combinations) a reservation could be given by hand, with their covers
 * and whether they are free while it stays (its time to its end plus the buffer), as the API
 * checks: fitting and free first, then by size. `book` is the day's reservations.
 */
export function tableChoices(
  plan: Pick<PlanData, 'tables' | 'combos'>,
  settings: Pick<RestaurantSettings, 'joinGapM' | 'maxComboTables' | 'bufferMinutes'>,
  book: readonly Reservation[],
  target: {
    id?: string;
    date: string;
    time: string;
    durationMinutes: number;
    partySize: number;
  },
): TableChoice[] {
  const mine = stayOf(target, settings.bufferMinutes);
  const others = book.filter(
    (r) =>
      r.id !== target.id &&
      r.date === target.date &&
      ACTIVE_RESERVATION_STATUSES.includes(r.status),
  );
  const holder = (tableIds: readonly string[]) =>
    others.find((r) => {
      if (!r.tableIds.some((id) => tableIds.includes(id))) return false;
      const theirs = stayOf(r, settings.bufferMinutes);
      return mine.start < theirs.end && theirs.start < mine.end;
    }) ?? null;
  return seatingOptions(plan, settings)
    .map((o): TableChoice => {
      const busy = holder(o.tableIds);
      return {
        key: o.key,
        tableIds: o.tableIds,
        label: tableLabels(plan, o.tableIds),
        minCovers: o.minCovers,
        maxCovers: o.maxCovers,
        fits: target.partySize >= o.minCovers && target.partySize <= o.maxCovers,
        busyWith: busy
          ? { id: busy.id, name: busy.name, time: busy.time, partySize: busy.partySize }
          : null,
      };
    })
    .sort(
      (a, b) =>
        Number(!(a.fits && !a.busyWith)) - Number(!(b.fits && !b.busyWith)) ||
        a.tableIds.length - b.tableIds.length ||
        a.maxCovers - b.maxCovers ||
        a.label.localeCompare(b.label, 'es', { numeric: true }),
    );
}

/** «Mesa 4 · 2 a 4 personas · libre», «Mesa 4+5 · 8 personas · ocupada por Ana (21:00)». */
export function tableChoiceLabel(choice: TableChoice): string {
  const covers =
    choice.minCovers === choice.maxCovers
      ? partyLabel(choice.maxCovers)
      : `${choice.minCovers} a ${choice.maxCovers} personas`;
  const state = choice.busyWith
    ? `ocupada por ${choice.busyWith.name} (${choice.busyWith.time})`
    : choice.fits
      ? 'libre'
      : 'libre, no es de su tamaño';
  return `Mesa ${choice.label} · ${covers} · ${state}`;
}

/** «1 persona», «6 personas». */
export function partyLabel(n: number): string {
  return `${n} ${n === 1 ? 'persona' : 'personas'}`;
}

/** The message of the live availability check of the reservation dialog. */
export function availabilityMessage(
  availability: Availability,
  plan: Pick<PlanData, 'tables'> | null,
): { fits: boolean; text: string } {
  if (availability.fits) {
    const tables = tableLabels(plan, availability.tableIds);
    return { fits: true, text: tables ? `Hay sitio (mesa ${tables})` : 'Hay sitio' };
  }
  if (!availability.serviceId) {
    return { fits: false, text: 'A esa hora no hay servicio' };
  }
  const alternatives = availability.alternatives.slice(0, 4);
  return {
    fits: false,
    text:
      alternatives.length > 0
        ? `No cabe: prueba a las ${joinSpanish(alternatives)}`
        : 'No cabe en este servicio',
  };
}

/** The service on now (or the next one today, or the last), for the default tab. */
export function currentService(
  services: readonly RestaurantService[],
  nowTime: string,
): RestaurantService | undefined {
  const on = services.find((s) => nowTime >= s.start && nowTime <= s.end);
  if (on) return on;
  const sorted = [...services].sort((a, b) => a.start.localeCompare(b.start));
  return sorted.find((s) => s.start > nowTime) ?? sorted[sorted.length - 1];
}

/** «Hoy · martes 9 dic», «Mañana · ...», or just the date. */
export function dayLabel(date: string, today: string): string {
  const { weekday, day, monthShort } = dayParts(date);
  const text = `${weekday} ${day} ${monthShort}`;
  const word = relativeDayWord(date, today);
  return word ? `${word} · ${text}` : capital(text);
}

// ---------------------------------------------------------------------------------------------
// The board: services side by side, 30-minute slots, zoom levels.

/**
 * How much the board shows, from the whole day to the detail of each reservation:
 * 1 both services with the figures of each slot, 2 one service with its figures, 3 one service
 * with a compact card per reservation, 4 fewer slots at once with full cards.
 */
export type ZoomLevel = 1 | 2 | 3 | 4;

export const ZOOM_DEFAULT: ZoomLevel = 3;
export const ZOOM_STORAGE_KEY = 'rayrecords.reservations.zoom';

/** On a phone one slot is shown at a time, so only the levels with cards make sense. */
const ZOOM_RANGE = { desktop: [1, 4], phone: [3, 4] } as const;

export const ZOOM_LABELS: Readonly<Record<ZoomLevel, string>> = {
  1: 'Día completo',
  2: 'Resumen del servicio',
  3: 'Tarjetas',
  4: 'Detalle',
};

/** A zoom level within what the window allows. */
export function clampZoom(level: number, phone = false): ZoomLevel {
  const [min, max] = phone ? ZOOM_RANGE.phone : ZOOM_RANGE.desktop;
  const n = Number.isFinite(level) ? Math.round(level) : ZOOM_DEFAULT;
  return Math.min(max, Math.max(min, n)) as ZoomLevel;
}

/** The zoom level remembered by the browser (the default when missing or not a level). */
export function parseZoom(value: string | null): ZoomLevel {
  const n = Number(value);
  return value !== null && Number.isInteger(n) && n >= 1 && n <= 4
    ? (n as ZoomLevel)
    : ZOOM_DEFAULT;
}

export function zoomBounds(phone = false): { min: ZoomLevel; max: ZoomLevel } {
  const [min, max] = phone ? ZOOM_RANGE.phone : ZOOM_RANGE.desktop;
  return { min, max };
}

/** The board's slots are half hours of the clock. */
export const BOARD_SLOT_MINUTES = 30;

/** With no services set up, lunch is before this time and dinner from it. */
export const SERVICE_SPLIT_TIME = '17:00';

/** A service as the board draws it: a block with its slots. */
export interface BoardService {
  id: string;
  name: string;
  start: string;
  lastSeating: string;
}

/** The half hour a time falls in: 21:15 is in 21:00. */
export function slotOf(time: string): string {
  const minutes = toMinutes(time);
  return fromMinutes(minutes - (minutes % BOARD_SLOT_MINUTES));
}

/** The half hours of a service, from the one of its start to the one of its last seating. */
export function slotTimes(service: Pick<BoardService, 'start' | 'lastSeating'>): string[] {
  const slots: string[] = [];
  const last = toMinutes(slotOf(service.lastSeating));
  for (let t = toMinutes(slotOf(service.start)); t <= last; t += BOARD_SLOT_MINUTES) {
    slots.push(fromMinutes(t));
  }
  return slots;
}

/**
 * The services of the board: those of the settings in time order. Without any (the settings always
 * have one, this is a safeguard) lunch and dinner are made up, split at 17:00 and spanning the
 * times of the day's reservations (13:00 to 15:30 and 20:00 to 22:30 when there are none).
 */
export function boardServices(
  services: readonly Pick<RestaurantService, 'id' | 'name' | 'start' | 'lastSeating'>[],
  reservations: readonly Pick<Reservation, 'time'>[] = [],
): BoardService[] {
  if (services.length > 0) {
    return [...services]
      .sort((a, b) => a.start.localeCompare(b.start))
      .map(({ id, name, start, lastSeating }) => ({ id, name, start, lastSeating }));
  }
  const times = reservations.map((r) => r.time).sort();
  const lunch = times.filter((t) => t < SERVICE_SPLIT_TIME);
  const dinner = times.filter((t) => t >= SERVICE_SPLIT_TIME);
  return [
    {
      id: 'comida',
      name: 'Comida',
      start: lunch[0] ?? '13:00',
      lastSeating: lunch[lunch.length - 1] ?? '15:30',
    },
    {
      id: 'cena',
      name: 'Cena',
      start: dinner[0] ?? '20:00',
      lastSeating: dinner[dinner.length - 1] ?? '22:30',
    },
  ];
}

/**
 * The service a reservation is drawn in: the one it was booked in, else the one its time falls in
 * (start to last seating), else the nearest one (a reservation forced outside the services).
 */
export function boardServiceOf(
  services: readonly BoardService[],
  r: Pick<Reservation, 'time' | 'serviceId'>,
): BoardService | undefined {
  const booked = services.find((s) => s.id === r.serviceId);
  if (booked) return booked;
  const t = toMinutes(r.time);
  let best: BoardService | undefined;
  let bestDistance = Infinity;
  for (const s of services) {
    const start = toMinutes(s.start);
    const last = toMinutes(s.lastSeating);
    const distance = t < start ? start - t : t > last ? t - last : 0;
    if (distance < bestDistance) {
      best = s;
      bestDistance = distance;
    }
  }
  return best;
}

export interface BoardSlot<T> {
  time: string;
  items: T[];
}

export interface BoardBlock<T> extends BoardService {
  slots: BoardSlot<T>[];
}

/**
 * The reservations laid out by service and half hour: every slot of each service, empty ones
 * included (they are where a reservation is added), in time order inside a slot (then by creation).
 * A reservation outside its service's slots (forced) gets a slot of its own in order.
 */
export function buildBoard<T extends Pick<Reservation, 'time' | 'serviceId' | 'createdAt'>>(
  services: readonly BoardService[],
  reservations: readonly T[],
): BoardBlock<T>[] {
  const blocks = services.map((s): BoardBlock<T> => ({
    ...s,
    slots: slotTimes(s).map((time) => ({ time, items: [] })),
  }));
  const sorted = [...reservations].sort(
    (a, b) => a.time.localeCompare(b.time) || a.createdAt.localeCompare(b.createdAt),
  );
  for (const r of sorted) {
    const service = boardServiceOf(services, r);
    const block = blocks.find((b) => b.id === service?.id);
    if (!block) continue;
    const time = slotOf(r.time);
    let slot = block.slots.find((s) => s.time === time);
    if (!slot) {
      slot = { time, items: [] };
      block.slots.push(slot);
      block.slots.sort((a, b) => a.time.localeCompare(b.time));
    }
    slot.items.push(r);
  }
  return blocks;
}

/** Whether a reservation takes room: not cancelled and not a no-show. */
export function takesRoom(r: Pick<Reservation, 'status'>): boolean {
  return r.status !== 'cancelled' && r.status !== 'no_show';
}

export interface SlotStats {
  /** Reservations arriving in the slot. */
  reservations: number;
  /** Their covers. */
  covers: number;
  /** Tables held during the slot, by these or by earlier reservations still at the table. */
  tables: number;
}

/**
 * The figures of a slot: the reservations that arrive in it and their covers (cancelled and no-shows
 * left out), and the tables in use during the half hour, counted from the whole day (`day`).
 */
export function slotStats(
  slot: BoardSlot<Pick<Reservation, 'status' | 'partySize'>>,
  day: readonly Pick<Reservation, 'status' | 'time' | 'durationMinutes' | 'tableIds'>[],
): SlotStats {
  const arriving = slot.items.filter(takesRoom);
  const from = toMinutes(slot.time);
  const to = from + BOARD_SLOT_MINUTES;
  const tables = new Set<string>();
  for (const r of day) {
    if (!takesRoom(r)) continue;
    const start = toMinutes(r.time);
    if (start < to && from < start + r.durationMinutes) r.tableIds.forEach((id) => tables.add(id));
  }
  return {
    reservations: arriving.length,
    covers: arriving.reduce((sum, r) => sum + r.partySize, 0),
    tables: tables.size,
  };
}

/** «3 reservas», «1 reserva». */
export function reservationsLabel(n: number): string {
  return `${n} ${n === 1 ? 'reserva' : 'reservas'}`;
}

/** «2 mesas», «1 mesa». */
export function tablesLabel(n: number): string {
  return `${n} ${n === 1 ? 'mesa' : 'mesas'}`;
}

/**
 * The time a reservation added from a slot starts with: the slot's time, moved inside the service
 * when the slot starts before it (a service from 13:15 has a 13:00 slot) or after its last seating.
 */
export function slotNewTime(
  slot: string,
  service: Pick<BoardService, 'start' | 'lastSeating'> | undefined,
): string {
  if (!service) return slot;
  if (slot < service.start) return service.start;
  if (slot > service.lastSeating) return service.lastSeating;
  return slot;
}

/**
 * The slot a phone opens on: today the one going on now (or the next one), another day the first
 * with reservations; else the first.
 */
export function defaultSlot(
  slots: readonly BoardSlot<unknown>[],
  nowTime: string | null,
): string | undefined {
  if (nowTime) {
    const now = slotOf(nowTime);
    const current = slots.find((s) => s.time >= now);
    if (current) return current.time;
  }
  return (slots.find((s) => s.items.length > 0) ?? slots[0])?.time;
}

/** The time a clock shows in a time zone, as `HH:mm`. */
export function nowTimeIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
}
