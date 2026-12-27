import type { Ticket, TicketLine } from './schemas/sales';
import { DEFAULT_VAT_RATE, vatBreakdown, type VatRow } from './vat';

/*
 * The till: how each ticket was paid and what a cash close adds up. No Zod here, so the web can
 * import it without pulling Zod into its bundle.
 */

/** How the customer paid what was left after any voucher. */
export const PAYMENT_METHODS = ['cash', 'card'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
};

/**
 * The numbering series of the till besides the plain tickets (which have no series): `R`, the
 * rectifying invoices (`facturas rectificativas`), numbered on their own as R-000001, R-000002…
 */
export const TICKET_SERIES = ['R'] as const;
export type TicketSeries = (typeof TICKET_SERIES)[number];

/** The series of a rectifying invoice. */
export const RECTIFICATION_SERIES: TicketSeries = 'R';

/**
 * Where a ticket stands for the till: open (waiting for a close), closed (a close took it in) or
 * voided (it counts nowhere).
 */
export const TICKET_STATES = ['open', 'closed', 'voided'] as const;
export type TicketState = (typeof TICKET_STATES)[number];

/** Voided wins: a ticket voided after a close took it in keeps that close's number. */
export function ticketState(ticket: Pick<Ticket, 'voidedAt' | 'cashClose'>): TicketState {
  if (ticket.voidedAt) return 'voided';
  return ticket.cashClose !== undefined ? 'closed' : 'open';
}

/**
 * Why a ticket was voided: a test, a receipt printed twice, a customer who did not buy in the end,
 * or another reason written out. A ticket that should never have existed is voided; a real sale
 * with a mistake is rectified instead (series R). Asked on every void: Verifactu will want it.
 */
export const VOID_REASONS = ['test', 'duplicate', 'not_bought', 'other'] as const;
export type VoidReason = (typeof VOID_REASONS)[number];

export const VOID_REASON_LABELS: Record<VoidReason, string> = {
  test: 'Prueba',
  duplicate: 'Ticket duplicado',
  not_bought: 'El cliente no compró',
  other: 'Otro motivo',
};

/** The longest note a void takes. */
export const MAX_VOID_NOTE_LENGTH = 200;

/**
 * Why a ticket was voided, in words: «Prueba», «Otro motivo: se cobró dos veces». Empty for one
 * voided before a reason was asked.
 */
export function voidReasonText(ticket: {
  voidReason?: VoidReason | undefined;
  voidNote?: string | undefined;
}): string {
  const label = ticket.voidReason ? VOID_REASON_LABELS[ticket.voidReason] : '';
  const note = ticket.voidNote?.trim() ?? '';
  if (!note) return label;
  return label ? `${label}: ${note}` : note;
}

/**
 * The notes and coins counted in a cash close, in cents, largest first: every euro note and coin
 * in circulation.
 */
export const DENOMINATIONS_CENTS = [
  50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1,
] as const;

/** Notes from 5 €; the rest are coins. */
export const SMALLEST_NOTE_CENTS = 500;

/** The most a compensation voucher can be issued for: a typo guard, not a business rule. */
export const MAX_COMPENSATION_CENTS = 1_000_00;

/** The most a gift voucher can be sold for, and how many one ticket takes: guards against a typo. */
export const MAX_GIFT_VOUCHER_CENTS = 1_000_00;
export const MAX_GIFT_VOUCHERS = 20;

/** The most of one note or coin a close accepts: a typo guard, not a business rule. */
export const MAX_DENOMINATION_COUNT = 100_000;

/** A line as the till adds it up: units, price and VAT rate. */
export type TotalsLine = Pick<TicketLine, 'quantity' | 'unitPriceCents' | 'vatRate'>;

/** How a ticket was paid; tickets made before payments were recorded read as cash. */
export function ticketPayment(ticket: Pick<Ticket, 'payment'>): PaymentMethod {
  return ticket.payment ?? 'cash';
}

/** What the gift vouchers sold with a ticket cost: a sale of the day, though no goods leave yet. */
export function giftVouchersCents(ticket: {
  giftVouchers?: readonly { amountCents: number }[] | undefined;
}): number {
  return (ticket.giftVouchers ?? []).reduce((sum, voucher) => sum + voucher.amountCents, 0);
}

