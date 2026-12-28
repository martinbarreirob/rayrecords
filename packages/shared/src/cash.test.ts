import { describe, expect, it } from 'vitest';
import {
  cashMovementTotals,
  cashSuggestions,
  cashTotals,
  changeCents,
  closeFigures,
  countedCents,
  expectedCashCents,
  needsDifferenceNote,
  openingAfter,
  salesCents,
  ticketCashCents,
  ticketsCashCents,
  ticketPayment,
  ticketState,
  ticketDueCents,
  ticketSalesCents,
  isRefund,
  VOID_REASONS,
  VOID_REASON_LABELS,
  voidReasonText,
} from './cash';
import { csvAmount } from './csv';
import { buildReceipt, rectifyBlock } from './receipt';
import { EMPTY_SHOP } from './shop';
import type { Ticket } from './schemas/sales';

const line = (quantity: number, unitPriceCents: number, vatRate = 21) => ({
  productId: 'a'.repeat(24),
  name: 'X',
  quantity,
  unitPriceCents,
  vatRate,
});

const ticket = (number: number, extra: Partial<Ticket> = {}): Ticket => ({
  id: String(number).padStart(24, '0'),
  number,
  lines: [line(1, 1000)],
  totalCents: 1000,
  createdAt: `2026-12-0${number}T10:00:00.000Z`,
  ...extra,
});

describe('payments', () => {
  it('reads a ticket without a payment as cash', () => {
    expect(ticketPayment({})).toBe('cash');
    expect(ticketPayment({ payment: 'card' })).toBe('card');
  });

  it('works out the change, never below zero', () => {
    expect(changeCents(2000, 1290)).toBe(710);
    expect(changeCents(1000, 1290)).toBe(0);
  });

  it('suggests the exact amount and the usual notes above it', () => {
    expect(cashSuggestions(1290)).toEqual([1290, 1300, 1500, 2000, 5000]);
    expect(cashSuggestions(2000)).toEqual([2000, 5000, 10000]);
    expect(cashSuggestions(0)).toEqual([]);
  });

  it('prints how a ticket was paid and the change on its receipt', () => {
    const paid = buildReceipt(ticket(1, { payment: 'cash', cashGivenCents: 2000 }), EMPTY_SHOP);
    expect(paid.payment).toEqual({ method: 'cash', givenCents: 2000, changeCents: 1000 });
    expect(buildReceipt(ticket(1, { payment: 'card' }), EMPTY_SHOP).payment).toEqual({
      method: 'card',
      givenCents: null,
      changeCents: null,
    });
    // A voucher that pays it all leaves nothing to pay.
    const voucher = ticket(1, {
      voucherPaid: { code: 'VL-AAAAAA', amountCents: 1000, balanceCents: 0 },
    });
    expect(buildReceipt(voucher, EMPTY_SHOP).payment).toBeNull();
  });
});

