import type { CashClose } from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import {
  addTicket,
  invoicedSalesCents,
  invoicesTable,
  isInvoice,
  managementChecks,
  managementFigures,
  newAccumulator,
  ticketSalesCents,
  ticketsFooter,
  vatSummaryTable,
  type ExportTicketWithParty,
} from './management-tables';

const TZ = 'Europe/Madrid';

const line = (unitPriceCents: number, vatRate = 21) => ({ quantity: 1, unitPriceCents, vatRate });

const ticket = (
  number: number,
  createdAt: string,
  extra: Partial<ExportTicketWithParty> = {},
): ExportTicketWithParty => ({
  number,
  lines: [line(1210)],
  totalCents: 1210,
  payment: 'cash',
  cashClose: 1,
  createdAt,
  ...extra,
});

const customer = { name: 'Ana Pérez', taxId: '12345678Z', address: 'Calle Mayor 1' };

/** Three days: plain tickets, an invoice with two rates, a rectifying invoice, an open ticket. */
const tickets: ExportTicketWithParty[] = [
  ticket(1, '2026-11-02T09:00:00.000Z'),
  ticket(2, '2026-11-02T10:00:00.000Z', {
    lines: [line(1210), line(1040, 4)],
    totalCents: 2250,
    payment: 'card',
    customer,
  }),
  ticket(3, '2026-11-02T22:30:00.000Z'), // 23:30 in Madrid: still the 2nd
  ticket(4, '2026-11-03T09:00:00.000Z', {
    voucherPaid: { amountCents: 210 },
  }),
  ticket(1, '2026-11-03T12:00:00.000Z', {
    series: 'R',
    lines: [],
    returns: [line(1210)],
    totalCents: -1210,
    rectifies: { number: 2, createdAt: '2026-11-02T10:00:00.000Z' },
  }),
  ticket(5, '2026-11-04T09:00:00.000Z', { cashClose: undefined }),
];

const accumulate = () => {
  const acc = newAccumulator();
  for (const t of tickets) addTicket(acc, t, TZ);
  return acc;
};

