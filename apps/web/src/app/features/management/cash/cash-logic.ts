import {
  DEFAULT_TIME_ZONE,
  DENOMINATIONS_CENTS,
  MAX_DRAWER_CENTS,
  PAYMENT_LABELS,
  SMALLEST_NOTE_CENTS,
  countedCents,
  documentNumberLabel,
  expectedCashCents,
  salesCents,
  ticketAmountCents,
  ticketDueCents,
  ticketNumberLabel,
  ticketPayment,
  type CashClose,
  type CashCloseRevision,
  type CashTotals,
  type CurrentCash,
  type DenominationCount,
  type Ticket,
} from '@rayrecords/shared';
import { centsToField, eurosToCents, formatDateTime } from '../../../core/format';
import type { TableColumn } from '../../../core/ui/data-table/table-model';

/** How many of each note and coin were counted, by value in cents. */
export type CountState = Readonly<Record<number, number>>;

/** Notes first (500 € to 5 €), then coins (2 € to 1 cent). */
export const NOTES = DENOMINATIONS_CENTS.filter((cents) => cents >= SMALLEST_NOTE_CENTS);
export const COINS = DENOMINATIONS_CENTS.filter((cents) => cents < SMALLEST_NOTE_CENTS);

/** A count from a typed quantity: a whole number from 0 up, anything else is 0. */
export function quantityFrom(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

/** The count as the API takes it: only the notes and coins there are, largest first. */
export function countRows(state: CountState): DenominationCount[] {
  return DENOMINATIONS_CENTS.filter((cents) => (state[cents] ?? 0) > 0).map((cents) => ({
    valueCents: cents,
    quantity: state[cents]!,
  }));
}

/** A count as a close stores it, back as the count screens hold it: quantity by note or coin. */
export function countStateOf(rows: readonly DenominationCount[]): CountState {
  return Object.fromEntries(rows.map((row) => [row.valueCents, row.quantity]));
}

/**
 * What was counted: the total typed (`totalCents`, when the drawer was counted as a whole) or the
 * notes and coins added up.
 */
export function countedOf(counts: CountState, totalCents: number | null): number {
  return totalCents ?? countedCents(countRows(counts));
}

/** The count as a close or a correction sends it: the notes and coins, or the total alone. */
export function countBody(
  counts: CountState,
  totalCents: number | null,
): { counts: DenominationCount[]; countedCents?: number } {
  return totalCents === null
    ? { counts: countRows(counts) }
    : { counts: [], countedCents: totalCents };
}

/** A typed amount of the drawer in cents: euros from 0 up to the limit, or `null`. */
export function drawerCentsFrom(text: string): number | null {
  const cents = eurosToCents(text);
  return cents !== null && cents >= 0 && cents <= MAX_DRAWER_CENTS ? cents : null;
}

/**
 * The text of a euro field that follows a value held elsewhere: what was typed stays while it
 * still reads as that value (so «15,» is not rewritten as «15,00» mid-typing), and anything else
 * shows the value. For `linkedSignal`.
 */
export function followField(cents: number | null, previous?: { value: string }): string {
  if (cents === null) return '';
  // An empty box reads as 0, so clearing it to type again does not fill it back.
  return previous && drawerCentsFrom(previous.value || '0') === cents
    ? previous.value
    : centsToField(cents);
}

/**
 * The till with another float than the one it was read with: what the drawer should hold moves
 * with it. `null` leaves it as it was.
 */
export function withOpening(cash: CurrentCash, openingCents: number | null): CurrentCash {
  if (openingCents === null || openingCents === cash.openingCents) return cash;
  return {
    ...cash,
    openingCents,
    expectedCents: expectedCashCents(openingCents, cash.totals.cashCents, cash.movements),
  };
}

/** The note or coin after `cents` in the count (Enter moves there); `null` after the last one. */
export function nextDenomination(cents: number): number | null {
  const index = (DENOMINATIONS_CENTS as readonly number[]).indexOf(cents);
  return index < 0 ? null : (DENOMINATIONS_CENTS[index + 1] ?? null);
}

/** Whether the drawer matches: exact, more than expected, or less. */
export type Balance = 'exact' | 'over' | 'short';

export function balanceOf(differenceCents: number): Balance {
  return differenceCents === 0 ? 'exact' : differenceCents > 0 ? 'over' : 'short';
}

export const BALANCE_LABELS: Record<Balance, string> = {
  exact: 'Cuadra',
  over: 'Sobra',
  short: 'Falta',
};

/** The variant of the global `.badge` each balance takes. */
export const BALANCE_BADGES: Record<Balance, string> = {
  exact: 'success',
  over: 'warning',
  short: 'danger',
};

/** «Cuadra», «Sobra 1,20 €», «Falta 5,20 €»: the chip of a count. */
export function balanceChip(differenceCents: number, money: (cents: number) => string): string {
  const balance = balanceOf(differenceCents);
  return differenceCents === 0
    ? BALANCE_LABELS[balance]
    : `${BALANCE_LABELS[balance]} ${money(Math.abs(differenceCents))}`;
}

/**
 * The count being made, kept in the browser so a reload does not lose it. It belongs to the period
 * after one close (`period` is that close's number, 0 before the first): once the till is closed it
 * no longer applies. `saved` is whether «Guardar recuento» was pressed, and `expectedCents` what the
 * drawer should have held then: a sale or a movement after it makes the count out of date.
 * `totalCents` is the count typed as a total instead of note by note, and `openingCents` the float
 * the period started from when it is not what the last close left.
 */
export interface CountDraft {
  period: number;
  counts: CountState;
  saved: boolean;
  /** What the drawer should have held when the count was saved; `null` if unknown or not saved. */
  expectedCents: number | null;
  /** The count typed as a total; `null` when it is counted note by note. */
  totalCents: number | null;
  /** The float set by hand for the period; `null` to start from what the last close left. */
  openingCents: number | null;
}

export const COUNT_DRAFT_KEY = 'rayrecords.cashCount';

/**
 * The draft stored for `period`, or an empty one when there is none or it is of another period. A
 * saved draft from before `expectedCents` was kept reads with `null`, so it counts as out of date.
 */
export function readCountDraft(text: string | null, period: number): CountDraft {
  const empty: CountDraft = {
    period,
    counts: {},
    saved: false,
    expectedCents: null,
    totalCents: null,
    openingCents: null,
  };
  if (!text) return empty;
  try {
    const value = JSON.parse(text) as Partial<CountDraft>;
    if (value.period !== period || typeof value.counts !== 'object' || !value.counts) return empty;
    const counts: Record<number, number> = {};
    for (const cents of DENOMINATIONS_CENTS) {
      const quantity = quantityFrom((value.counts as Record<string, unknown>)[cents]);
      if (quantity) counts[cents] = quantity;
    }
    const saved = value.saved === true;
    const expected = value.expectedCents;
    const expectedCents = saved && Number.isSafeInteger(expected) ? (expected as number) : null;
    return {
      period,
      counts,
      saved,
      expectedCents,
      totalCents: drawerCents(value.totalCents),
      openingCents: drawerCents(value.openingCents),
    };
  } catch {
    return empty;
  }
}

/** A stored amount of the drawer, or `null` when it is missing or not one. */
function drawerCents(value: unknown): number | null {
  return Number.isSafeInteger(value) &&
    (value as number) >= 0 &&
    (value as number) <= MAX_DRAWER_CENTS
    ? (value as number)
    : null;
}

/**
 * Whether the saved count can be taken as good: `none` when it was not saved, `stale` when the
 * drawer should hold something else now than when it was counted (a sale or a movement since).
 */
export function countStatus(
  saved: boolean,
  savedExpectedCents: number | null,
  expectedCents: number,
): 'none' | 'current' | 'stale' {
  if (!saved) return 'none';
  return savedExpectedCents === expectedCents ? 'current' : 'stale';
}

/** What the movements add or take from the drawer: in minus out. */
export function movementsNetCents(movements: { inCents: number; outCents: number }): number {
  return movements.inCents - movements.outCents;
}

/** The quick choices of what stays in the drawer: the same float, 200 € or nothing. */
export function keepPresets(openingCents: number): { label: string; cents: number }[] {
  return [
    { label: 'Mismo fondo', cents: openingCents },
    { label: '200 €', cents: 20000 },
    { label: 'Nada', cents: 0 },
  ];
}

/** «7 cierres · 5.032,10 € vendidos · 2.476,40 € al banco»: the foot of the closes table. */
export function closesSummary(
  closes: readonly CashClose[],
  money: (cents: number) => string,
): string {
  if (!closes.length) return '';
  const sold = closes.reduce((sum, close) => sum + salesCents(close.totals), 0);
  const bank = closes.reduce((sum, close) => sum + close.withdrawnCents, 0);
  const noun = closes.length === 1 ? 'cierre' : 'cierres';
  return `${closes.length} ${noun} · ${money(sold)} vendidos · ${money(bank)} al banco`;
}

const TIME_FORMAT = new Intl.DateTimeFormat('es-ES', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: DEFAULT_TIME_ZONE,
});

