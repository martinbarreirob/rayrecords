import {
  DEFAULT_TIME_ZONE,
  EMPTY_SHOP,
  addDays,
  buildReceipt,
  csvAmount,
  csvDate,
  documentNumberLabel,
  exactDocumentText,
  rectificationNumbersNamed,
  ticketNumbersNamed,
  giftVouchersCents,
  voucherPaidSplit,
  ticketSoldCents,
  expiryAfter,
  rectifyBlock,
  ticketAmountCents,
  ticketDueCents,
  ticketNumberLabel,
  ticketState,
  toCsv,
  todayIn,
  unitsLeft,
  voidReasonText,
  voucherState,
  type PaymentMethod,
  type Ticket,
  type TicketState,
  type Voucher,
  type VoucherState,
} from '@rayrecords/shared';
import { formatCents } from '../../../core/format';
import { normalizeText } from '../../../core/text';
import { isPastPeriod } from '../sales/exchange-logic';

/** How many tickets the screen asks for: the newest ones. */
export const TICKETS_LIMIT = 200;
/** How many an export asks for (the API's maximum): every ticket of a range, in practice. */
export const EXPORT_LIMIT = 5000;

/** A ticket with what the list shows already worked out. */
export interface TicketRow extends Ticket {
  /** Units over every line. */
  units: number;
  /** "18 nov 2026, 10:32" */
  when: string;
  /** What it is worth: its total plus the gift vouchers it sold. */
  amountCents: number;
}

/** One formatter per time zone: building one is far slower than using it. */
const DATE_FORMATS = new Map<string, Intl.DateTimeFormat>();

/** "18 nov 2026, 10:32" in the app's time zone (or the one given). */
export function formatTicketDate(iso: string, timeZone: string = DEFAULT_TIME_ZONE): string {
  let format = DATE_FORMATS.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
    });
    DATE_FORMATS.set(timeZone, format);
  }
  return format.format(new Date(iso)).replace(/\./g, '');
}

export function toTicketRows(tickets: readonly Ticket[], timeZone?: string): TicketRow[] {
  return tickets.map((ticket) => ({
    ...ticket,
    units: ticket.lines.reduce((sum, line) => sum + line.quantity, 0),
    when: formatTicketDate(ticket.createdAt, timeZone),
    amountCents: ticketAmountCents(ticket),
  }));
}

/** How long the search waits after the last keystroke before it asks the server for a number. */
export const LOOKUP_DELAY_MS = 300;

/**
 * Search by ticket number as it is shown ("51", "#51" or "000051" find number 51 of any year; "51"
 * also finds 151 and 510, but never a year), with its year ("2027-51" finds that one only and
 * "2027-" all of that year), by a rectifying invoice's ("R-3", "R3" or "R-2027-3" find it and
 * nothing else), by the code of a gift ticket ("RG-7K3Q9X", with or without the dash) or by a product on
 * it, ignoring accents and case.
 */
