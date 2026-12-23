import {
  cashTotals,
  type CashClose,
  type CurrentCash,
  type CashCloseRevision,
  type Ticket,
} from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import {
  COINS,
  NOTES,
  balanceChip,
  balanceOf,
  closesSummary,
  correctionLine,
  countRows,
  countStateOf,
  countStatus,
  countBody,
  countedOf,
  drawerCentsFrom,
  followField,
  keepPresets,
  nextDenomination,
  quantityFrom,
  readCountDraft,
  revisionLine,
  withOpening,
  sinceLine,
  ticketPayLabel,
  ticketsRangeLine,
} from './cash-logic';

describe('cash logic', () => {
  it('splits the denominations into notes and coins', () => {
    expect(NOTES).toEqual([50000, 20000, 10000, 5000, 2000, 1000, 500]);
    expect(COINS).toEqual([200, 100, 50, 20, 10, 5, 2, 1]);
  });

  it('reads a typed quantity as a whole number from zero up', () => {
    expect(quantityFrom(3)).toBe(3);
    expect(quantityFrom('4')).toBe(4);
    expect(quantityFrom(2.7)).toBe(2);
    expect(quantityFrom(-1)).toBe(0);
    expect(quantityFrom('')).toBe(0);
    expect(quantityFrom(null)).toBe(0);
    expect(quantityFrom('abc')).toBe(0);
  });

  it('reads a stored count back as the count screens hold it', () => {
    const rows = [
      { valueCents: 5000, quantity: 2 },
      { valueCents: 1, quantity: 3 },
    ];
    expect(countStateOf(rows)).toEqual({ 5000: 2, 1: 3 });
    expect(countRows(countStateOf(rows))).toEqual(rows);
    expect(countStateOf([])).toEqual({});
  });

  it('turns the count into rows, only what there is and largest first', () => {
    expect(countRows({ 1: 3, 5000: 2, 200: 0 })).toEqual([
      { valueCents: 5000, quantity: 2 },
      { valueCents: 1, quantity: 3 },
    ]);
    expect(countRows({})).toEqual([]);
  });

  it('says whether the drawer matches', () => {
    expect(balanceOf(0)).toBe('exact');
    expect(balanceOf(10)).toBe('over');
    expect(balanceOf(-10)).toBe('short');
  });

  it('names the balance with its amount', () => {
    const money = (cents: number) => `${cents / 100} €`;
    expect(balanceChip(0, money)).toBe('Cuadra');
    expect(balanceChip(120, money)).toBe('Sobra 1.2 €');
    expect(balanceChip(-520, money)).toBe('Falta 5.2 €');
  });

  it('moves from a note or coin to the next one, and stops after the last', () => {
    expect(nextDenomination(50000)).toBe(20000);
    expect(nextDenomination(500)).toBe(200);
    expect(nextDenomination(1)).toBeNull();
    expect(nextDenomination(3)).toBeNull();
  });

  it('reads the stored count only for its own period', () => {
    const stored = JSON.stringify({
      period: 4,
      counts: { 5000: 2, 3: 9, 100: -1 },
      saved: true,
      expectedCents: 10000,
    });
    const empty = {
      counts: {},
      saved: false,
      expectedCents: null,
      totalCents: null,
      openingCents: null,
    };
    expect(readCountDraft(stored, 4)).toEqual({
      period: 4,
      counts: { 5000: 2 },
      saved: true,
      expectedCents: 10000,
      totalCents: null,
      openingCents: null,
    });
    expect(readCountDraft(stored, 5)).toEqual({ period: 5, ...empty });
    expect(readCountDraft('not json', 4)).toEqual({ period: 4, ...empty });
    expect(readCountDraft(null, 0)).toEqual({ period: 0, ...empty });
  });

  it('reads a saved count with no expected amount, as before it was kept, as unknown', () => {
    const old = JSON.stringify({ period: 4, counts: { 5000: 2 }, saved: true });
    expect(readCountDraft(old, 4)).toEqual({
      period: 4,
      counts: { 5000: 2 },
      saved: true,
      expectedCents: null,
      totalCents: null,
      openingCents: null,
    });
    const odd = JSON.stringify({ period: 4, counts: {}, saved: true, expectedCents: '10000' });
    expect(readCountDraft(odd, 4).expectedCents).toBeNull();
    const unsaved = JSON.stringify({ period: 4, counts: {}, saved: false, expectedCents: 10000 });
    expect(readCountDraft(unsaved, 4).expectedCents).toBeNull();
  });

  it('reads back the total typed and the float set by hand, when they are amounts', () => {
    const stored = JSON.stringify({ period: 4, counts: {}, totalCents: 8250, openingCents: 15000 });
    expect(readCountDraft(stored, 4)).toMatchObject({ totalCents: 8250, openingCents: 15000 });
    const odd = JSON.stringify({ period: 4, counts: {}, totalCents: -5, openingCents: '150' });
    expect(readCountDraft(odd, 4)).toMatchObject({ totalCents: null, openingCents: null });
  });

  it('counts the notes and coins, or takes the total typed instead', () => {
    expect(countedOf({ 5000: 1, 100: 3 }, null)).toBe(5300);
    expect(countedOf({ 5000: 1 }, 1234)).toBe(1234);
    expect(countBody({ 5000: 1 }, null)).toEqual({ counts: [{ valueCents: 5000, quantity: 1 }] });
    expect(countBody({ 5000: 1 }, 1234)).toEqual({ counts: [], countedCents: 1234 });
  });

  it('reads a typed amount of the drawer, from zero up to the limit', () => {
    expect(drawerCentsFrom('150')).toBe(15000);
    expect(drawerCentsFrom('82,5')).toBe(8250);
    expect(drawerCentsFrom('-1')).toBeNull();
    expect(drawerCentsFrom('.')).toBeNull();
    expect(drawerCentsFrom('99999999')).toBeNull();
  });

  it('keeps what is being typed while it reads as the same amount', () => {
    expect(followField(1500)).toBe('15,00');
    expect(followField(1500, { value: '15,' })).toBe('15,');
    expect(followField(0, { value: '' })).toBe('');
    expect(followField(2000, { value: '15' })).toBe('20,00');
    expect(followField(null, { value: '15' })).toBe('');
  });

  it('works out what the drawer should hold with another float', () => {
    const cash = {
      openingCents: 5000,
      carriedCents: 5000,
      totals: { cashCents: 3000 },
      movements: { count: 1, inCents: 0, outCents: 1000 },
      expectedCents: 7000,
    } as CurrentCash;
    expect(withOpening(cash, null)).toBe(cash);
    expect(withOpening(cash, 5000)).toBe(cash);
    expect(withOpening(cash, 2000)).toMatchObject({ openingCents: 2000, expectedCents: 4000 });
  });

  it('takes a saved count as good only while the drawer should hold the same', () => {
    expect(countStatus(false, null, 8000)).toBe('none');
    expect(countStatus(false, 8000, 8000)).toBe('none');
    expect(countStatus(true, 8000, 8000)).toBe('current');
    expect(countStatus(true, 8000, 6500)).toBe('stale');
    expect(countStatus(true, null, 8000)).toBe('stale');
  });

  it('sums up the closes with what they sold and what went to the bank', () => {
    const money = (cents: number) => `${cents / 100} €`;
    const totals = { cashCents: 1000, cardCents: 2000, voucherPaidCents: 500, totalCents: 9999 };
    const closes = [
      { totals, withdrawnCents: 700 },
      { totals, withdrawnCents: 300 },
    ] as unknown as CashClose[];
    expect(closesSummary(closes, money)).toBe('2 cierres · 70 € vendidos · 10 € al banco');
    expect(closesSummary([], money)).toBe('');
  });

  it('offers the same float, 200 € or nothing to stay in the drawer', () => {
    expect(keepPresets(15000).map((preset) => preset.cents)).toEqual([15000, 20000, 0]);
  });

  it('says where a period starts', () => {
    expect(sinceLine(null)).toBe('Desde el primer ticket');
    expect(sinceLine({ number: 4, createdAt: '2026-11-20T19:47:00.000Z' })).toMatch(
      /^Desde el cierre n\.º 4 · /,
    );
  });

  it('says when a close was redone, at the head of its detail', () => {
    expect(correctionLine({})).toBe('');
    expect(correctionLine({ revision: 2, correctedAt: '2026-12-08T09:10:00.000Z' })).toBe(
      'Rev. 2 · corregido el 8 dic',
    );
  });

  it('describes each earlier version and how it ended', () => {
    const money = (cents: number) => `${cents / 100} €`;
    const old: CashCloseRevision = {
      revision: 1,
      totals: {
        tickets: 2,
        firstNumber: 1,
        lastNumber: 2,
        firstAt: null,
        lastAt: null,
        totalCents: 2000,
        cashCents: 1000,
        cardCents: 1000,
        voucherPaidCents: 0,
        exchanges: 0,
        returnedCents: 0,
        vouchersIssued: 0,
        vouchersIssuedCents: 0,
        vat: [],
      },
      openingCents: 0,
      movements: { count: 0, inCents: 0, outCents: 0 },
      expectedCents: 1000,
      countedCents: 900,
      differenceCents: -100,
      keptCents: 500,
      withdrawnCents: 400,
      note: '',
      createdAt: '2026-12-07T12:31:00.000Z',
      recountedAt: '2026-12-08T09:10:00.000Z',
      recountReason: 'Se contó mal',
    };
    const recounted = revisionLine(old, money);
    expect(recounted).toMatch(/^Rev\. 1, del 7 dic 2026, \d\d:31: 2 tickets, 20 €, al banco 4 €\./);
    expect(recounted).toMatch(/Arqueo corregido el 8 dic 2026, \d\d:10 \(«Se contó mal»\)$/);

    const { recountedAt: _at, recountReason: _reason, ...figures } = old;
    const reopened = revisionLine(
      {
        ...figures,
        revision: 2,
        correctedAt: '2026-12-08T09:10:00.000Z',
        reopenedAt: '2026-12-09T10:00:00.000Z',
        reopenReason: '',
      },
      money,
    );
    // A version made by a correction is dated by it.
    expect(reopened).toMatch(/^Rev\. 2, del 8 dic 2026/);
    expect(reopened).toMatch(/Reabierto el 9 dic 2026, \d\d:00$/);
  });
});