describe('cashTotals', () => {
  it('adds up the counted notes and coins', () => {
    expect(
      countedCents([
        { valueCents: 2000, quantity: 3 },
        { valueCents: 50, quantity: 4 },
      ]),
    ).toBe(6200);
  });

  it('is empty with no tickets', () => {
    const totals = cashTotals([]);
    expect(totals.tickets).toBe(0);
    expect(totals.firstNumber).toBeNull();
    expect(totals.vat).toEqual([]);
  });

  it('splits what the till took by method and keeps vouchers apart', () => {
    const totals = cashTotals([
      ticket(2, { payment: 'card' }),
      ticket(1),
      ticket(3, {
        payment: 'cash',
        voucherPaid: { code: 'VL-AAAAAA', amountCents: 400, balanceCents: 0 },
      }),
    ]);
    expect(totals).toMatchObject({
      tickets: 3,
      firstNumber: 1,
      lastNumber: 3,
      firstAt: '2026-12-01T10:00:00.000Z',
      lastAt: '2026-12-03T10:00:00.000Z',
      totalCents: 3000,
      cashCents: 1000 + 600,
      cardCents: 1000,
      voucherPaidCents: 400,
    });
  });

  it('keeps what compensation vouchers paid out of the vouchers and out of the sales', () => {
    const totals = cashTotals([
      ticket(1),
      ticket(2, {
        payment: 'card',
        voucherPaid: { code: 'VL-AAAAAA', amountCents: 300, balanceCents: 0, compensation: true },
      }),
      ticket(3, {
        voucherPaid: { code: 'VL-BBBBBB', amountCents: 200, balanceCents: 0 },
      }),
    ]);
    expect(totals).toMatchObject({
      totalCents: 3000,
      cashCents: 1000 + 800,
      cardCents: 700,
      voucherPaidCents: 200,
      compensationCents: 300,
    });
    expect(salesCents(totals)).toBe(2700);
  });

  it('counts exchanges, the vouchers they issued and the VAT net of returns', () => {
    const exchange = ticket(4, {
      lines: [line(1, 500, 10)],
      returns: [{ ...line(1, 2000), restock: true }],
      exchangeOf: { ticketId: 'b'.repeat(24), number: 1 },
      totalCents: -1500,
      voucherIssued: { code: 'VL-BBBBBB', amountCents: 1500, expiresAt: null },
    });
    const totals = cashTotals([ticket(1), exchange]);
    expect(totals).toMatchObject({
      totalCents: -500,
      cashCents: 1000,
      exchanges: 1,
      returnedCents: 2000,
      vouchersIssued: 1,
      vouchersIssuedCents: 1500,
    });
    expect(totals.vat).toEqual([
      { rate: 21, baseCents: 826 - 1653, vatCents: 174 - 347, totalCents: -1000 },
      { rate: 10, baseCents: 455, vatCents: 45, totalCents: 500 },
    ]);
  });
});

describe('cash movements', () => {
  it('adds up what went in and what went out apart', () => {
    expect(
      cashMovementTotals([
        { type: 'out', amountCents: 4500 },
        { type: 'in', amountCents: 2000 },
        { type: 'out', amountCents: 500 },
      ]),
    ).toEqual({ count: 3, inCents: 2000, outCents: 5000 });
    expect(cashMovementTotals([])).toEqual({ count: 0, inCents: 0, outCents: 0 });
  });

  it('expects the float plus the cash taken plus what went in minus what went out', () => {
    expect(expectedCashCents(15000, 41250, { inCents: 2000, outCents: 4500 })).toBe(53750);
  });

  it('asks for a reason only above 2 euros of difference either way', () => {
    expect(needsDifferenceNote(0)).toBe(false);
    expect(needsDifferenceNote(200)).toBe(false);
    expect(needsDifferenceNote(-200)).toBe(false);
    expect(needsDifferenceNote(201)).toBe(true);
    expect(needsDifferenceNote(-520)).toBe(true);
  });
});

describe('cash export CSV', () => {
  it('writes amounts with comma decimals and no thousands separator', () => {
    expect(csvAmount(123456)).toBe('1234,56');
    expect(csvAmount(5)).toBe('0,05');
    expect(csvAmount(-520)).toBe('-5,20');
    expect(csvAmount(0)).toBe('0,00');
  });
});