export function filterTickets<T extends Ticket>(tickets: readonly T[], query: string): T[] {
  const needle = normalizeText(query).replace(/^#\s*/, '');
  if (needle === '') return [...tickets];
  const rectifications = rectificationNumbersNamed(query);
  if (rectifications.length) {
    return tickets.filter((t) => !!t.series && rectifications.includes(t.number));
  }
  const withYear = /^(?:r\s*-?\s*)?\d{4}\s*[-/]/.test(needle);
  const named = withYear ? ticketNumbersNamed(query) : [];
  if (named.length) {
    return tickets.filter((ticket) => !ticket.series && named.includes(ticket.number));
  }
  /** What the text is looked for in: without the year, unless one is being typed. */
  const numberText = (ticket: Ticket) =>
    withYear
      ? normalizeText(exactDocumentText(ticket))
      : normalizeText(documentNumberLabel(ticket)).replace(/\d{4}-/, '');
  const numberNeedle = needle.replace(/\s*\/\s*/, '-');
  const code = needle.replace(/-/g, '');
  return tickets.filter(
    (ticket) =>
      numberText(ticket).includes(numberNeedle) ||
      (code.length >= 3 &&
        !!ticket.giftCode &&
        normalizeText(ticket.giftCode).replace(/-/g, '').includes(code)) ||
      ticket.lines.some((line) => normalizeText(line.name).includes(needle)),
  );
}

/**
 * What the tickets add up to; a voided one counts for nothing. A gift voucher
 * counts on the ticket that sold it, not on the one it pays for.
 */
export function ticketsTotal(tickets: readonly Ticket[]): number {
  return tickets.reduce((sum, ticket) => sum + (ticket.voidedAt ? 0 : ticketSoldCents(ticket)), 0);
}

/** What the gift vouchers sold with the tickets add up to, voided tickets apart. */
export function giftVouchersTotal(tickets: readonly Ticket[]): number {
  return countedTickets(tickets).reduce((sum, ticket) => sum + giftVouchersCents(ticket), 0);
}

/** The tickets that count: the exports leave the voided ones out, as the cash close does. */
export function countedTickets<T extends Ticket>(tickets: readonly T[]): T[] {
  return tickets.filter((ticket) => !ticket.voidedAt);
}

/** Days to show, both included, as `YYYY-MM-DD`; an empty end has no limit on that side. */
export interface DateRange {
  from: string;
  to: string;
}

export const ALL_DATES: DateRange = { from: '', to: '' };

export type RangePreset = 'all' | 'today' | '7d' | '30d' | 'month' | 'year' | 'last-year';

export const RANGE_PRESETS: readonly { id: RangePreset; label: string }[] = [
  { id: 'all', label: 'Todo' },
  { id: 'today', label: 'Hoy' },
  { id: '7d', label: '7 días' },
  { id: '30d', label: '30 días' },
  { id: 'month', label: 'Este mes' },
  { id: 'year', label: 'Este año' },
  { id: 'last-year', label: 'Año pasado' },
];

/** The range of a shortcut; "7 días" is today and the six days before it. */
export function presetRange(preset: RangePreset, today: string): DateRange {
  const year = Number(today.slice(0, 4));
  switch (preset) {
    case 'all':
      return ALL_DATES;
    case 'today':
      return { from: today, to: today };
    case '7d':
      return { from: addDays(today, -6), to: today };
    case '30d':
      return { from: addDays(today, -29), to: today };
    case 'month':
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case 'year':
      return { from: `${year}-01-01`, to: today };
    case 'last-year':
      return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
  }
}

/** The shortcut a range matches, if any (so its button shows as pressed). */
export function presetOf(range: DateRange, today: string): RangePreset | null {
  return (
    RANGE_PRESETS.find(({ id }) => {
      const preset = presetRange(id, today);
      return preset.from === range.from && preset.to === range.to;
    })?.id ?? null
  );
}

/** A range typed backwards is read the right way round. */
export function orderedRange(range: DateRange): DateRange {
  return range.from && range.to && range.from > range.to
    ? { from: range.to, to: range.from }
    : range;
}

export function isRangeActive(range: DateRange): boolean {
  return range.from !== '' || range.to !== '';
}

/** "3 unidades", "1 unidad". */
export function unitsLabel(units: number): string {
  return units === 1 ? '1 unidad' : `${units} unidades`;
}

/** Which tickets to show by whether they were made out to a customer. */
export type InvoiceFilter = 'all' | 'with' | 'without';

export const INVOICE_CHOICES: readonly { id: InvoiceFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'with', label: 'Con factura' },
  { id: 'without', label: 'Sin factura' },
];

/** The `invoice` parameter of the tickets request for a choice; nothing for "all". */
export function invoiceParam(filter: InvoiceFilter): { invoice?: boolean } {
  return filter === 'all' ? {} : { invoice: filter === 'with' };
}