describe('rectifying invoices in the till', () => {
  const sale = (number: number, extra: Partial<Ticket> = {}): Ticket => ({
    id: String(number).padStart(24, '0'),
    number,
    lines: [{ productId: 'p', name: 'Disco', quantity: 1, unitPriceCents: 1000 }],
    totalCents: 1000,
    payment: 'cash',
    createdAt: '2026-12-06T10:00:00.000Z',
    ...extra,
  });
  const refund = sale(1, { series: 'R', lines: [], totalCents: -1000, payment: 'card' });

  it('says a refund went back, and that a rectification with nothing to settle took nothing', () => {
    expect(ticketPayLabel(refund)).toBe('Tarjeta · devuelto');
    expect(ticketPayLabel(sale(2, { series: 'R', totalCents: 0, payment: undefined }))).toBe(
      'Sin cobro',
    );
    expect(ticketPayLabel(sale(5))).toBe('Efectivo');
  });

  it('counts the rectifying invoices apart from the range of tickets', () => {
    expect(ticketsRangeLine(cashTotals([sale(7), sale(8), refund]))).toBe(
      '2 tickets, del n.º 000007 al n.º 000008 · 1 rectificativa',
    );
    expect(ticketsRangeLine(cashTotals([refund, { ...refund, number: 2 }]))).toBe(
      '2 rectificativas',
    );
  });
});
