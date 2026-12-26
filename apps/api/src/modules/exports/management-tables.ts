import {
  RECTIFICATION_SERIES,
  addVatRows,
  byRateDesc,
  csvDate,
  documentNumberLabel,
  giftPaidCents,
  giftVouchersCents,
  salesCents,
  ticketDueCents,
  ticketVatRows,
  type CashClose,
  type CashVatRow,
  type ExportCell,
  type ExportCheck,
  type ExportFigure,
  type ExportTable,
  type TicketCustomer,
  type TicketSeries,
} from '@rayrecords/shared';
import { plural, sum, type ExportTicket } from '../cash/export';

/*
 * The tables of the management export that the till's export did not have: the VAT summary for
 * the ledger (tickets without an invoice, by day and rate, with the first and the last number),
 * the issued invoices one by one, and the figures and checks of the period. Pure functions over
 * what one pass through the tickets of the period adds up (`ExportAccumulator`), so a year of
 * tickets never sits in memory. See docs/EXPORTS.md §2.
 */

/** What the export reads of a ticket besides what the till adds up. */
export type ExportTicketWithParty = ExportTicket & {
  customer?: TicketCustomer | undefined;
  rectifies?: { number: number; series?: TicketSeries | undefined; createdAt: string | Date };
};

/**
 * An invoice, for the ledger: a ticket made out to a customer (a qualified simplified invoice) or
 * a rectifying invoice (series R). The rest are plain tickets, summed by day; so is one that only
 * sold gift vouchers, which invoices nothing yet.
 */
export function isInvoice(
  ticket: Pick<ExportTicketWithParty, 'customer' | 'series' | 'lines' | 'returns'>,
): boolean {
  if (ticket.series === RECTIFICATION_SERIES) return true;
  return !!ticket.customer && ticket.lines.length + (ticket.returns?.length ?? 0) > 0;
}

/**
 * What a ticket adds to what the till sold, as the closes count it (`salesCents`): what it took in
 * cash or by card plus what an ordinary voucher paid; a compensation voucher is not a sale, and a
 * gift voucher was one already, the day it was sold.
 */
export function ticketSalesCents(ticket: ExportTicket): number {
  const voucher = ticket.voucherPaid;
  return (
    ticketDueCents(ticket) +
    (voucher && !voucher.compensation && !voucher.gift ? voucher.amountCents : 0)
  );
}

/** What part of the sales of an invoice it invoices: the gift vouchers sold with it are not on it. */
export function invoicedSalesCents(invoice: ExportTicket): number {
  return ticketSalesCents(invoice) - giftVouchersCents(invoice);
}

/** The tickets of a day in one group (the plain ones, or all of them): how many, their range and their VAT. */
interface DayGroup {
  tickets: number;
  /** First and last number of the plain series; a rectifying invoice is numbered on its own. */
  first: number | null;
  last: number | null;
  vat: Map<number, CashVatRow>;
}

/** What the tickets of a period add up to, by day (`dd/mm/aaaa`, in the order they came). */
export interface ExportAccumulator {
  days: Map<string, { plain: DayGroup; all: DayGroup }>;
  tickets: number;
  invoices: number;
  /** What the till sold (as the closes count it), and of that what is not in a close yet. */
  salesCents: number;
  openSalesCents: number;
  invoicedSalesCents: number;
  /** For the footer of the tickets table. */
  voucherPaidCents: number;
  compensationCents: number;
  giftVouchersCents: number;
  giftPaidCents: number;
  baseCents: number;
  vatCents: number;
  totalCents: number;
}

const newGroup = (): DayGroup => ({ tickets: 0, first: null, last: null, vat: new Map() });

export function newAccumulator(): ExportAccumulator {
  return {
    days: new Map(),
    tickets: 0,
    invoices: 0,
    salesCents: 0,
    openSalesCents: 0,
    invoicedSalesCents: 0,
    voucherPaidCents: 0,
    compensationCents: 0,
    giftVouchersCents: 0,
    giftPaidCents: 0,
    baseCents: 0,
    vatCents: 0,
    totalCents: 0,
  };
}