// Export: the CSV writer of `@rayrecords/shared` (`;` separator, `,` decimal mark).

/**
 * One row per ticket, for the accountant: number, issue date, units, base, VAT and total, the
 * base and the VAT of each rate there is in the export, and the customer when it has one. With any
 * gift voucher sold, a column says for how much (outside the total), and with any spent, another
 * says how much of the total it paid: that was counted when it was sold.
 */
export function ticketsToCsv(tickets: readonly Ticket[], timeZone?: string): string {
  const receipts = tickets.map((ticket) => buildReceipt(ticket, EMPTY_SHOP));
  const rates = [
    ...new Set(receipts.flatMap((receipt) => receipt.vat.map((row) => row.rate))),
  ].sort((a, b) => b - a);
  const withVouchers = receipts.some((receipt) => receipt.giftVouchers.length > 0);
  const withGiftPaid = tickets.some((ticket) => ticket.voucherPaid?.gift);
  const header = [
    'N.º',
    'Fecha de expedición',
    'Hora',
    'Artículos',
    'Base imponible',
    'IVA',
    'Total',
    ...(withVouchers ? ['Cheques regalo vendidos'] : []),
    ...(withGiftPaid ? ['Pagado con cheque regalo'] : []),
    ...rates.flatMap((rate) => [`Base ${rate} %`, `IVA ${rate} %`]),
    'Cliente',
    'NIF cliente',
    'Domicilio cliente',
  ];
  const rows = receipts.map((receipt, index) => {
    const [date, time] = csvDate(receipt.createdAt, timeZone);
    return [
      receipt.numberLabel,
      date,
      time,
      String(receipt.units),
      csvAmount(receipt.baseCents),
      csvAmount(receipt.vatCents),
      csvAmount(receipt.totalCents),
      ...(withVouchers ? [csvAmount(giftVouchersCents(receipt))] : []),
      ...(withGiftPaid ? [csvAmount(voucherPaidSplit(tickets[index]!).giftPaidCents)] : []),
      ...rates.flatMap((rate) => {
        const row = receipt.vat.find((entry) => entry.rate === rate);
        return row ? [csvAmount(row.baseCents), csvAmount(row.vatCents)] : ['', ''];
      }),
      receipt.customer?.name ?? '',
      receipt.customer?.taxId ?? '',
      receipt.customer?.address ?? '',
    ];
  });
  return toCsv([header, ...rows]);
}

/** One row per line sold: the item, its reference, unit price, VAT rate and amount, units and total. */
export function ticketLinesToCsv(tickets: readonly Ticket[], timeZone?: string): string {
  const header = [
    'N.º ticket',
    'Fecha de expedición',
    'Elemento',
    'Referencia',
    'Precio unidad',
    '% IVA',
    'Cantidad de IVA',
    'Cantidad',
    'Total',
    'Base imponible',
  ];
  const rows = tickets.flatMap((ticket) => {
    const receipt = buildReceipt(ticket, EMPTY_SHOP);
    const [date] = csvDate(receipt.createdAt, timeZone);
    return receipt.lines.map((line) => [
      receipt.numberLabel,
      date,
      line.name,
      line.sku,
      csvAmount(line.unitPriceCents),
      String(line.vatRate),
      csvAmount(line.vatCents),
      String(line.quantity),
      csvAmount(line.totalCents),
      csvAmount(line.totalCents - line.vatCents),
    ]);
  });
  return toCsv([header, ...rows]);
}

/** "tickets-2026-11-01_2026-11-30.csv": what was exported and the days it covers. */
export function ticketsFileName(
  kind: 'tickets' | 'lineas',
  range: DateRange,
  today: string,
): string {
  const span =
    range.from && range.to
      ? `${range.from}_${range.to}`
      : range.from
        ? `desde-${range.from}`
        : range.to
          ? `hasta-${range.to}`
          : today;
  return `${kind === 'tickets' ? 'tickets' : 'tickets-lineas'}-${span}.csv`;
}

