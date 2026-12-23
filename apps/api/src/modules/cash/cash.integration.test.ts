import {
  type CashClose,
  type CashMovement,
  type CurrentCash,
  type Product,
  type Ticket,
} from '@rayrecords/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../../test/harness';

const h = await createHarness();

describe.skipIf(!h)('payments and cash closes (integration)', () => {
  const { call } = h ?? ({} as Harness);

  afterAll(async () => {
    await h?.close();
  });

  let product: Product;
  const sell = async (body: Record<string, unknown> = {}, quantity = 1) =>
    call('POST', '/tickets', { lines: [{ productId: product.id, quantity }], ...body });

  it('records how a ticket was paid, cash by default, and what was handed over', async () => {
    product = (
      await call('POST', '/stock/products', { name: 'Gorro', quantity: 100, priceCents: 1290 })
    ).body as Product;

    const plain = (await sell()).body as Ticket;
    expect(plain.payment).toBe('cash');
    expect(plain.cashGivenCents).toBeUndefined();

    const card = (await sell({ payment: 'card' })).body as Ticket;
    expect(card.payment).toBe('card');

    const change = (await sell({ payment: 'cash', cashGivenCents: 2000 })).body as Ticket;
    expect(change.cashGivenCents).toBe(2000);
  });

  it('refuses a handed-over amount below what is due, or with a card', async () => {
    const short = await sell({ payment: 'cash', cashGivenCents: 1000 });
    expect(short.status).toBe(400);
    const card = await sell({ payment: 'card', cashGivenCents: 2000 });
    expect(card.status).toBe(400);
  });

  it('adds up the open tickets and starts from no float before the first close', async () => {
    const current = (await call('GET', '/cash/current')).body as CurrentCash;
    expect(current.openingCents).toBe(0);
    expect(current.lastClose).toBeNull();
    expect(current.totals).toMatchObject({
      tickets: 3,
      cashCents: 2 * 1290,
      cardCents: 1290,
      totalCents: 3 * 1290,
    });
    expect(current.totals.vat).toEqual([
      { rate: 21, baseCents: 3 * 1066, vatCents: 3 * 224, totalCents: 3 * 1290 },
    ]);
  });

  it('corrects the payment of an open ticket, forgetting what was handed over', async () => {
    const tickets = (await call('GET', '/tickets')).body as Ticket[];
    const withChange = tickets.find((ticket) => ticket.cashGivenCents)!;
    const fixed = await call('PATCH', `/tickets/${withChange.id}`, { payment: 'card' });
    expect(fixed.status).toBe(200);
    expect(fixed.body.payment).toBe('card');
    expect(fixed.body.cashGivenCents).toBeUndefined();
    // Back to cash, so the close below has two of each.
    await call('PATCH', `/tickets/${withChange.id}`, { payment: 'cash' });
  });

  it('refuses to keep more than was counted', async () => {
    const res = await call('POST', '/cash-closes', {
      counts: [{ valueCents: 1000, quantity: 1 }],
      keptCents: 2000,
    });
    expect(res.status).toBe(400);
  });

  it('refuses a note or coin that does not exist, or one counted twice', async () => {
    const fake = await call('POST', '/cash-closes', {
      counts: [{ valueCents: 300, quantity: 1 }],
      keptCents: 0,
    });
    expect(fake.status).toBe(400);
    const twice = await call('POST', '/cash-closes', {
      counts: [
        { valueCents: 500, quantity: 1 },
        { valueCents: 500, quantity: 2 },
      ],
      keptCents: 0,
    });
    expect(twice.status).toBe(400);
  });

  let first: CashClose;

  it('closes the till: expected against counted, and what stays for tomorrow', async () => {
    const res = await call('POST', '/cash-closes', {
      counts: [
        { valueCents: 5000, quantity: 1 },
        { valueCents: 2000, quantity: 1 },
        { valueCents: 500, quantity: 1 },
        { valueCents: 50, quantity: 1 },
        { valueCents: 1, quantity: 0 },
      ],
      keptCents: 5000,
      note: 'Sin incidencias',
    });
    expect(res.status).toBe(201);
    first = res.body as CashClose;
    expect(first).toMatchObject({
      number: 1,
      since: null,
      // The first close starts from an empty drawer.
      openingCents: 0,
      expectedCents: 2 * 1290,
      countedCents: 7550,
      differenceCents: 7550 - 2 * 1290,
      keptCents: 5000,
      withdrawnCents: 2550,
      note: 'Sin incidencias',
    });
    // Only the notes and coins there were, largest first.
    expect(first.counts.map((row) => row.valueCents)).toEqual([5000, 2000, 500, 50]);
    expect(first.totals.tickets).toBe(3);
  });

  it('takes the tickets in: the till starts again from the float left', async () => {
    const current = (await call('GET', '/cash/current')).body as CurrentCash;
    expect(current.totals.tickets).toBe(0);
    expect(current.openingCents).toBe(5000);
    expect(current.lastClose?.number).toBe(1);

    const tickets = (await call('GET', '/tickets')).body as Ticket[];
    expect(tickets.every((ticket) => ticket.cashClose === 1)).toBe(true);
  });

  it('no longer lets a closed ticket change how it was paid', async () => {
    const [closed] = (await call('GET', '/tickets')).body as Ticket[];
    const res = await call('PATCH', `/tickets/${closed!.id}`, {
      payment: closed!.payment === 'card' ? 'cash' : 'card',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain('cierre de caja n.º 1');
    // The rest of the ticket still changes: the invoice is not money.
    const gift = await call('PATCH', `/tickets/${closed!.id}`, { gift: true });
    expect(gift.status).toBe(200);
  });

  it('records cash in and out of the drawer, and lets an open one be removed', async () => {
    const out = await call('POST', '/cash-movements', {
      type: 'out',
      reason: 'courier',
      amountCents: 450,
    });
    expect(out.status).toBe(201);
    expect(out.body).toMatchObject({ type: 'out', reason: 'courier', amountCents: 450, note: '' });
    const inn = (
      await call('POST', '/cash-movements', {
        type: 'in',
        reason: 'bank_change',
        amountCents: 2000,
        note: 'Monedas',
      })
    ).body as CashMovement;
    const wrong = (
      await call('POST', '/cash-movements', { type: 'out', reason: 'other', amountCents: 999 })
    ).body as CashMovement;
    expect((await call('DELETE', `/cash-movements/${wrong.id}`)).status).toBe(204);
    expect((await call('DELETE', `/cash-movements/${wrong.id}`)).status).toBe(404);

    const bad = await call('POST', '/cash-movements', { type: 'out', reason: 'x', amountCents: 1 });
    expect(bad.status).toBe(400);
    const zero = await call('POST', '/cash-movements', {
      type: 'in',
      reason: 'other',
      amountCents: 0,
    });
    expect(zero.status).toBe(400);

    const open = (await call('GET', '/cash-movements')).body as CashMovement[];
    expect(open.map((m) => m.id)).toEqual([out.body.id, inn.id]);
  });

  it('counts the movements in what the drawer should hold', async () => {
    await sell({ payment: 'cash' });
    const current = (await call('GET', '/cash/current')).body as CurrentCash;
    expect(current.movements).toEqual({ count: 2, inCents: 2000, outCents: 450 });
    expect(current.expectedCents).toBe(5000 + 1290 + 2000 - 450);
  });

  it('asks why when the count is off by more than 2 euros', async () => {
    const res = await call('POST', '/cash-closes', {
      counts: [{ valueCents: 5000, quantity: 1 }],
      keptCents: 0,
    });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('motivo del descuadre');

    // Expected 7840: 50 + 20 + 5 + 2 + 1 euros is 40 cents short, so no reason is needed.
    const ok = [
      { valueCents: 5000, quantity: 1 },
      { valueCents: 2000, quantity: 1 },
      { valueCents: 500, quantity: 1 },
      { valueCents: 200, quantity: 1 },
      { valueCents: 100, quantity: 1 },
    ];
    const second = (await call('POST', '/cash-closes', { counts: ok, keptCents: 5000 }))
      .body as CashClose;
    expect(second).toMatchObject({
      number: 2,
      since: first.createdAt,
      openingCents: 5000,
      movements: { count: 2, inCents: 2000, outCents: 450 },
      expectedCents: 7840,
      countedCents: 7800,
      differenceCents: -40,
      keptCents: 5000,
      withdrawnCents: 2800,
    });
    expect(second.totals).toMatchObject({ tickets: 1, cashCents: 1290 });
  });

  it('takes the movements in: they leave the open list and can no longer be removed', async () => {
    expect((await call('GET', '/cash-movements')).body).toEqual([]);
    const taken = (await call('GET', '/cash-movements?close=2')).body as CashMovement[];
    expect(taken.map((m) => m.cashClose)).toEqual([2, 2]);
    const res = await call('DELETE', `/cash-movements/${taken[0]!.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain('cierre de caja n.º 2');
    const current = (await call('GET', '/cash/current')).body as CurrentCash;
    expect(current.movements.count).toBe(0);
    expect(current.expectedCents).toBe(5000);
  });

  it('closes with a big difference once the reason is given', async () => {
    await sell({ payment: 'card' });
    const res = await call('POST', '/cash-closes', {
      counts: [],
      keptCents: 0,
      note: 'Se llevó el fondo el encargado',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      number: 3,
      differenceCents: -5000,
      note: 'Se llevó el fondo el encargado',
    });
  });

  it('lists the closes newest first, a page at a time and by days', async () => {
    const list = (await call('GET', '/cash-closes')).body as CashClose[];
    expect(list.map((close) => close.number)).toEqual([3, 2, 1]);
    const page = (await call('GET', '/cash-closes?limit=2')).body as CashClose[];
    expect(page.map((close) => close.number)).toEqual([3, 2]);
    const next = (await call('GET', '/cash-closes?limit=2&before=2')).body as CashClose[];
    expect(next.map((close) => close.number)).toEqual([1]);
    const none = (await call('GET', '/cash-closes?from=2000-01-01&to=2000-01-31'))
      .body as CashClose[];
    expect(none).toEqual([]);
    const one = await call('GET', `/cash-closes/${first.id}`);
    expect(one.body.number).toBe(1);
  });

  it('never counts a ticket in two closes made at the same time', async () => {
    await sell({ payment: 'cash' });
    await sell({ payment: 'card' });
    const body = { counts: [], keptCents: 0, note: 'Dos cierres a la vez' };
    const results = await Promise.all([
      call('POST', '/cash-closes', body),
      call('POST', '/cash-closes', body),
      call('POST', '/cash-closes', body),
    ]);
    const statuses = results.map((res) => res.status);
    expect(statuses).toContain(201);
    expect(statuses.every((status) => status === 201 || status === 409)).toBe(true);
    for (const res of results.filter((r) => r.status === 409)) {
      expect(res.body.error.message).toContain('acaba de cerrar la caja');
    }
    const made = results.filter((r) => r.status === 201).map((r) => r.body as CashClose);
    expect(made.reduce((sum, close) => sum + close.totals.tickets, 0)).toBe(2);
    expect(made.reduce((sum, close) => sum + close.totals.cashCents, 0)).toBe(1290);
    // What each close stored is what it returned, and its tickets carry its number.
    for (const close of made) {
      const stored = (await call('GET', `/cash-closes/${close.id}`)).body as CashClose;
      expect(stored.totals).toEqual(close.totals);
    }
    const tickets = (await call('GET', '/tickets')).body as Ticket[];
    const numbers = new Set(made.map((close) => close.number));
    const latest = tickets.filter(
      (ticket) => ticket.cashClose !== undefined && numbers.has(ticket.cashClose),
    );
    expect(latest).toHaveLength(2);
    expect((await call('GET', '/cash/current')).body.totals.tickets).toBe(0);
  });
});
