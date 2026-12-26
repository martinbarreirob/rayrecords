import { ticketNumbersNamed } from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import {
  exchangeBalance,
  isPastPeriod,
  parseRedeemCode,
  returnPicks,
  returnedCents,
  ticketAgeDays,
  type ReturnPick,
} from './exchange-logic';

describe('parseRedeemCode', () => {
  it('reads a ticket number, with or without the hash', () => {
    expect(parseRedeemCode('12')).toEqual({ kind: 'ticket', numbers: ticketNumbersNamed('12') });
    expect(parseRedeemCode(' #12 ')).toEqual({ kind: 'ticket', numbers: ticketNumbersNamed('12') });
    expect(parseRedeemCode('2027-12')).toEqual({ kind: 'ticket', numbers: [2027000012] });
  });

  it('reads whole gift and voucher codes however they were typed', () => {
    for (const text of ['RG-7K3Q9X', 'rg7k3q9x', ' rg-7k3q9x '])
      expect(parseRedeemCode(text)).toEqual({ kind: 'gift', giftCode: 'RG-7K3Q9X' });
    expect(parseRedeemCode('vl-2m4p6q')).toEqual({ kind: 'voucher', code: 'VL-2M4P6Q' });
  });

  it('wants the whole code, with its prefix', () => {
    for (const text of ['', '0', '#', '7K3Q9X', 'RG-7K3', 'VL-7K3Q9XX', 'XX-7K3Q9X'])
      expect(parseRedeemCode(text)).toBeNull();
  });
});

describe('returnPicks', () => {
  const ticket = {
    lines: [
      { productId: 'a', name: 'Disco', quantity: 2, unitPriceCents: 1000 },
      { productId: 'b', name: 'Libro', quantity: 1, unitPriceCents: 1500 },
    ],
  };

  it('keeps only the ticked lines, at the price they were sold', () => {
    expect(returnPicks(ticket, { b: { quantity: 1, restock: false } })).toEqual([
      { productId: 'b', name: 'Libro', quantity: 1, unitPriceCents: 1500, restock: false },
    ]);
    expect(returnPicks(ticket, {})).toEqual([]);
  });
});

describe('the exchange period', () => {
  const now = Date.parse('2026-12-02T12:00:00.000Z');
  const sold = (iso: string) => ({ createdAt: iso });

  it('counts whole days', () => {
    expect(ticketAgeDays(sold('2026-12-02T08:00:00.000Z'), now)).toBe(0);
    expect(ticketAgeDays(sold('2026-11-17T12:00:00.000Z'), now)).toBe(15);
    expect(ticketAgeDays(sold('2027-01-01T00:00:00.000Z'), now)).toBe(0);
  });

  it('is past the period only after the last day, and never with 0 days', () => {
    expect(isPastPeriod(sold('2026-11-17T12:00:00.000Z'), 15, now)).toBe(false);
    expect(isPastPeriod(sold('2026-11-16T12:00:00.000Z'), 15, now)).toBe(true);
    expect(isPastPeriod(sold('2020-01-01T00:00:00.000Z'), 0, now)).toBe(false);
  });

  it('ends on the day the gift receipt prints, whatever the hour', () => {
    // Sold on 17 Nov at 13:00 (Madrid): the receipt says "Cambios hasta el 2 dic".
    const sale = sold('2026-11-17T12:00:00.000Z');
    expect(isPastPeriod(sale, 15, Date.parse('2026-12-02T22:00:00.000Z'))).toBe(false);
    expect(isPastPeriod(sale, 15, Date.parse('2026-12-03T10:00:00.000Z'))).toBe(true);
  });
});

describe('what is given back', () => {
  const picks: ReturnPick[] = [
    { productId: 'a', name: 'Disco', quantity: 2, unitPriceCents: 1000, restock: true },
    { productId: 'b', name: 'Libro', quantity: 1, unitPriceCents: 1500, restock: false },
  ];

  it('adds up the value', () => {
    expect(returnedCents(picks)).toBe(3500);
    expect(returnedCents([])).toBe(0);
  });

  it('leaves the customer to pay the difference or owed what is over', () => {
    expect(exchangeBalance(5000, 3500)).toEqual({ payCents: 1500, owedCents: 0 });
    expect(exchangeBalance(3500, 3500)).toEqual({ payCents: 0, owedCents: 0 });
    expect(exchangeBalance(1000, 3500)).toEqual({ payCents: 0, owedCents: 2500 });
  });
});
