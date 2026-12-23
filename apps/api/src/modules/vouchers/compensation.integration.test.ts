import type { CurrentCash, Product, Ticket, Voucher } from '@rayrecords/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../../test/harness';

const h = await createHarness();

describe.skipIf(!h)('compensation vouchers (integration)', () => {
  const { call } = h ?? ({} as Harness);

  afterAll(async () => {
    await h?.close();
  });

  it('issues a voucher with no ticket behind it and nothing in the till', async () => {
    const before = (await call('GET', '/cash/current')).body as CurrentCash;
    const res = await call('POST', '/vouchers', {
      amountCents: 1500,
      reason: 'Retraso del pedido',
    });
    expect(res.status).toBe(201);
    const voucher = res.body as Voucher;
    expect(voucher.code).toMatch(/^VL-[A-HJKMNP-Z2-9]{6}$/);
    expect(voucher).toMatchObject({
      amountCents: 1500,
      balanceCents: 1500,
      issuedBy: null,
      compensation: { reason: 'Retraso del pedido' },
      redemptions: [],
    });
    expect(voucher.expiresAt).toEqual(expect.any(String));

    const found = (await call('GET', `/vouchers/${voucher.code}`)).body as Voucher;
    expect(found.id).toBe(voucher.id);
    const after = (await call('GET', '/cash/current')).body as CurrentCash;
    expect(after.totals).toEqual(before.totals);
  });

  it('refuses an amount of zero, below zero or over the limit', async () => {
    expect((await call('POST', '/vouchers', { amountCents: 0 })).status).toBe(400);
    expect((await call('POST', '/vouchers', { amountCents: -100 })).status).toBe(400);
    expect((await call('POST', '/vouchers', { amountCents: 1_000_01 })).status).toBe(400);
  });

  it('counts what it pays for apart from the sales of the close', async () => {
    const product = (
      await call('POST', '/stock/products', { name: 'Compensado', quantity: 10, priceCents: 2000 })
    ).body as Product;
    const voucher = (await call('POST', '/vouchers', { amountCents: 500 })).body as Voucher;
    const before = (await call('GET', '/cash/current')).body as CurrentCash;

    const ticket = (
      await call('POST', '/tickets', {
        lines: [{ productId: product.id, quantity: 1 }],
        voucher: { code: voucher.code },
        payment: 'card',
      })
    ).body as Ticket;
    expect(ticket.voucherPaid).toMatchObject({ amountCents: 500, compensation: true });

    const after = (await call('GET', '/cash/current')).body as CurrentCash;
    expect(after.totals.compensationCents).toBe((before.totals.compensationCents ?? 0) + 500);
    expect(after.totals.voucherPaidCents).toBe(before.totals.voucherPaidCents);
    expect(after.totals.cardCents).toBe(before.totals.cardCents + 1500);
    expect(after.expectedCents).toBe(before.expectedCents);
  });

  it('is voided with its code typed again, for good, and pays for nothing from then on', async () => {
    const product = (
      await call('POST', '/stock/products', { name: 'Anulado', quantity: 10, priceCents: 1000 })
    ).body as Product;
    const sell = (code: string) =>
      call('POST', '/tickets', {
        lines: [{ productId: product.id, quantity: 1 }],
        voucher: { code, acceptExpired: true },
        payment: 'card',
      });
    const voucher = (await call('POST', '/vouchers', { amountCents: 1500 })).body as Voucher;
    const other = (await call('POST', '/vouchers', { amountCents: 500 })).body as Voucher;
    const paid = (await sell(voucher.code)).body as Ticket;

    const path = `/vouchers/${voucher.id}/void`;
    expect((await call('POST', path, {})).status).toBe(400);
    expect((await call('POST', path, { code: other.code })).status).toBe(400);
    expect((await call('POST', `/vouchers/${'0'.repeat(24)}/void`, { code: 'x' })).status).toBe(
      404,
    );

    const typed = voucher.code.replace('-', '').toLowerCase();
    const res = await call('POST', path, { code: typed });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ balanceCents: 500, voidedAt: expect.any(String) });
    expect((await call('POST', path, { code: voucher.code })).status).toBe(409);
    expect((await call('GET', `/vouchers/${voucher.code}`)).body).toMatchObject({
      voidedAt: expect.any(String),
    });

    // Neither a sale, nor a ticket already charged, nor one reopened can use it.
    expect((await sell(voucher.code)).status).toBe(409);
    const plain = (
      await call('POST', '/tickets', {
        lines: [{ productId: product.id, quantity: 1 }],
        payment: 'card',
      })
    ).body as Ticket;
    expect(
      (await call('PATCH', `/tickets/${plain.id}`, { voucher: { code: voucher.code } })).status,
    ).toBe(409);
    await call('POST', `/tickets/${paid.id}/void`, { number: paid.number, reason: 'test' });
    expect((await call('POST', `/tickets/${paid.id}/reopen`)).status).toBe(409);

    // One already spent has nothing to void.
    expect((await sell(other.code)).status).toBe(201);
    expect((await call('POST', `/vouchers/${other.id}/void`, { code: other.code })).status).toBe(
      409,
    );
  });

  it('lists the vouchers newest first, by kind', async () => {
    const all = (await call('GET', '/vouchers')).body as Voucher[];
    expect(all.length).toBeGreaterThanOrEqual(2);
    const times = all.map((v) => v.createdAt);
    expect([...times].sort().reverse()).toEqual(times);

    const compensation = (await call('GET', '/vouchers?kind=compensation')).body as Voucher[];
    expect(compensation.length).toBe(all.length);
    expect(compensation.every((v) => v.compensation)).toBe(true);
  });
});