/** What a ticket is worth on a list: its goods plus the gift vouchers sold with them. */
export function ticketAmountCents(
  ticket: { totalCents: number } & Parameters<typeof giftVouchersCents>[0],
): number {
  return ticket.totalCents + giftVouchersCents(ticket);
}

/**
 * What a voucher paid of a ticket, by the kind of voucher: only one of the three is not 0. An
 * ordinary one is part of the sales; a compensation is given away, and a gift voucher was a sale
 * already, the day it was sold.
 */
export function voucherPaidSplit(ticket: {
  voucherPaid?:
    { amountCents: number; compensation?: true | undefined; gift?: true | undefined } | undefined;
}): { voucherPaidCents: number; compensationCents: number; giftPaidCents: number } {
  const split = { voucherPaidCents: 0, compensationCents: 0, giftPaidCents: 0 };
  const paid = ticket.voucherPaid;
  if (paid?.compensation) split.compensationCents = paid.amountCents;
  else if (paid?.gift) split.giftPaidCents = paid.amountCents;
  else if (paid) split.voucherPaidCents = paid.amountCents;
  return split;
}

/**
 * What is paid in the till: the total minus what a voucher paid, plus the gift vouchers sold (a
 * voucher never pays for those). Below zero only on a refund: a
 * rectifying invoice worth less than what it corrects, whose `payment` says how the money went
 * back. A ticket below zero with no payment is an exchange whose rest became a voucher: nothing
 * went through the till, so 0.
 */
export function ticketDueCents(ticket: {
  totalCents: number;
  voucherPaid?: { amountCents: number } | undefined;
  payment?: PaymentMethod | undefined;
  giftVouchers?: readonly { amountCents: number }[] | undefined;
}): number {
  const due = ticketAmountCents(ticket) - (ticket.voucherPaid?.amountCents ?? 0);
  return due < 0 && ticket.payment ? due : Math.max(0, due);
}

/**
 * What a ticket adds to the sales, as the till counts them (`salesCents` of its close is the sum of
 * these): what it took in cash or by card plus what an ordinary voucher paid. A compensation
 * voucher is not a sale, and a gift voucher was one already, the day it was sold; an exchange that
 * leaves a voucher adds nothing. The dashboard, Tickets and the exports all go by it.
 */
export function ticketSalesCents(
  ticket: Parameters<typeof ticketDueCents>[0] & Parameters<typeof voucherPaidSplit>[0],
): number {
  return ticketDueCents(ticket) + voucherPaidSplit(ticket).voucherPaidCents;
}

/** Whether the ticket gave money back (a refunding rectification): `ticketDueCents` below zero. */
export function isRefund(ticket: Parameters<typeof ticketDueCents>[0]): boolean {
  return ticketDueCents(ticket) < 0;
}

/**
 * The VAT of a ticket by rate, as its receipt prints it: what it sold minus what came back, each
 * line at its own rate.
 */
export function ticketVatRows(ticket: {
  lines: readonly TotalsLine[];
  returns?: readonly TotalsLine[];
}): VatRow[] {
  return vatBreakdown([
    ...ticket.lines.map((line) => ({
      rate: line.vatRate ?? DEFAULT_VAT_RATE,
      grossCents: line.quantity * line.unitPriceCents,
    })),
    ...(ticket.returns ?? []).map((line) => ({
      rate: line.vatRate ?? DEFAULT_VAT_RATE,
      grossCents: -line.quantity * line.unitPriceCents,
    })),
  ]);
}

/** What the customer gets back from what they handed over; never below zero. */
export function changeCents(givenCents: number, dueCents: number): number {
  return Math.max(0, givenCents - dueCents);
}

/** The amounts of cash a customer is likely to hand over for `dueCents`: the exact one first. */
export function cashSuggestions(dueCents: number): number[] {
  if (dueCents <= 0) return [];
  const rounded = [100, 500, 1000, 2000, 5000, 10000]
    .map((step) => Math.ceil(dueCents / step) * step)
    .filter((cents) => cents > dueCents);
  return [dueCents, ...new Set(rounded)].slice(0, 5);
}