/** The VAT of a receipt, as its `vat` rows give it: one per rate. */
type VatRow = { rate: number; baseCents: number; vatCents: number };

/**
 * The VAT in one short phrase for the foot of the receipt: "IVA 21 % incluido: 13,85 €" with one
 * rate, "IVA incluido: 15,85 €" with several (their breakdown goes in `vatBreakdown`).
 */
export function vatSummary(vat: readonly VatRow[]): string {
  if (!vat.length) return '';
  if (vat.length === 1) return `IVA ${vat[0].rate} % incluido: ${formatCents(vat[0].vatCents)}`;
  const total = vat.reduce((sum, row) => sum + row.vatCents, 0);
  return `IVA incluido: ${formatCents(total)}`;
}

/** "21 %: base 65,95 €, cuota 13,85 €", one rate after another: the printed table, in a line. */
export function vatBreakdown(vat: readonly VatRow[]): string {
  return vat
    .map(
      (row) =>
        `${row.rate} %: base ${formatCents(row.baseCents)}, cuota ${formatCents(row.vatCents)}`,
    )
    .join(' · ');
}

const DEADLINE_FORMATS = new Map<string, Intl.DateTimeFormat>();

/**
 * The last day a ticket can be exchanged, as the gift receipt prints it, and whether it has passed
 * (from the day after it, as the till warns). `null` with no exchange period (0 days).
 */
export function exchangeDeadline(
  ticket: Pick<Ticket, 'createdAt'>,
  days: number,
  now: number,
  timeZone: string = DEFAULT_TIME_ZONE,
): { text: string; late: boolean } | null {
  const until = expiryAfter(new Date(ticket.createdAt), days);
  if (!until) return null;
  const sameYear =
    todayIn(timeZone, until).slice(0, 4) === todayIn(timeZone, new Date(now)).slice(0, 4);
  const key = `${timeZone}|${sameYear}`;
  let format = DEADLINE_FORMATS.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'short',
      ...(sameYear ? {} : { year: 'numeric' }),
      timeZone,
    });
    DEADLINE_FORMATS.set(key, format);
  }
  const day = format.format(until).replace(/\./g, '');
  const late = isPastPeriod(ticket, days, now);
  return { text: late ? `Plazo de cambio vencido el ${day}` : `Cambios hasta el ${day}`, late };
}

/**
 * Whether «Rectificar» can open Ventas with the ticket: any ticket but a voided one or a
 * rectifying invoice, even one a cash close took in (the rectification goes to the next one).
 */
export function canRectify(ticket: Parameters<typeof rectifyBlock>[0]): boolean {
  return rectifyBlock(ticket) === null;
}

/** Something of the ticket can still be given back: the exchange in Ventas has work to do. */
export function canExchange(ticket: Pick<Ticket, 'lines' | 'voidedAt'>): boolean {
  return !ticket.voidedAt && ticket.lines.some((line) => unitsLeft(line) > 0);
}

const DAY_FORMATS = new Map<string, Intl.DateTimeFormat>();

/** "8 dic 2026" in the app's time zone (or the one given). */
export function formatTicketDay(iso: string, timeZone: string = DEFAULT_TIME_ZONE): string {
  let format = DAY_FORMATS.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone,
    });
    DAY_FORMATS.set(timeZone, format);
  }
  return format.format(new Date(iso)).replace(/\./g, '');
}

/**
 * «Anulado el 8 dic 2026 · Prueba», or «… · Otro motivo: se cobró dos veces»: when a ticket was
 * voided and why. Only the date on one voided before a reason was asked; empty when not voided.
 */
