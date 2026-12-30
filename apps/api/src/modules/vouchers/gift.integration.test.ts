import {
  salesCents,
  type CurrentCash,
  type Dashboard,
  type Product,
  type Ticket,
  type Voucher,
} from '@rayrecords/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../../test/harness';

const h = await createHarness();

describe.skipIf(!h)('gift vouchers (integration)', () => {
  const { call } = h ?? ({} as Harness);

  afterAll(async () => {
    await h?.close();
  });

  const create = async (body: Record<string, unknown>) =>
    (await call('POST', '/stock/products', body)).body as Product;
  const sell = async (body: Record<string, unknown>) => {
    const res = await call('POST', '/tickets', { lines: [], ...body });
    expect(res.status).toBe(201);
    return res.body as Ticket;
  };
  const voucherOf = async (code: string) =>
    (await call('GET', `/vouchers/${code}`)).body as Voucher;
  const voidTicket = (ticket: Ticket) =>
    call('POST', `/tickets/${ticket.id}/void`, { number: ticket.number, reason: 'test' });
  const expectedCash = async () =>
    ((await call('GET', '/cash/current')).body as CurrentCash).totals;

  it('sells several on their own, each with its code, paid in the till', async () => {
    const before = await expectedCash();
    const ticket = await sell({
      giftVouchers: [{ amountCents: 5000 }, { amountCents: 2000 }],
      cashGivenCents: 10000,
    });
    expect(ticket).toMatchObject({ lines: [], totalCents: 0, payment: 'cash' });
    const codes = ticket.giftVouchers!.map(({ code }) => code);
    expect(new Set(codes).size).toBe(2);
    expect(await voucherOf(codes[0]!)).toMatchObject({
      amountCents: 5000,
      balanceCents: 5000,
      gift: true,
      issuedBy: { ticketId: ticket.id, number: ticket.number },
    });
    expect((await voucherOf(codes[0]!)).expiresAt).not.toBeNull();

    const after = await expectedCash();
    expect(after.cashCents - before.cashCents).toBe(7000);
    expect(after.giftVouchersCents! - (before.giftVouchersCents ?? 0)).toBe(7000);

    const listed = (await call('GET', '/vouchers?kind=listed')).body as Voucher[];
    expect(listed.map(({ code }) => code)).toEqual(expect.arrayContaining(codes));
    const compensations = (await call('GET', '/vouchers?kind=compensation')).body as Voucher[];
    expect(compensations.map(({ code }) => code)).not.toContain(codes[0]);

    const dashboard = (await call('GET', '/dashboard')).body as Dashboard;
    expect(dashboard.management!.today).toMatchObject({
      totalCents: 7000,
      vatCents: 0,
      tickets: 1,
    });
  });

  it('is spent in parts, with its VAT, and is not a sale again', async () => {
    const disc = await create({ name: 'Disco', quantity: 9, priceCents: 1210 });
    const sold = await sell({ giftVouchers: [{ amountCents: 2000 }] });
    const { code } = sold.giftVouchers![0]!;
    const before = await expectedCash();
    const today = async () =>
      ((await call('GET', '/dashboard')).body as Dashboard).management!.today;
    const { totalCents, vatCents } = await today();
    const spent = await sell({ lines: [{ productId: disc.id, quantity: 1 }], voucher: { code } });
    expect(spent.voucherPaid).toEqual({ code, amountCents: 1210, balanceCents: 790, gift: true });
    const after = await expectedCash();
    expect(after.giftPaidCents! - before.giftPaidCents!).toBe(1210);
    expect(salesCents(after)).toBe(salesCents(before));
    expect(await today()).toMatchObject({ totalCents, vatCents: vatCents + 210 });
    expect(spent.payment).toBeUndefined();
    expect(await voucherOf(code)).toMatchObject({ balanceCents: 790 });
  });

  it('is never paid with a voucher, at the till or afterwards', async () => {
    const pin = await create({ name: 'Chapa', quantity: 9, priceCents: 300 });
    const { code } = (await sell({ giftVouchers: [{ amountCents: 9000 }] })).giftVouchers![0]!;
    expect(
      (
        await call('POST', '/tickets', {
          lines: [],
          giftVouchers: [{ amountCents: 1000 }],
          voucher: { code },
        })
      ).status,
    ).toBe(400);
    // With goods too, it pays for the goods and the rest is charged.
    const mixed = await sell({
      lines: [{ productId: pin.id, quantity: 1 }],
      giftVouchers: [{ amountCents: 1000 }],
      voucher: { code },
      payment: 'card',
    });
    expect(mixed).toMatchObject({ voucherPaid: { amountCents: 300 }, payment: 'card' });

    const late = await sell({
      lines: [{ productId: pin.id, quantity: 1 }],
      giftVouchers: [{ amountCents: 1000 }],
    });
    const applied = await call('PATCH', `/tickets/${late.id}`, { voucher: { code } });
    expect(applied.body).toMatchObject({ voucherPaid: { amountCents: 300 }, payment: 'cash' });
    const only = await sell({ giftVouchers: [{ amountCents: 1000 }] });
    expect((await call('PATCH', `/tickets/${only.id}`, { voucher: { code } })).status).toBe(400);
  });

  it('voids them with their ticket and brings them back with it', async () => {
    const ticket = await sell({ giftVouchers: [{ amountCents: 1500 }, { amountCents: 2500 }] });
    const [one, two] = ticket.giftVouchers!.map(({ code }) => code) as [string, string];
    // One voided on its own stays voided when the ticket is reopened.
    const { id } = await voucherOf(one);
    expect((await call('POST', `/vouchers/${id}/void`, { code: one })).status).toBe(200);
    expect((await voidTicket(ticket)).status).toBe(200);
    expect((await voucherOf(two)).voidedAt).toBeDefined();
    expect((await call('POST', `/tickets/${ticket.id}/reopen`)).status).toBe(200);
    expect((await voucherOf(two)).voidedAt).toBeUndefined();
    expect((await voucherOf(one)).voidedAt).toBeDefined();
  });

  it('refuses to void a ticket once one of them was spent, and leaves the others as they were', async () => {
    const pin = await create({ name: 'Imán', quantity: 9, priceCents: 300 });
    const ticket = await sell({ giftVouchers: [{ amountCents: 1500 }, { amountCents: 2500 }] });
    const [one, two] = ticket.giftVouchers!.map(({ code }) => code) as [string, string];
    await sell({ lines: [{ productId: pin.id, quantity: 1 }], voucher: { code: two } });
    const refused = await voidTicket(ticket);
    expect(refused.status).toBe(409);
    expect(JSON.stringify(refused.body)).toContain(two);
    expect((await voucherOf(one)).voidedAt).toBeUndefined();
  });

  it('goes in a ticket of its own, apart from an exchange, and within its limits', async () => {
    const pin = await create({ name: 'Taza', quantity: 9, priceCents: 300 });
    const sold = await sell({ lines: [{ productId: pin.id, quantity: 1 }] });
    const post = (body: Record<string, unknown>) =>
      call('POST', '/tickets', { lines: [], giftVouchers: [{ amountCents: 1000 }], ...body });
    const returns = [{ productId: pin.id, quantity: 1, restock: true }];
    expect((await post({ exchange: { ticketId: sold.id, returns } })).status).toBe(400);
    expect((await post({ rectify: { ticketId: sold.id, returns } })).status).toBe(400);
    expect((await post({ giftVouchers: [{ amountCents: 0 }] })).status).toBe(400);
    expect((await post({ giftVouchers: [{ amountCents: 100_001 }] })).status).toBe(400);
    expect((await post({ giftVouchers: [] })).status).toBe(400);
  });
});