describe('tickets left out of a close', () => {
  it('asks what stays to cover their cash', () => {
    const base = { expectedCents: 8000, countedCents: 8000, keptCents: 2000 };
    expect(closeFigures(base).deferredCovered).toBe(true);
    expect(closeFigures({ ...base, deferredCents: 3000 }).deferredCovered).toBe(false);
    expect(closeFigures({ ...base, keptCents: 3000, deferredCents: 3000 })).toMatchObject({
      deferredCovered: true,
      withdrawnCents: 5000,
    });
  });

  it('starts the next period from what stayed minus their cash', () => {
    expect(openingAfter(null)).toBe(0);
    expect(openingAfter({ keptCents: 5000 })).toBe(5000);
    expect(openingAfter({ keptCents: 5000, deferredCents: 1200 })).toBe(3800);
  });

  it('counts as cash only what was paid in cash, after a voucher', () => {
    expect(ticketCashCents({ totalCents: 1000 })).toBe(1000);
    expect(ticketCashCents({ totalCents: 1000, payment: 'card' })).toBe(0);
    expect(ticketCashCents({ totalCents: 1000, voucherPaid: { amountCents: 400 } })).toBe(600);
    expect(
      ticketsCashCents([
        { totalCents: 1000 },
        { totalCents: 500, payment: 'card' },
        { totalCents: 300 },
      ]),
    ).toBe(1300);
    expect(ticketsCashCents([])).toBe(0);
  });

  it('tells where a ticket stands for the till', () => {
    expect(ticketState({})).toBe('open');
    expect(ticketState({ cashClose: 2 })).toBe('closed');
    expect(ticketState({ cashClose: 2, voidedAt: '2026-11-18T10:00:00.000Z' })).toBe('voided');
    expect(ticketState({ voidedAt: '2026-11-18T10:00:00.000Z' })).toBe('voided');
  });
});

describe('void reasons', () => {
  it('has a Spanish label for every reason', () => {
    expect(VOID_REASONS.map((reason) => VOID_REASON_LABELS[reason])).toEqual([
      'Prueba',
      'Ticket duplicado',
      'El cliente no compró',
      'Otro motivo',
    ]);
  });

  it('says why a ticket was voided, with its note, and nothing for an old void', () => {
    expect(voidReasonText({ voidReason: 'duplicate' })).toBe('Ticket duplicado');
    expect(voidReasonText({ voidReason: 'other', voidNote: ' Se cobró dos veces ' })).toBe(
      'Otro motivo: Se cobró dos veces',
    );
    expect(voidReasonText({ voidReason: 'test', voidNote: 'Caja nueva' })).toBe(
      'Prueba: Caja nueva',
    );
    expect(voidReasonText({})).toBe('');
  });
});

describe('rectifications in the till', () => {
  const rectification = (number: number, totalCents: number, extra: Partial<Ticket> = {}) =>
    ticket(number, {
      series: 'R',
      lines: [],
      returns: [{ ...line(1, -totalCents), restock: true }],
      totalCents,
      rectifies: { ticketId: 'b'.repeat(24), number: 1, createdAt: '2026-12-01T10:00:00.000Z' },
      ...extra,
    });

  it('reads a refund as money going out, and an exchange voucher as nothing through the till', () => {
    expect(ticketDueCents({ totalCents: -800, payment: 'cash' })).toBe(-800);
    expect(isRefund({ totalCents: -800, payment: 'card' })).toBe(true);
    // An exchange that left a voucher has no payment: nothing went through the till.
    expect(ticketDueCents({ totalCents: -800 })).toBe(0);
    expect(isRefund({ totalCents: -800 })).toBe(false);
    expect(ticketCashCents({ totalCents: -800, payment: 'cash' })).toBe(-800);
    expect(ticketCashCents({ totalCents: -800, payment: 'card' })).toBe(0);
    expect(ticketsCashCents([{ totalCents: 1000 }, { totalCents: -300, payment: 'cash' }])).toBe(
      700,
    );
  });

  it('takes a cash refund off the cash and a card refund off the card, so off the sales', () => {
    const totals = cashTotals([
      ticket(1),
      ticket(2, { payment: 'card' }),
      rectification(1, -300, { payment: 'cash', createdAt: '2026-12-05T10:00:00.000Z' }),
      rectification(2, -200, { payment: 'card', createdAt: '2026-12-06T10:00:00.000Z' }),
    ]);
    expect(totals).toMatchObject({
      tickets: 4,
      totalCents: 1500,
      cashCents: 700,
      cardCents: 800,
      rectifications: 2,
      rectificationsCents: -500,
    });
    expect(salesCents(totals)).toBe(1500);
    expect(expectedCashCents(1000, totals.cashCents, { inCents: 0, outCents: 0 })).toBe(1700);
    // The VAT is net of what the rectifications took off.
    expect(totals.vat.reduce((sum, row) => sum + row.totalCents, 0)).toBe(1500);
  });

  it('says what each ticket sold exactly as the close that takes it in', () => {
    const paid = (kind: object) => ({
      voucherPaid: { code: 'VL-AAAAAA', amountCents: 1000, balanceCents: 0, ...kind },
    });
    const cases: [Partial<Ticket>, number][] = [
      [{}, 1000],
      [paid({}), 1000],
      [paid({ compensation: true }), 0],
      [paid({ gift: true }), 0],
      [{ ...paid({ compensation: true }), totalCents: 1500 }, 500],
      [{ giftVouchers: [{ code: 'VL-BBBBBB', amountCents: 3000, expiresAt: null }] }, 4000],
      // An exchange that leaves a voucher, and a refund.
      [{ totalCents: -500 }, 0],
      [{ totalCents: -500, series: 'R', payment: 'cash' }, -500],
    ];
    for (const [extra, sold] of cases) {
      expect(ticketSalesCents(ticket(1, extra))).toBe(sold);
      expect(salesCents(cashTotals([ticket(1, extra)]))).toBe(sold);
    }
  });

  it('charges a rectification above zero as a sale', () => {
    const totals = cashTotals([rectification(1, 400, { lines: [line(1, 400)], returns: [] })]);
    expect(totals).toMatchObject({ cashCents: 400, rectifications: 1, rectificationsCents: 400 });
  });

  it('names the range of plain tickets only: rectifications are numbered on their own', () => {
    const totals = cashTotals([
      ticket(5),
      ticket(7),
      rectification(1, -100, { payment: 'cash' }),
      rectification(9, -100, { payment: 'cash' }),
    ]);
    expect(totals).toMatchObject({ tickets: 4, firstNumber: 5, lastNumber: 7 });
  });
});