/** What the notes and coins of a count add up to. */
export function countedCents(counts: readonly { valueCents: number; quantity: number }[]): number {
  return counts.reduce((sum, row) => sum + row.valueCents * row.quantity, 0);
}

/** A rate of the VAT summary of a close: base, VAT and total, as the receipts added them up. */
export interface CashVatRow {
  rate: number;
  baseCents: number;
  vatCents: number;
  totalCents: number;
}

/** What the tickets of a close add up to, before the cash is counted. */
export interface CashTotals {
  tickets: number;
  /**
   * The first and the last ticket number of the plain series (rectifying invoices are numbered on
   * their own); `null` with no such tickets.
   */
  firstNumber: number | null;
  lastNumber: number | null;
  /** When the first and the last ticket were made; `null` with no tickets. */
  firstAt: string | null;
  lastAt: string | null;
  /** The value of the operations: the tickets' totals, exchanges taken off (VAT included). */
  totalCents: number;
  /** What the till took, by how it was paid. */
  cashCents: number;
  cardCents: number;
  /** Paid with vouchers (gift ones apart): not money, but part of what was sold. */
  voucherPaidCents: number;
  /**
   * Paid with compensation vouchers: goods given away, neither money nor a sale, so outside
   * `voucherPaidCents` and the total sold. Missing (read as 0) on closes made before it existed.
   */
  compensationCents?: number;
  /**
   * Gift vouchers sold: how many and for how much. A sale from that day on, spent or not: the money
   * is inside `cashCents` and `cardCents`. Their VAT is not in `vat`: it goes with the ticket that
   * spends them. Missing (read as 0) on closes made before they existed.
   */
  giftVouchers?: number;
  giftVouchersCents?: number;
  /**
   * Paid with gift vouchers: goods whose sale was counted when the voucher was sold, so outside
   * `voucherPaidCents` and the total sold. Their VAT is in `vat`. Missing (read as 0) on old closes.
   */
  giftPaidCents?: number;
  /** Exchanges: how many and what was given back. */
  exchanges: number;
  returnedCents: number;
  /** Vouchers the exchanges left in the customers' favour. */
  vouchersIssued: number;
  vouchersIssuedCents: number;
  /**
   * Rectifying invoices (series R, inside `tickets`): how many and what they add up to, with its
   * sign (a refund is below zero). Missing (read as 0) on closes made before they existed.
   */
  rectifications?: number;
  rectificationsCents?: number;
  /** Base and VAT by rate, highest rate first: the sum of every receipt's own rows. */
  vat: CashVatRow[];
}

/**
 * What `cashTotals` reads of a ticket, and nothing more: a ticket, or a projection of the stored
 * one with its date as ISO text.
 */
export interface TicketForTotals {
  number: number;
  /** `R` on a rectifying invoice; missing on a plain ticket. */
  series?: TicketSeries | undefined;
  lines: readonly TotalsLine[];
  returns?: readonly TotalsLine[];
  totalCents: number;
  payment?: PaymentMethod;
  voucherPaid?: { amountCents: number; compensation?: true; gift?: true };
  voucherIssued?: { amountCents: number };
  giftVouchers?: readonly { amountCents: number }[] | undefined;
  exchangeOf?: unknown;
  createdAt: string;
}

/** Adds VAT rows to the sums kept by rate. */
export function addVatRows(into: Map<number, CashVatRow>, rows: Iterable<CashVatRow>): void {
  for (const row of rows) {
    const sum = into.get(row.rate) ?? { rate: row.rate, baseCents: 0, vatCents: 0, totalCents: 0 };
    sum.baseCents += row.baseCents;
    sum.vatCents += row.vatCents;
    sum.totalCents += row.totalCents;
    into.set(row.rate, sum);
  }
}

/** VAT rows as every document lists them: highest rate first. */
export function byRateDesc(rows: Iterable<CashVatRow>): CashVatRow[] {
  return [...rows].sort((a, b) => b.rate - a.rate);
}