/** Adds a ticket of the period (not voided), in date order. */
export function addTicket(
  acc: ExportAccumulator,
  ticket: ExportTicketWithParty,
  timeZone: string,
): void {
  const [day] = csvDate(ticket.createdAt, timeZone);
  let entry = acc.days.get(day);
  if (!entry) {
    entry = { plain: newGroup(), all: newGroup() };
    acc.days.set(day, entry);
  }
  const invoice = isInvoice(ticket);
  const vat = ticketVatRows(ticket);
  for (const group of invoice ? [entry.all] : [entry.all, entry.plain]) {
    group.tickets += 1;
    if (!ticket.series) {
      group.first = group.first === null ? ticket.number : Math.min(group.first, ticket.number);
      group.last = group.last === null ? ticket.number : Math.max(group.last, ticket.number);
    }
    addVatRows(group.vat, vat);
  }

  const sales = ticketSalesCents(ticket);
  acc.tickets += 1;
  acc.salesCents += sales;
  if (ticket.cashClose === undefined) acc.openSalesCents += sales;
  if (invoice) {
    acc.invoices += 1;
    acc.invoicedSalesCents += invoicedSalesCents(ticket);
  }
  const voucher = ticket.voucherPaid?.amountCents ?? 0;
  if (ticket.voucherPaid?.compensation) acc.compensationCents += voucher;
  else if (ticket.voucherPaid?.gift) acc.giftPaidCents += voucher;
  else acc.voucherPaidCents += voucher;
  acc.giftVouchersCents += giftVouchersCents(ticket);
  for (const row of vat) {
    acc.baseCents += row.baseCents;
    acc.vatCents += row.vatCents;
  }
  acc.totalCents += ticket.totalCents;
}

const rateLabel = (rate: number) => `${rate} %`;

/** The amounts of a VAT row, as every table gives them. */
const vatCells = (row: Omit<CashVatRow, 'rate'>) => [row.baseCents, row.vatCents, row.totalCents];

/**
 * The total rows of a table with VAT: one per rate, then the period in all (`label` in its first
 * cells). `before` is how many columns come before the rate, `after` how many follow the amounts.
 */
function vatFooter(
  period: ReadonlyMap<number, CashVatRow>,
  label: ExportCell[],
  before: number,
  after = 0,
): ExportCell[][] {
  const rates = byRateDesc(period.values());
  if (!rates.length) return [];
  const blanks = (count: number): null[] => Array<null>(count).fill(null);
  const all = {
    baseCents: sum(rates, (r) => r.baseCents),
    vatCents: sum(rates, (r) => r.vatCents),
    totalCents: sum(rates, (r) => r.totalCents),
  };
  return [
    ...rates.map((row) => [
      'Total',
      ...blanks(before - 1),
      rateLabel(row.rate),
      ...vatCells(row),
      ...blanks(after),
    ]),
    [...label, ...blanks(before + 1 - label.length), ...vatCells(all), ...blanks(after)],
  ];
}

/**
 * The VAT summary for the ledger: one row per day and rate with the range of tickets it covers,
 * then the period by rate and in all. Without `withInvoices` only the plain tickets, since the
 * invoices go one by one in their own table.
 */
export function vatSummaryTable(acc: ExportAccumulator, withInvoices: boolean): ExportTable {
  const rows: ExportCell[][] = [];
  const period = new Map<number, CashVatRow>();
  for (const [day, entry] of acc.days) {
    const group = withInvoices ? entry.all : entry.plain;
    if (!group.tickets) continue;
    const first = group.first === null ? null : documentNumberLabel({ number: group.first });
    const last = group.last === null ? null : documentNumberLabel({ number: group.last });
    for (const row of byRateDesc(group.vat.values())) {
      rows.push([day, first, last, group.tickets, rateLabel(row.rate), ...vatCells(row)]);
    }
    addVatRows(period, group.vat.values());
  }
  return {
    columns: [
      { label: 'Día', kind: 'date' },
      { label: 'Primer ticket', kind: 'text' },
      { label: 'Último ticket', kind: 'text' },
      { label: 'Tickets', kind: 'int' },
      { label: 'Tipo', kind: 'text' },
      { label: 'Base', kind: 'money' },
      { label: 'Cuota', kind: 'money' },
      { label: 'Total', kind: 'money' },
    ],
    rows,
    footer: vatFooter(period, ['Total periodo'], 4),
  };
}

/**
 * The issued invoices one by one, oldest first: a row per invoice and rate (an invoice with two
 * rates takes two rows, as the ledger does), the customer, and on a rectifying invoice the one it
 * corrects. Then the totals by rate and in all.
 */
