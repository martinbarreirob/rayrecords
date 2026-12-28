import type { ProductSales, Product, Ticket } from '@rayrecords/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../../test/harness';

const h = await createHarness();

describe.skipIf(!h)('exchanges and gift tickets (integration)', () => {
  const { call } = h ?? ({} as Harness);

  afterAll(async () => {
    await h?.close();
  });

  const create = async (name: string, quantity: number, priceCents: number) =>
    (await call('POST', '/stock/products', { name, quantity, priceCents, costCents: 0 }))
      .body as Product;

  const quantityOf = async (id: string) =>
    ((await call('GET', '/stock/products')).body as Product[]).find((p) => p.id === id)?.quantity;

  const sell = async (lines: { productId: string; quantity: number }[]) =>
    (await call('POST', '/tickets', { lines })).body as Ticket;

  it('takes the returned units off the total at the price paid and puts them back', async () => {
    const disc = await create('Cambio disco', 5, 1000);
    const book = await create('Cambio libro', 5, 1500);
    const original = await sell([{ productId: disc.id, quantity: 2 }]);
    // The price rises afterwards: what is given back is still worth what was paid.
    await call('PATCH', `/stock/products/${disc.id}`, { priceCents: 1200 });

    const res = await call('POST', '/tickets', {
      lines: [{ productId: book.id, quantity: 1 }],
      exchange: {
        ticketId: original.id,
        returns: [{ productId: disc.id, quantity: 1, restock: true }],
      },
    });
    expect(res.status).toBe(201);
    const exchange = res.body as Ticket;
    expect(exchange.totalCents).toBe(500);
    expect(exchange.exchangeOf).toEqual({ ticketId: original.id, number: original.number });
    expect(exchange.returns).toMatchObject([
      { productId: disc.id, quantity: 1, unitPriceCents: 1000, restock: true },
    ]);
    expect(await quantityOf(disc.id)).toBe(4);
    expect(await quantityOf(book.id)).toBe(4);

    const [stored] = (await call('GET', `/tickets?number=${original.number}`)).body as Ticket[];
    expect(stored?.lines[0]?.returnedQuantity).toBe(1);
  });

  it('does not put a defective unit back in the stock', async () => {
    const disc = await create('Defectuoso', 5, 1000);
    const book = await create('Sustituto', 5, 1000);
    const original = await sell([{ productId: disc.id, quantity: 1 }]);
    const res = await call('POST', '/tickets', {
      lines: [{ productId: book.id, quantity: 1 }],
      exchange: {
        ticketId: original.id,
        returns: [{ productId: disc.id, quantity: 1, restock: false }],
      },
    });
    expect(res.status).toBe(201);
    expect((res.body as Ticket).totalCents).toBe(0);
    expect(await quantityOf(disc.id)).toBe(4);
  });

  it('refuses to return more than is left, twice, or what is not on the ticket', async () => {
    const disc = await create('Doble', 5, 1000);
    const other = await create('Otro', 9, 1000);
    const original = await sell([{ productId: disc.id, quantity: 2 }]);
    const give = (productId: string, quantity: number) =>
      call('POST', '/tickets', {
        lines: [{ productId: other.id, quantity: 3 }],
        exchange: { ticketId: original.id, returns: [{ productId, quantity, restock: true }] },
      });

    expect((await give(disc.id, 3)).status).toBe(409);
    expect((await give(disc.id, 2)).status).toBe(201);
    // Everything is already given back.
    expect((await give(disc.id, 1)).status).toBe(409);
    expect((await give(other.id, 1)).status).toBe(400);
    // Only the accepted exchange sold anything.
    expect(await quantityOf(other.id)).toBe(6);
  });

  it('lets only one of two exchanges of the same unit through', async () => {
    const disc = await create('Carrera', 5, 1000);
    const other = await create('Carrera 2', 9, 1000);
    const original = await sell([{ productId: disc.id, quantity: 1 }]);
    const give = () =>
      call('POST', '/tickets', {
        lines: [{ productId: other.id, quantity: 1 }],
        exchange: {
          ticketId: original.id,
          returns: [{ productId: disc.id, quantity: 1, restock: true }],
        },
      });
    const statuses = (await Promise.all([give(), give()])).map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);
    expect(await quantityOf(other.id)).toBe(8);
  });

  it('counts the returns against the units sold', async () => {
    const disc = await create('Ranking', 9, 1000);
    const other = await create('Ranking 2', 9, 1000);
    const original = await sell([{ productId: disc.id, quantity: 3 }]);
    await call('POST', '/tickets', {
      lines: [{ productId: other.id, quantity: 1 }],
      exchange: {
        ticketId: original.id,
        returns: [{ productId: disc.id, quantity: 1, restock: true }],
      },
    });
    const ranking = (await call('GET', '/sales/top-products')).body as ProductSales[];
    expect(ranking.find((r) => r.productId === disc.id)?.units).toBe(2);
  });

  it('finds a ticket by its number or by the code of a gift ticket', async () => {
    const product = await create('Busqueda', 9, 100);
    const lines = [{ productId: product.id, quantity: 1 }];
    const gift = (await call('POST', '/tickets', { lines, gift: true })).body as Ticket;
    const byNumber = (await call('GET', `/tickets/lookup?number=${gift.number}`)).body as Ticket[];
    expect(byNumber.map((t) => t.id)).toEqual([gift.id]);
    const byCode = (await call('GET', `/tickets/lookup?giftCode=${gift.giftCode!.toLowerCase()}`))
      .body as Ticket[];
    expect(byCode.map((t) => t.id)).toEqual([gift.id]);
    for (const nothing of ['?giftCode=RG-NOPE00', '?number=999999', '']) {
      expect((await call('GET', `/tickets/lookup${nothing}`)).body).toEqual([]);
    }
    // The list does not look codes up, and says so instead of answering with other tickets.
    expect((await call('GET', `/tickets?giftCode=${gift.giftCode}`)).status).toBe(400);
  });

  it('makes a ticket a gift afterwards, keeping the code it already has', async () => {
    const product = await create('Regalo luego', 9, 100);
    const plain = await sell([{ productId: product.id, quantity: 1 }]);
    const made = await call('PATCH', `/tickets/${plain.id}`, { gift: true });
    expect(made.status).toBe(200);
    const code = (made.body as Ticket).giftCode;
    expect(code).toMatch(/^RG-/);
    const again = await call('PATCH', `/tickets/${plain.id}`, { gift: true });
    expect((again.body as Ticket).giftCode).toBe(code);
    expect((await call('PATCH', `/tickets/${plain.id}`, {})).status).toBe(400);
  });
});