/** Adds up the tickets of a close: what was sold, how it was paid, exchanges, vouchers and VAT. */
export function cashTotals(tickets: readonly TicketForTotals[]): CashTotals {
  const sorted = [...tickets].sort((a, b) => a.number - b.number);
  // The range names the plain series: a rectifying invoice has a numbering of its own.
  const plain = sorted.filter((ticket) => !ticket.series);
  const first = plain[0];
  const last = plain.at(-1);
  const vat = new Map<number, CashVatRow>();
  const totals: CashTotals = {
    tickets: sorted.length,
    firstNumber: first?.number ?? null,
    lastNumber: last?.number ?? null,
    firstAt: first?.createdAt ?? null,
    lastAt: last?.createdAt ?? null,
    totalCents: 0,
    cashCents: 0,
    cardCents: 0,
    voucherPaidCents: 0,
    compensationCents: 0,
    giftVouchers: 0,
    giftVouchersCents: 0,
    giftPaidCents: 0,
    exchanges: 0,
    returnedCents: 0,
    vouchersIssued: 0,
    vouchersIssuedCents: 0,
    rectifications: 0,
    rectificationsCents: 0,
    vat: [],
  };
  for (const ticket of sorted) {
    totals.totalCents += ticket.totalCents;
    const paid = voucherPaidSplit(ticket);
    totals.voucherPaidCents += paid.voucherPaidCents;
    totals.compensationCents! += paid.compensationCents;
    totals.giftPaidCents! += paid.giftPaidCents;
    totals.giftVouchers! += ticket.giftVouchers?.length ?? 0;
    totals.giftVouchersCents! += giftVouchersCents(ticket);
    // Below zero on a refund: the money that left the drawer, or went back to the card.
    const due = ticketDueCents(ticket);
    if (ticketPayment(ticket) === 'card') totals.cardCents += due;
    else totals.cashCents += due;
    if (ticket.series) {
      totals.rectifications! += 1;
      totals.rectificationsCents! += ticket.totalCents;
    }
    if (ticket.exchangeOf) {
      totals.exchanges += 1;
      totals.returnedCents += (ticket.returns ?? []).reduce(
        (sum, line) => sum + line.quantity * line.unitPriceCents,
        0,
      );
    }
    if (ticket.voucherIssued) {
      totals.vouchersIssued += 1;
      totals.vouchersIssuedCents += ticket.voucherIssued.amountCents;
    }
    // The same rows the ticket's receipt printed, so the close matches the paper to the cent.
    addVatRows(vat, ticketVatRows(ticket));
  }
  totals.vat = byRateDesc(vat.values());
  return totals;
}

/**
 * What a till sold, as the screen, the closes table, the export and the Z all show it: what was
 * taken in cash and by card plus what vouchers paid. A gift voucher counts the day it is sold (its
 * money is in the cash or the card) and not again when it pays for something (`giftPaidCents`).
 * Exchanges are already inside each ticket's total; a voucher left to the customer is not a sale; a refunding rectification is already taken
 * off the cash or the card.
 */
export function salesCents(
  totals: Pick<CashTotals, 'cashCents' | 'cardCents' | 'voucherPaidCents'>,
): number {
  return totals.cashCents + totals.cardCents + totals.voucherPaidCents;
}

/** Cash put into the drawer (`in`) or taken out of it (`out`) between two closes. */
export const CASH_MOVEMENT_TYPES = ['in', 'out'] as const;
export type CashMovementType = (typeof CASH_MOVEMENT_TYPES)[number];

export const CASH_MOVEMENT_TYPE_LABELS: Record<CashMovementType, string> = {
  in: 'Entrada',
  out: 'Salida',
};

/** Why cash went in or out of the drawer, in the order the till offers them. */
export const CASH_MOVEMENT_REASONS = [
  'supplier',
  'courier',
  'shop',
  'bank_deposit',
  'bank_change',
  'other',
] as const;
export type CashMovementReason = (typeof CASH_MOVEMENT_REASONS)[number];

export const CASH_MOVEMENT_REASON_LABELS: Record<CashMovementReason, string> = {
  supplier: 'Pago a proveedor',
  courier: 'Mensajería o correos',
  shop: 'Gasto de tienda',
  bank_deposit: 'Retirada al banco',
  bank_change: 'Cambio traído del banco',
  other: 'Otro',
};