describe('gift vouchers in the till', () => {
  const gift = (amountCents: number) => ({ code: 'VL-AAAAAA', amountCents, expiresAt: null });

  it('charges them with the goods, after the voucher that paid for these', () => {
    const mixed = ticket(1, {
      giftVouchers: [gift(5000), gift(2000)],
      voucherPaid: { code: 'VL-BBBBBB', amountCents: 400, balanceCents: 0 },
      payment: 'cash',
    });
    expect(ticketDueCents(mixed)).toBe(1000 - 400 + 7000);
    expect(ticketCashCents(mixed)).toBe(7600);
  });

  it('counts them as a sale the day they are sold, and not again when they are spent', () => {
    const sold = ticket(1, {
      lines: [],
      totalCents: 0,
      giftVouchers: [gift(5000)],
      payment: 'card',
    });
    const day = cashTotals([sold, ticket(2, { payment: 'cash' })]);
    expect(day).toMatchObject({
      cashCents: 1000,
      cardCents: 5000,
      giftVouchers: 1,
      giftVouchersCents: 5000,
    });
    expect(salesCents(day)).toBe(6000);
    // Their VAT comes with the ticket that spends them.
    expect(day.vat.reduce((sum, row) => sum + row.totalCents, 0)).toBe(1000);

    const spent = cashTotals([
      ticket(3, {
        lines: [],
        totalCents: 6000,
        voucherPaid: { code: 'VL-AAAAAA', amountCents: 5000, balanceCents: 0, gift: true },
        payment: 'cash',
      }),
    ]);
    expect(spent).toMatchObject({ cashCents: 1000, voucherPaidCents: 0, giftPaidCents: 5000 });
    expect(salesCents(spent)).toBe(1000);
  });

  it('does not let a ticket that only sold them be rectified', () => {
    expect(rectifyBlock(ticket(1, { lines: [], giftVouchers: [gift(5000)] }))).toContain('anúlalo');
    expect(rectifyBlock(ticket(1, { giftVouchers: [gift(5000)] }))).toBeNull();
  });
});
