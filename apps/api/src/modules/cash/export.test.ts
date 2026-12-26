import type { CashClose, Ticket } from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import { closesTable, ticketRow } from './export';

const TZ = 'Europe/Madrid';
const NONE = new Map<number, number>();

const ticket = (number: number, createdAt: string, extra: Partial<Ticket> = {}): Ticket => ({
  id: String(number).padStart(24, '0'),
  number,
  lines: [{ productId: 'a'.repeat(24), name: 'Disco', quantity: 1, unitPriceCents: 1210 }],
  totalCents: 1210,
  createdAt,
  ...extra,
});

const close = (number: number, overrides: Partial<CashClose> = {}): CashClose => ({
  id: String(number).padStart(24, '0'),
  number,
  since: null,
  totals: {
    tickets: 2,
    firstNumber: 1,
    lastNumber: 2,
    firstAt: null,
    lastAt: null,
    totalCents: 3000,
    cashCents: 1000,
    cardCents: 1500,
    voucherPaidCents: 500,
    exchanges: 0,
    returnedCents: 0,
    vouchersIssued: 0,
    vouchersIssuedCents: 0,
    vat: [],
  },
  openingCents: 15000,
  movements: { count: 1, inCents: 0, outCents: 450 },
  expectedCents: 15550,
  counts: [],
  countedCents: 15500,
  differenceCents: -50,
  keptCents: 15000,
  withdrawnCents: 500,
  note: '',
  createdAt: '2026-12-03T19:47:00.000Z',
  ...overrides,
});

describe('cash exports', () => {
  it('lists the closes in the order given with a total row', () => {
    const table = closesTable([close(40, { differenceCents: 0 }), close(41)], TZ, NONE);
    expect(table.rows.map((row) => row[0])).toEqual([40, 41]);
    expect(table.rows[1]).toEqual([
      41,
      '03/12/2026',
      '20:47',
      2,
      1000,
      1500,
      500,
      3000,
      0,
      0,
      0,
      0,
      0,
      450,
      15000,
      15550,
      15500,
      -50,
      15000,
      500,
      '',
    ]);
    expect(table.footer[0]!.slice(0, 4)).toEqual(['Total', '2 cierres', null, 4]);
    expect(table.footer[0]![17]).toBe(-50);
    expect(closesTable([], TZ, NONE).footer).toEqual([]);
  });

  it('gives the compensations of each close apart, outside the total', () => {
    const base = close(42);
    const table = closesTable(
      [base, close(43, { totals: { ...base.totals, compensationCents: 800 } })],
      TZ,
      NONE,
    );
    const column = table.columns.findIndex((c) => c.label === 'Compensaciones');
    const total = table.columns.findIndex((c) => c.label === 'Total');
    // A close made before compensations existed reads as 0.
    expect(table.rows.map((row) => row[column])).toEqual([0, 800]);
    expect(table.rows[1]![total]).toBe(3000);
    expect(table.footer[0]![column]).toBe(800);
  });

  it('keeps the gift vouchers sold in the total of each close, and what they paid out of it', () => {
    const base = close(42);
    const table = closesTable(
      [
        base,
        close(43, { totals: { ...base.totals, giftVouchersCents: 1000, giftPaidCents: 700 } }),
      ],
      TZ,
      NONE,
    );
    const column = table.columns.findIndex((c) => c.label === 'Cheques regalo vendidos');
    const total = table.columns.findIndex((c) => c.label === 'Total');
    expect(table.rows.map((row) => row[column])).toEqual([0, 1000]);
    expect(table.rows.map((row) => row[total])).toEqual([3000, 3000]);
    expect(table.footer[0]![column]).toBe(1000);
    expect(table.rows.map((row) => row[column + 1])).toEqual([0, 700]);
    expect(table.footer[0]![column + 1]).toBe(700);
  });

  it('says what part of each total was invoiced, right after it', () => {
    const table = closesTable([close(1), close(2)], TZ, new Map([[2, 1200]]));
    const column = table.columns.findIndex((c) => c.label === 'De ello, facturado');
    expect(table.columns[column - 1]!.label).toBe('Total');
    expect(table.rows.map((row) => row[column])).toEqual([0, 1200]);
    expect(table.footer[0]![column]).toBe(1200);
  });

  it('lists every ticket with its close, its payment and its VAT', () => {
    const tickets = [
      ticket(1, '2026-11-03T10:00:00.000Z', {
        voucherPaid: { code: 'VL1', amountCents: 500, balanceCents: 0 },
      }),
      ticket(2, '2026-11-03T12:00:00.000Z', { payment: 'card', cashClose: 38 }),
    ];
    expect(tickets.map((t) => ticketRow(t, TZ))).toEqual([
      ['000001', '03/11/2026', '11:00', null, 'Efectivo', 500, 0, 0, 0, 1000, 210, 1210],
      ['000002', '03/11/2026', '13:00', 38, 'Tarjeta', 0, 0, 0, 0, 1000, 210, 1210],
    ]);
  });

  it('gives what a compensation voucher paid in its own column, not as a voucher', () => {
    const tickets = [
      ticket(1, '2026-11-03T10:00:00.000Z', {
        voucherPaid: { code: 'VL1', amountCents: 300, balanceCents: 0, compensation: true },
      }),
      ticket(2, '2026-11-03T12:00:00.000Z', {
        voucherPaid: { code: 'VL2', amountCents: 200, balanceCents: 0 },
      }),
      ticket(3, '2026-11-03T13:00:00.000Z', {
        voucherPaid: { code: 'VL3', amountCents: 100, balanceCents: 0, gift: true },
      }),
    ];
    expect(tickets.map((t) => ticketRow(t, TZ).slice(5, 9))).toEqual([
      [0, 300, 0, 0],
      [200, 0, 0, 0],
      [0, 0, 0, 100],
    ]);
  });
});