export function voidSummary(
  ticket: Pick<Ticket, 'voidedAt' | 'voidReason' | 'voidNote'>,
  timeZone?: string,
): string {
  if (!ticket.voidedAt) return '';
  const reason = voidReasonText(ticket);
  const when = `Anulado el ${formatTicketDay(ticket.voidedAt, timeZone)}`;
  return reason ? `${when} · ${reason}` : when;
}

/**
 * Whether a voided ticket can be reopened: not a rectifying invoice (another one is made instead)
 * and not one voided inside a cash close (that close is a day already counted).
 */
export function canReopenVoided(
  ticket: Pick<Ticket, 'voidedAt' | 'series' | 'cashClose'>,
): boolean {
  return !!ticket.voidedAt && !ticket.series && ticket.cashClose === undefined;
}

/** Which tickets to show by where they stand for the till; the server filters by it. */
export type StateFilter = 'all' | TicketState;

export const STATE_CHOICES: readonly { id: StateFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'open', label: 'Abiertos' },
  { id: 'closed', label: 'En un cierre' },
  { id: 'voided', label: 'Anulados' },
];

/** What the list shows: tickets and vouchers (compensation and gift ones), or only one of them. */
export type KindFilter = 'all' | 'tickets' | 'vouchers';

export const KIND_CHOICES: readonly { id: KindFilter; label: string }[] = [
  { id: 'all', label: 'Todo' },
  { id: 'tickets', label: 'Tickets' },
  { id: 'vouchers', label: 'Vales' },
];

/** Which vouchers to show by what is left of them. */
export type VoucherFilter = 'all' | VoucherState;

export const VOUCHER_CHOICES: readonly { id: VoucherFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'ok', label: 'Con saldo' },
  { id: 'spent', label: 'Gastados' },
  { id: 'expired', label: 'Caducados' },
  { id: 'voided', label: 'Anulados' },
];

export const VOUCHER_STATE_LABELS: Record<VoucherState, string> = {
  ok: 'Con saldo',
  spent: 'Gastado',
  expired: 'Caducado',
  voided: 'Anulado',
};

/** A voucher with what the list shows already worked out. */
export interface VoucherRow extends Voucher {
  /** "18 nov 2026, 10:32" */
  when: string;
  state: VoucherState;
}

export function toVoucherRows(
  vouchers: readonly Voucher[],
  now: number,
  timeZone?: string,
): VoucherRow[] {
  return vouchers.map((voucher) => ({
    ...voucher,
    when: formatTicketDate(voucher.createdAt, timeZone),
    state: voucherState(voucher, now),
  }));
}

