import { cashTotals, salesCents, ticketDueCents } from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import { toTicket } from '../modules/sales/routes';
import { OPEN_TICKETS, buildCash } from './cash';
import { buildRectifications } from './rectifications';
import { createRng } from './rng';
import { buildStock } from './stock';
import { buildVouchers } from './vouchers';

const build = (now: Date) => {
  const stock = buildStock(now, createRng(2026));
  const before = new Map(stock.products.map((product) => [product.sku, product.quantity]));
  const vouchers = buildVouchers(stock, now);
  const cash = buildCash(stock.tickets, now);
  const rectifications = buildRectifications(stock.tickets, stock.products, cash.closes, now);
  return { ...stock, ...cash, before, vouchers, rectifications };
};
const NOW = new Date(2026, 10, 19, 12, 0, 0);

describe('buildVouchers', () => {
  it('sells gift vouchers and spends one in part, each euro counted once', () => {
    const { tickets, vouchers } = build(NOW);
    const gifts = vouchers.filter((voucher) => voucher.gift);
    expect(gifts.map((v) => v.amountCents).sort()).toEqual([3000, 5000]);
    const spent = gifts.find((voucher) => voucher.redemptions.length)!;
    const paid = tickets.find((ticket) => ticket.voucherPaid)!;
    expect(spent.redemptions[0]!.ticketId).toEqual(paid._id);
    expect(spent.balanceCents).toBe(3000 - paid.totalCents);
    expect(spent.balanceCents).toBeGreaterThan(0);
    expect(ticketDueCents(toTicket(paid))).toBe(0);
    expect(salesCents(cashTotals([toTicket(paid)]))).toBe(0);
    // The one spent was sold in a till already closed.
    const sold = tickets.find((ticket) => ticket._id.equals(spent.issuedBy!.ticketId))!;
    expect(sold.cashClose).toBeDefined();
  });

  it('leaves the difference of an exchange in a voucher, and gives a compensation', () => {
    const { tickets, vouchers } = build(NOW);
    const exchange = tickets.find((ticket) => ticket.exchangeOf)!;
    const issued = vouchers.find((voucher) => voucher.code === exchange.voucherIssued!.code)!;
    expect(issued.balanceCents).toBe(-exchange.totalCents);
    expect(issued.gift).toBeUndefined();
    const original = tickets.find((ticket) => ticket._id.equals(exchange.exchangeOf!.ticketId))!;
    expect(original.lines.some((line) => line.returnedQuantity === 1)).toBe(true);
    expect(vouchers.filter((voucher) => voucher.compensation)).toHaveLength(1);
    expect(new Set(vouchers.map((voucher) => voucher.code)).size).toBe(vouchers.length);
  });

  it('has services with no stock, open prices, gift tickets and a voided one', () => {
    const { tickets, products } = build(NOW);
    const services = products.filter((product) => product.noStock);
    expect(services.length).toBeGreaterThanOrEqual(2);
    expect(services.every((product) => product.quantity === 0)).toBe(true);
    const open = services.find((product) => product.openPrice && product.priceCents === 0)!;
    const line = tickets.flatMap((t) => t.lines).find((l) => l.productId.equals(open._id))!;
    expect(line.unitPriceCents).toBeGreaterThan(0);
    expect(tickets.filter((ticket) => ticket.giftCode).length).toBeGreaterThan(5);
    expect(tickets.filter((ticket) => ticket.voidedAt)).toHaveLength(1);
  });

  it('keeps every number in order, the till open and no product below zero, any day of the year', () => {
    for (const now of [
      NOW,
      new Date(2026, 11, 26, 19, 40),
      new Date(2027, 0, 1, 0, 5),
      new Date(2027, 0, 12, 9),
      new Date(2027, 5, 1, 10),
    ]) {
      const { tickets, products, rectifications } = build(now);
      const numbers = tickets.map((ticket) => ticket.number);
      expect(new Set(numbers).size).toBe(numbers.length);
      expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
      const times = tickets.map((ticket) => ticket.createdAt.getTime());
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(times.at(-1)!).toBeLessThanOrEqual(now.getTime());
      expect(tickets.filter((ticket) => !ticket.cashClose)).toHaveLength(OPEN_TICKETS);
      expect(products.every((product) => product.quantity >= 0)).toBe(true);
      expect(rectifications).toHaveLength(3);
    }
  });
});
