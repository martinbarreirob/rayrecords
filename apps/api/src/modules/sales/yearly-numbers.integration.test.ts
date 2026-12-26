import { documentNumberLabel, type Ticket } from '@rayrecords/shared';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHarness, type Harness } from '../../test/harness';

const h = await createHarness();

afterAll(async () => {
  await h?.close();
});

describe.skipIf(!h)('ticket numbers of each year (integration)', () => {
  const { call, createProduct, sell, currentCash, closeTill } = h ?? ({} as Harness);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const rectify = async (ticket: Ticket) =>
    (
      await call('POST', '/tickets', {
        lines: [],
        rectify: {
          ticketId: ticket.id,
          returns: [{ productId: ticket.lines[0]!.productId, quantity: 1, restock: true }],
        },
        payment: 'cash',
      })
    ).body as Ticket;

  it('starts every series at 1 when the year changes in the shop', async () => {
    // 23:30 of New Year's Eve in Madrid.
    vi.setSystemTime(new Date('2026-12-31T22:30:00Z'));
    const disc = await createProduct('Disco', 100, 1000);
    const old = [await sell(disc.id, 3), await sell(disc.id, 3)];
    const oldR = await rectify(old[0]!);

    // Half past midnight: still 2026 in UTC.
    vi.setSystemTime(new Date('2026-12-31T23:30:00Z'));
    // Several at once: none may repeat a number.
    const fresh = await Promise.all([1, 2, 3].map(() => sell(disc.id, 1)));
    const newR = await rectify(old[1]!);

    expect([...old, oldR].map(documentNumberLabel)).toEqual(['000001', '000002', 'R-000001']);
    expect(fresh.map(documentNumberLabel).sort()).toEqual([
      '2027-000001',
      '2027-000002',
      '2027-000003',
    ]);
    expect(documentNumberLabel(newR)).toBe('R-2027-000001');
    expect(newR.rectifies?.number).toBe(2);

    // A search by number gets the one of each year.
    const named = (await call('GET', '/tickets?number=2027000002,2')).body as Ticket[];
    expect(named.map(documentNumberLabel)).toEqual(['2027-000002', '000002']);
    expect((await call('GET', '/tickets?number=0')).status).toBe(400);
    expect((await call('GET', '/tickets?number=2,x')).status).toBe(400);

    // A till open through the night goes from the first of one year to the last of the other.
    const { totals } = await currentCash();
    expect([totals.firstNumber, totals.lastNumber]).toEqual([1, 2027000003]);
    expect((await closeTill()).status).toBe(201);
  });
});