export function invoicesTable(
  invoices: readonly ExportTicketWithParty[],
  timeZone: string,
): ExportTable {
  const rows: ExportCell[][] = [];
  const period = new Map<number, CashVatRow>();
  for (const invoice of invoices) {
    const vat = ticketVatRows(invoice);
    const [day] = csvDate(invoice.createdAt, timeZone);
    const rectifies = invoice.rectifies
      ? `${documentNumberLabel(invoice.rectifies)} del ${csvDate(invoice.rectifies.createdAt, timeZone)[0]}`
      : null;
    for (const row of vat) {
      rows.push([
        documentNumberLabel(invoice),
        day,
        invoice.customer?.name ?? null,
        invoice.customer?.taxId ?? null,
        invoice.customer?.address ?? null,
        rateLabel(row.rate),
        ...vatCells(row),
        rectifies,
      ]);
    }
    addVatRows(period, vat);
  }
  return {
    columns: [
      { label: 'Número', kind: 'text' },
      { label: 'Fecha', kind: 'date' },
      { label: 'Cliente', kind: 'text', wide: true },
      { label: 'NIF', kind: 'text' },
      { label: 'Dirección', kind: 'text', wide: true },
      { label: 'Tipo', kind: 'text' },
      { label: 'Base', kind: 'money' },
      { label: 'Cuota', kind: 'money' },
      { label: 'Total', kind: 'money' },
      { label: 'Rectifica', kind: 'text', wide: true },
    ],
    rows,
    footer: vatFooter(period, ['Total', plural(invoices.length, 'factura', 'facturas')], 5, 1),
  };
}

/** The total row of the tickets table, from what the pass added up. */
export function ticketsFooter(acc: ExportAccumulator): ExportCell[][] {
  if (!acc.tickets) return [];
  return [
    [
      'Total',
      plural(acc.tickets, 'ticket', 'tickets'),
      null,
      null,
      null,
      acc.voucherPaidCents,
      acc.compensationCents,
      acc.giftVouchersCents,
      acc.giftPaidCents,
      acc.baseCents,
      acc.vatCents,
      acc.totalCents,
    ],
  ];
}

const EUROS = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  useGrouping: 'always',
});
const euros = (cents: number) => EUROS.format(cents / 100);

/** The figures of the period, for the preview and the «Resumen» sheet. */
export function managementFigures(
  acc: ExportAccumulator,
  closes: readonly CashClose[],
): ExportFigure[] {
  return [
    { label: 'Cierres', kind: 'int', value: closes.length },
    { label: 'Tickets', kind: 'int', value: acc.tickets - acc.invoices },
    { label: 'Facturas', kind: 'int', value: acc.invoices },
    { label: 'Ventas', kind: 'money', value: acc.salesCents },
    { label: 'De ello, facturado', kind: 'money', value: acc.invoicedSalesCents },
    { label: 'Cuota de IVA', kind: 'money', value: acc.vatCents },
    ...(acc.giftVouchersCents
      ? [
          {
            label: 'De ello, cheques regalo (sin IVA aún)',
            kind: 'money' as const,
            value: acc.giftVouchersCents,
          },
        ]
      : []),
    ...(acc.giftPaidCents
      ? [
          {
            label: 'Pagado con cheques regalo (ya contado)',
            kind: 'money' as const,
            value: acc.giftPaidCents,
          },
        ]
      : []),
  ];
}

/**
 * The closes against the tickets of the period. They match when every ticket sold in the period
 * was closed in it; otherwise the gap says what part is tickets still in the open till, and the
 * rest is tickets sold in one period and closed in another, or voided after their close.
 */
export function managementChecks(
  acc: ExportAccumulator,
  closes: readonly CashClose[],
): ExportCheck[] {
  const closed = sum(closes, (close) => salesCents(close.totals));
  const gap = closed - acc.salesCents;
  if (gap === 0) {
    return [
      {
        label: 'Cierres y tickets',
        ok: true,
        detail: `Los cierres suman lo mismo que los tickets del periodo: ${euros(closed)}.`,
      },
    ];
  }
  // What the closes hold that is not a ticket of the period closed in it: above zero, tickets of
  // another period (or voided after their close); below zero, tickets of the period whose close
  // falls in another one.
  const other = gap + acc.openSalesCents;
  const reasons: string[] = [];
  if (acc.openSalesCents) reasons.push(`${euros(acc.openSalesCents)} son tickets aún sin cerrar`);
  if (other > 0) {
    reasons.push(
      `los cierres llevan ${euros(other)} de tickets de otro periodo, o anulados después del cierre`,
    );
  } else if (other < 0) {
    reasons.push(`${euros(-other)} son tickets del periodo cerrados en un cierre de otro periodo`);
  }
  return [
    {
      label: 'Cierres y tickets',
      ok: false,
      detail: `Los cierres suman ${euros(closed)} y los tickets ${euros(acc.salesCents)}: ${reasons.join('; ')}.`,
    },
  ];
}