/** «20:47»: the time of a close. */
export function closeTime(iso: string): string {
  return TIME_FORMAT.format(new Date(iso));
}

/**
 * «3 tickets, del n.º 000007 al n.º 000009» (or «1 ticket, el n.º …»), and « · 2 rectificativas»
 * when there are some (series R, numbered on their own); empty with none.
 */
export function ticketsRangeLine(totals: CashTotals): string {
  const { firstNumber, lastNumber } = totals;
  const rectifications = totals.rectifications ?? 0;
  const plain = totals.tickets - rectifications;
  const parts: string[] = [];
  if (plain > 0 && firstNumber !== null && lastNumber !== null) {
    parts.push(
      plain === 1
        ? `1 ticket, el n.º ${ticketNumberLabel(firstNumber)}`
        : `${plain} tickets, del n.º ${ticketNumberLabel(firstNumber)} al n.º ${ticketNumberLabel(lastNumber)}`,
    );
  }
  if (rectifications > 0) {
    parts.push(`${rectifications} ${rectifications === 1 ? 'rectificativa' : 'rectificativas'}`);
  }
  return parts.join(' · ');
}

/** The closes a page of the list has, and the most the API gives at once: to put all in order. */
export const CLOSES_PAGE = 20;
export const CLOSES_LIMIT = 500;