describe('management export tables', () => {
  it('tells invoices from plain tickets', () => {
    expect(tickets.map(isInvoice)).toEqual([false, true, false, false, true, false]);
  });

  it('counts a sale as the closes do: cash, card and ordinary vouchers, not compensations', () => {
    expect(ticketSalesCents(tickets[3]!)).toBe(1210);
    expect(
      ticketSalesCents(
        ticket(9, tickets[0]!.createdAt, { voucherPaid: { amountCents: 210, compensation: true } }),
      ),
    ).toBe(1000);
  });

  it('counts a gift voucher when it is sold, never on the invoice, and not when it is spent', () => {
    const sold = ticket(8, tickets[0]!.createdAt, {
      customer,
      giftVouchers: [{ amountCents: 5000 }],
    });
    expect(ticketSalesCents(sold)).toBe(6210);
    expect(invoicedSalesCents(sold)).toBe(1210);
    const spent = ticket(9, tickets[0]!.createdAt, {
      voucherPaid: { amountCents: 1000, gift: true },
    });
    expect(ticketSalesCents(spent)).toBe(210);
  });

  it('sums the plain tickets by day and rate, with the range of numbers', () => {
    const table = vatSummaryTable(accumulate(), false);
    expect(table.columns.map((c) => c.label)).toEqual([
      'Día',
      'Primer ticket',
      'Último ticket',
      'Tickets',
      'Tipo',
      'Base',
      'Cuota',
      'Total',
    ]);
    expect(table.rows).toEqual([
      ['02/11/2026', '000001', '000003', 2, '21 %', 2000, 420, 2420],
      ['03/11/2026', '000004', '000004', 1, '21 %', 1000, 210, 1210],
      ['04/11/2026', '000005', '000005', 1, '21 %', 1000, 210, 1210],
    ]);
    expect(table.footer).toEqual([
      ['Total', null, null, null, '21 %', 4000, 840, 4840],
      ['Total periodo', null, null, null, null, 4000, 840, 4840],
    ]);
  });

  it('puts the invoices in the summary when asked, numbering by the plain series', () => {
    const table = vatSummaryTable(accumulate(), true);
    expect(table.rows).toEqual([
      ['02/11/2026', '000001', '000003', 3, '21 %', 3000, 630, 3630],
      ['02/11/2026', '000001', '000003', 3, '4 %', 1000, 40, 1040],
      ['03/11/2026', '000004', '000004', 2, '21 %', 0, 0, 0],
      ['04/11/2026', '000005', '000005', 1, '21 %', 1000, 210, 1210],
    ]);
    expect(table.footer.at(-1)).toEqual(['Total periodo', null, null, null, null, 5000, 880, 5880]);
  });

  it('lists the invoices one row per rate, the rectifying one in negative', () => {
    const table = invoicesTable(tickets.filter(isInvoice), TZ);
    expect(table.rows).toEqual([
      [
        '000002',
        '02/11/2026',
        'Ana Pérez',
        '12345678Z',
        'Calle Mayor 1',
        '21 %',
        1000,
        210,
        1210,
        null,
      ],
      [
        '000002',
        '02/11/2026',
        'Ana Pérez',
        '12345678Z',
        'Calle Mayor 1',
        '4 %',
        1000,
        40,
        1040,
        null,
      ],
      [
        'R-000001',
        '03/11/2026',
        null,
        null,
        null,
        '21 %',
        -1000,
        -210,
        -1210,
        '000002 del 02/11/2026',
      ],
    ]);
    expect(table.footer).toEqual([
      ['Total', null, null, null, null, '21 %', 0, 0, 0, null],
      ['Total', null, null, null, null, '4 %', 1000, 40, 1040, null],
      ['Total', '2 facturas', null, null, null, null, 1000, 40, 1040, null],
    ]);
  });

  it('adds up the footer of the tickets table without keeping the tickets', () => {
    expect(ticketsFooter(accumulate())).toEqual([
      ['Total', '6 tickets', null, null, null, 210, 0, 0, 0, 5000, 880, 5880],
    ]);
    expect(ticketsFooter(newAccumulator())).toEqual([]);
  });

  it('gives the figures of the period', () => {
    const figures = managementFigures(accumulate(), []);
    expect(Object.fromEntries(figures.map((f) => [f.label, f.value]))).toEqual({
      Cierres: 0,
      Tickets: 4,
      Facturas: 2,
      Ventas: 1210 + 2250 + 1210 + 1210 - 1210 + 1210,
      'De ello, facturado': 2250 - 1210,
      'Cuota de IVA': 880,
    });
  });

  it('checks the closes against the tickets and explains a gap', () => {
    const acc = accumulate();
    const close = (cashCents: number) =>
      ({ totals: { cashCents, cardCents: 0, voucherPaidCents: 0 } }) as CashClose;
    // Everything but the open ticket (1.210) was closed.
    expect(managementChecks(acc, [close(acc.salesCents - 1210)])).toEqual([
      {
        label: 'Cierres y tickets',
        ok: false,
        detail: expect.stringMatching(/12,10\s€ son tickets aún sin cerrar\.$/),
      },
    ]);
    // A ticket of another period closed in this one, on top.
    const [other] = managementChecks(acc, [close(acc.salesCents - 1210 + 500)]);
    expect(other!.detail).toMatch(/los cierres llevan 5,00\s€ de tickets de otro periodo/);
    // Tickets of the period closed in a close of another one.
    const [later] = managementChecks(acc, [close(acc.salesCents - 1210 - 2000)]);
    expect(later!.detail).toMatch(
      /20,00\s€ son tickets del periodo cerrados en un cierre de otro periodo/,
    );
    const [big] = managementChecks(acc, [close(acc.salesCents - 1210 + 419170)]);
    expect(big!.detail).toMatch(/4\.191,70\s€/);
    const [ok] = managementChecks(acc, [close(acc.salesCents)]);
    expect(ok!.ok).toBe(true);
  });
});