/** Search by the voucher's code (with or without the dash) or the reason it was given. */
export function filterVouchers<T extends Voucher>(vouchers: readonly T[], query: string): T[] {
  const needle = normalizeText(query).replace(/^#\s*/, '');
  if (needle === '') return [...vouchers];
  const code = needle.replace(/-/g, '');
  return vouchers.filter(
    (voucher) =>
      normalizeText(voucher.code).replace(/-/g, '').includes(code) ||
      normalizeText(voucher.compensation?.reason ?? '').includes(needle),
  );
}

/** A row of the list: a ticket or a voucher. */
export type ListEntry =
  | { kind: 'ticket'; id: string; createdAt: string; ticket: TicketRow }
  | { kind: 'voucher'; id: string; createdAt: string; voucher: VoucherRow };

/** Tickets and vouchers in one list, newest first (tickets keep the order they came in). */
export function listEntries(
  tickets: readonly TicketRow[],
  vouchers: readonly VoucherRow[],
): ListEntry[] {
  const entries = tickets.map((ticket): ListEntry => ({
    kind: 'ticket',
    id: ticket.id,
    createdAt: ticket.createdAt,
    ticket,
  }));
  if (!vouchers.length) return entries;
  return entries
    .concat(
      vouchers.map((voucher): ListEntry => ({
        kind: 'voucher',
        id: voucher.id,
        createdAt: voucher.createdAt,
        voucher,
      })),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The badge of a ticket's state in the list: its words, its colour and a line that explains it. */
export interface TicketStateBadge {
  label: string;
  tone: 'danger' | 'success' | null;
  title: string;
}

/**
 * Where a ticket stands for the till, as a badge: voided (with when and why, and the close it
 * stays in when it was voided after one), in a cash close or open.
 */
export function ticketStateBadge(
  ticket: Pick<Ticket, 'voidedAt' | 'voidReason' | 'voidNote' | 'cashClose'>,
  timeZone?: string,
): TicketStateBadge {
  switch (ticketState(ticket)) {
    case 'voided':
      return {
        label: 'Anulado',
        tone: 'danger',
        title:
          voidSummary(ticket, timeZone) +
          (ticket.cashClose !== undefined ? ` · en el cierre de caja n.º ${ticket.cashClose}` : ''),
      };
    case 'closed':
      return {
        label: `Cierre n.º ${ticket.cashClose}`,
        tone: null,
        title: `Cerrado en el cierre de caja n.º ${ticket.cashClose}`,
      };
    case 'open':
      return { label: 'Abierto', tone: 'success', title: 'Entra en el siguiente cierre de caja' };
  }
}

/**
 * The second badge of the state column: «Rectificativa» on a rectifying invoice (with the ticket it
 * corrects) and «Rectificado» on a ticket that has some (naming them); `null` otherwise.
 */
export function rectificationBadge(
  ticket: Pick<Ticket, 'series' | 'rectifies' | 'rectifiedBy'>,
): { label: string; title: string } | null {
  if (ticket.series && ticket.rectifies) {
    return {
      label: 'Rectificativa',
      title: `Factura rectificativa del ticket n.º ${ticketNumberLabel(ticket.rectifies.number)}`,
    };
  }
  if (ticket.rectifiedBy?.length) {
    return {
      label: 'Rectificado',
      title: `Rectificado por ${ticket.rectifiedBy.map(documentNumberLabel).join(', ')}`,
    };
  }
  return null;
}

/** "Ticket n.º 000051" or "Rectificativa R-000003": how the detail and the sheet name a ticket. */
export function ticketTitle(ticket: Pick<Ticket, 'number' | 'series'>): string {
  return ticket.series
    ? `Rectificativa ${documentNumberLabel(ticket)}`
    : `Ticket n.º ${documentNumberLabel(ticket)}`;
}

/** What a voucher forgotten at the till does to a ticket already paid («Aplicar vale»). */
export interface VoucherCorrection {
  /** What the voucher pays: what was due, up to its balance. */
  paysCents: number;
  /** What goes back to the customer, the way they paid: as much as the voucher pays. */
  backCents: number;
  /** «Devuelve 20,00 € en efectivo al cliente» or «Devuelve 20,00 € a la tarjeta». */
  message: string;
}

export function voucherCorrection(
  dueCents: number,
  balanceCents: number,
  method: PaymentMethod,
): VoucherCorrection {
  const paysCents = Math.max(0, Math.min(balanceCents, dueCents));
  const amount = formatCents(paysCents);
  return {
    paysCents,
    backCents: paysCents,
    message:
      method === 'card'
        ? `Devuelve ${amount} a la tarjeta`
        : `Devuelve ${amount} en efectivo al cliente`,
  };
}

/**
 * Whether «Aplicar vale» can correct how a ticket was paid: open (no close, not voided), with
 * something paid in the till for goods (a voucher never pays for a gift voucher) and no voucher yet.
 */
export function canApplyVoucher(
  ticket: Pick<
    Ticket,
    'voidedAt' | 'cashClose' | 'voucherPaid' | 'totalCents' | 'payment' | 'giftVouchers'
  >,
): boolean {
  return (
    !ticket.voidedAt &&
    ticket.cashClose === undefined &&
    !ticket.voucherPaid &&
    ticketDueCents(ticket) > giftVouchersCents(ticket)
  );
}