/** The most one movement may move: a typo guard, not a business rule. */
export const MAX_CASH_MOVEMENT_CENTS = 100_000_00;

/**
 * The most a typed amount of the drawer may be (the float it started with, or a count given as a
 * total): a typo guard, not a business rule.
 */
export const MAX_DRAWER_CENTS = 1_000_000_00;

/**
 * Above this difference between counted and expected cash (either way), a close must say why:
 * small differences are coins, larger ones need an explanation.
 */
export const DIFFERENCE_NOTE_THRESHOLD_CENTS = 200;

/** Whether a close with this difference needs a reason written down. */
export function needsDifferenceNote(differenceCents: number): boolean {
  return Math.abs(differenceCents) > DIFFERENCE_NOTE_THRESHOLD_CENTS;
}

/** The figures of a close once the drawer is counted and what stays is chosen. */
export interface CloseFigures {
  /** Counted minus expected: above zero there is more cash than there should be. */
  differenceCents: number;
  /** Taken out of the drawer: counted minus what stays (never below zero). */
  withdrawnCents: number;
  /** What stays is not more than was counted. */
  keptValid: boolean;
  /** The difference is over the threshold: the close must say why. */
  noteNeeded: boolean;
  /** What stays covers the cash of the tickets taken out of the close (`deferredCents`). */
  deferredCovered: boolean;
}

/**
 * The arithmetic of a close, the one rule the API, the confirmation dialog and the seeder share:
 * the difference against what was expected, what goes to the bank, and what the close requires.
 */
export function closeFigures(input: {
  expectedCents: number;
  countedCents: number;
  keptCents: number;
  /** The cash of the tickets taken out of the close: it stays in the drawer for the next one. */
  deferredCents?: number;
}): CloseFigures {
  const differenceCents = input.countedCents - input.expectedCents;
  return {
    differenceCents,
    withdrawnCents: Math.max(0, input.countedCents - input.keptCents),
    keptValid: input.keptCents >= 0 && input.keptCents <= input.countedCents,
    noteNeeded: needsDifferenceNote(differenceCents),
    deferredCovered: input.keptCents >= (input.deferredCents ?? 0),
  };
}

/**
 * The float a close leaves to the next period: what stayed in the drawer minus the cash of the
 * tickets it left out, which the next close counts again with those tickets. 0 before any close.
 */
export function openingAfter(
  close: { keptCents: number; deferredCents?: number | undefined } | null | undefined,
): number {
  return close ? close.keptCents - (close.deferredCents ?? 0) : 0;
}

/**
 * The cash a ticket put in the drawer: what was due, when it was paid in cash (below zero when a
 * rectification gave cash back). What a ticket left out of a close keeps there for the next one.
 */
export function ticketCashCents(ticket: Parameters<typeof ticketDueCents>[0]): number {
  return ticketPayment(ticket) === 'cash' ? ticketDueCents(ticket) : 0;
}

/** The cash several tickets put in the drawer (`ticketCashCents` of each). */
export function ticketsCashCents(
  tickets: readonly Parameters<typeof ticketCashCents>[0][],
): number {
  return tickets.reduce((sum, ticket) => sum + ticketCashCents(ticket), 0);
}

/** What the movements of a period add up to. */
export interface CashMovementTotals {
  count: number;
  inCents: number;
  outCents: number;
}

/** Adds up the movements of a period, cash in and cash out apart. */
export function cashMovementTotals(
  movements: readonly { type: CashMovementType; amountCents: number }[],
): CashMovementTotals {
  const totals: CashMovementTotals = { count: movements.length, inCents: 0, outCents: 0 };
  for (const movement of movements) {
    if (movement.type === 'in') totals.inCents += movement.amountCents;
    else totals.outCents += movement.amountCents;
  }
  return totals;
}

/**
 * What the drawer should hold: the float it started with, the cash the tickets took, plus what was
 * put in and minus what was taken out by hand.
 */
export function expectedCashCents(
  openingCents: number,
  cashCents: number,
  movements: Pick<CashMovementTotals, 'inCents' | 'outCents'>,
): number {
  return openingCents + cashCents + movements.inCents - movements.outCents;
}
