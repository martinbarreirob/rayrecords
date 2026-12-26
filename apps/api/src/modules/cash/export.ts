import {
  PAYMENT_LABELS,
  csvDate,
  giftPaidCents,
  giftVouchersCents,
  salesCents,
  documentNumberLabel,
  ticketPayment,
  ticketVatRows,
  type CashClose,
  type ExportCell,
  type ExportColumn,
  type ExportTable,
  type TicketForTotals,
} from '@rayrecords/shared';

/*
 * The till's tables for the export module (`modules/exports`): one row per close, and one per
 * ticket. The management provider adds the VAT summary and the invoices (`management-tables.ts`).
 */

/** What an export reads of a ticket: what the till adds up, and the close that took it in. */
export type ExportTicket = TicketForTotals & { cashClose?: number };

export const sum = <T>(items: readonly T[], value: (item: T) => number) =>
  items.reduce((total, item) => total + value(item), 0);

export const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/**
 * One row per close, in the order given (oldest first): payments, what compensation vouchers paid
 * (not a sale, so outside the total), the gift vouchers sold (inside the total) and what gift
 * vouchers paid (already counted when they were sold, so outside it), movements, the count and what went to the bank. `invoiced` is
 * what part of each total was invoiced, by close number, so the invoices listed apart are not counted
 * twice.
 */
export function closesTable(
  closes: readonly CashClose[],
  timeZone: string,
  invoiced: ReadonlyMap<number, number>,
): ExportTable {
  return {
    columns: [
      { label: 'N.º', kind: 'int' },
      { label: 'Fecha', kind: 'date' },
      { label: 'Hora', kind: 'text' },
      { label: 'Tickets', kind: 'int' },
      { label: 'Efectivo', kind: 'money' },
      { label: 'Tarjeta', kind: 'money' },
      { label: 'Vales', kind: 'money' },
      { label: 'Total', kind: 'money' },
      { label: 'De ello, facturado', kind: 'money' },
      { label: 'Compensaciones', kind: 'money' },
      { label: 'Cheques regalo vendidos', kind: 'money' },
      { label: 'Pagado con cheques regalo', kind: 'money' },
      { label: 'Entradas', kind: 'money' },
      { label: 'Salidas', kind: 'money' },
      { label: 'Fondo', kind: 'money' },
      { label: 'Debería haber', kind: 'money' },
      { label: 'Contado', kind: 'money' },
      { label: 'Arqueo', kind: 'signed' },
      { label: 'Se deja en caja', kind: 'money' },
      { label: 'Al banco', kind: 'money' },
      { label: 'Nota', kind: 'text', wide: true },
    ],
    rows: closes.map((close) => [
      close.number,
      ...csvDate(close.createdAt, timeZone),
      close.totals.tickets,
      close.totals.cashCents,
      close.totals.cardCents,
      close.totals.voucherPaidCents,
      salesCents(close.totals),
      invoiced.get(close.number) ?? 0,
      close.totals.compensationCents ?? 0,
      close.totals.giftVouchersCents ?? 0,
      close.totals.giftPaidCents ?? 0,
      close.movements.inCents,
      close.movements.outCents,
      close.openingCents,
      close.expectedCents,
      close.countedCents,
      close.differenceCents,
      close.keptCents,
      close.withdrawnCents,
      close.note,
    ]),
    footer: closes.length
      ? [
          [
            'Total',
            plural(closes.length, 'cierre', 'cierres'),
            null,
            sum(closes, (c) => c.totals.tickets),
            sum(closes, (c) => c.totals.cashCents),
            sum(closes, (c) => c.totals.cardCents),
            sum(closes, (c) => c.totals.voucherPaidCents),
            sum(closes, (c) => salesCents(c.totals)),
            sum(closes, (c) => invoiced.get(c.number) ?? 0),
            sum(closes, (c) => c.totals.compensationCents ?? 0),
            sum(closes, (c) => c.totals.giftVouchersCents ?? 0),
            sum(closes, (c) => c.totals.giftPaidCents ?? 0),
            sum(closes, (c) => c.movements.inCents),
            sum(closes, (c) => c.movements.outCents),
            null,
            null,
            null,
            sum(closes, (c) => c.differenceCents),
            null,
            sum(closes, (c) => c.withdrawnCents),
            null,
          ],
        ]
      : [],
  };
}

/** The columns of the tickets table, one ticket a row (`ticketRow`). */
export const TICKET_COLUMNS: readonly ExportColumn[] = [
  { label: 'Ticket', kind: 'text' },
  { label: 'Fecha', kind: 'date' },
  { label: 'Hora', kind: 'text' },
  { label: 'Cierre', kind: 'int' },
  { label: 'Pago', kind: 'text' },
  { label: 'Vale', kind: 'money' },
  { label: 'Compensación', kind: 'money' },
  { label: 'Cheques regalo vendidos', kind: 'money' },
  { label: 'Pagado con cheque regalo', kind: 'money' },
  { label: 'Base', kind: 'money' },
  { label: 'IVA', kind: 'money' },
  { label: 'Total', kind: 'money' },
];

/** A ticket as a row: its close, how it was paid (each kind of voucher apart) and its VAT. */
export function ticketRow(ticket: ExportTicket, timeZone: string): ExportCell[] {
  const vat = ticketVatRows(ticket);
  const voucherCents = ticket.voucherPaid?.amountCents ?? 0;
  const { compensation, gift } = ticket.voucherPaid ?? {};
  return [
    documentNumberLabel(ticket),
    ...csvDate(ticket.createdAt, timeZone),
    ticket.cashClose ?? null,
    PAYMENT_LABELS[ticketPayment(ticket)],
    compensation || gift ? 0 : voucherCents,
    compensation ? voucherCents : 0,
    giftVouchersCents(ticket),
    giftPaidCents(ticket),
    sum(vat, (r) => r.baseCents),
    sum(vat, (r) => r.vatCents),
    ticket.totalCents,
  ];
}