/** What the list of closes is sorted by. */
export const CLOSE_COLUMNS: readonly TableColumn<CashClose>[] = [
  { id: 'number', label: 'N.º', descFirst: true, sort: (close) => close.number },
  { id: 'when', label: 'Fecha', descFirst: true, sort: (close) => close.createdAt },
  { id: 'tickets', label: 'Tickets', numeric: true, sort: (close) => close.totals.tickets },
  { id: 'total', label: 'Total', numeric: true, sort: (close) => salesCents(close.totals) },
  // What is short comes first. A reopened close has no count to go by.
  {
    id: 'balance',
    label: 'Arqueo',
    sort: (close) => (close.reopenedAt ? null : close.differenceCents),
  },
];

/** What the tickets of a close are sorted by. */
export const CLOSE_TICKET_COLUMNS: readonly TableColumn<Ticket>[] = [
  { id: 'number', label: 'N.º', sort: documentNumberLabel },
  { id: 'when', label: 'Fecha', sort: (ticket) => ticket.createdAt },
  { id: 'pay', label: 'Pago', sort: ticketPayLabel },
  { id: 'total', label: 'Total', numeric: true, sort: shownCents },
];

/** The most tickets the API lists at once: a close's, or the open ones a close takes in. */
export const TICKETS_LIMIT = 5000;

/**
 * The amount a ticket shows, with the gift vouchers it sold: what the customer took is worth that.
 * A rectifying invoice shows its difference.
 */
export function shownCents(ticket: Ticket): number {
  return ticket.series ? ticket.totalCents : ticketAmountCents(ticket);
}

/**
 * «Efectivo», «Tarjeta», or «Vale» (or «Cheque regalo») for a ticket paid in full with one; «Efectivo · devuelto»
 * or «Tarjeta · devuelto» for a rectifying invoice that gave money back, and «Sin cobro» for one
 * that settled nothing.
 */
export function ticketPayLabel(ticket: Ticket): string {
  const due = ticketDueCents(ticket);
  if (due === 0) {
    if (ticket.voucherPaid?.gift) return 'Cheque regalo';
    return ticket.series && !ticket.voucherPaid ? 'Sin cobro' : 'Vale';
  }
  const method = PAYMENT_LABELS[ticketPayment(ticket)];
  return due < 0 ? `${method} · devuelto` : method;
}

/**
 * «Desde el cierre n.º 4 · 20 nov 2026, 20:47», or «Desde el primer ticket» when there is no
 * previous close: where a period starts.
 */
export function sinceLine(previous: { number: number; createdAt: string } | null): string {
  return previous
    ? `Desde el cierre n.º ${previous.number} · ${formatDateTime(previous.createdAt)}`
    : 'Desde el primer ticket';
}

const SHORT_DAY = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  timeZone: DEFAULT_TIME_ZONE,
});

/**
 * «Rev. 2 · corregido el 8 dic»: a close saved again (after a reopening, or with its count
 * corrected), at the head of its detail; empty for one never redone.
 */
export function correctionLine(close: Pick<CashClose, 'revision' | 'correctedAt'>): string {
  if (!close.correctedAt) return '';
  return `Rev. ${close.revision ?? 1} · corregido el ${SHORT_DAY.format(new Date(close.correctedAt))}`;
}

/**
 * A line of a close's history: «Rev. 1, del 7 dic 2026, 13:31: 2 tickets, 20,00 €, al banco
 * 4,00 €. Arqueo corregido el 8 dic 2026, 09:10 («Se contó mal»)», or «Reabierto el …» for a
 * version that was reopened. A version's date is when it was saved: closed, or redone.
 */
export function revisionLine(old: CashCloseRevision, money: (cents: number) => string): string {
  const tickets = `${old.totals.tickets} ${old.totals.tickets === 1 ? 'ticket' : 'tickets'}`;
  const figures = `${tickets}, ${money(salesCents(old.totals))}, al banco ${money(old.withdrawnCents)}`;
  const end = old.recountedAt
    ? { label: 'Arqueo corregido', at: old.recountedAt, reason: old.recountReason }
    : { label: 'Reabierto', at: old.reopenedAt, reason: old.reopenReason };
  const ending = end.at
    ? ` ${end.label} el ${formatDateTime(end.at)}${end.reason ? ` («${end.reason}»)` : ''}`
    : '';
  return `Rev. ${old.revision}, del ${formatDateTime(old.correctedAt ?? old.createdAt)}: ${figures}.${ending}`;
}
