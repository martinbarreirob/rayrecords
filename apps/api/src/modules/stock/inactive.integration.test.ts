import type { Product, Ticket } from '@rayrecords/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../../test/harness';

const h = await createHarness();

describe.skipIf(!h)('products off sale (integration)', () => {
  const { call, createProduct, quantityOf, sell } = h ?? ({} as Harness);

  afterAll(async () => {
    await h?.close();
  });

  const turn = async (id: string, inactive: boolean) =>
    (await call('PATCH', `/stock/products/${id}`, { inactive })).body as Product;

  it('stays in the stock with its units, and is not sold until it is back', async () => {
    const lamp = await createProduct('Lámpara', 4, 1000);
    expect(lamp.inactive).toBeUndefined();
    expect(await turn(lamp.id, true)).toMatchObject({ inactive: true, quantity: 4 });

    const lines = [{ productId: lamp.id, quantity: 1 }];
    const refused = await call('POST', '/tickets', { lines });
    expect(refused.status).toBe(409);
    expect(JSON.stringify(refused.body)).toContain('«Lámpara» está desactivado');
    expect(await quantityOf(lamp.id)).toBe(4);

    expect((await turn(lamp.id, false)).inactive).toBeUndefined();
    expect((await call('POST', '/tickets', { lines })).status).toBe(201);
    expect(await quantityOf(lamp.id)).toBe(3);
  });

  it('keeps it off sale when something else of it is edited', async () => {
    const vase = await createProduct('Jarrón', 2, 500);
    await turn(vase.id, true);
    const edited = await call('PATCH', `/stock/products/${vase.id}`, { priceCents: 600 });
    expect(edited.body).toMatchObject({ inactive: true, priceCents: 600 });
  });

  it('is not handed over in an exchange, but a ticket that sold it can be rectified', async () => {
    const [mug, plate] = [
      await createProduct('Taza', 5, 800),
      await createProduct('Plato', 5, 800),
    ];
    const ticket: Ticket = await sell(mug.id);
    await turn(plate.id, true);
    const returns = [{ productId: mug.id, quantity: 1, restock: true }];
    const exchange = await call('POST', '/tickets', {
      lines: [{ productId: plate.id, quantity: 1 }],
      exchange: { ticketId: ticket.id, returns },
    });
    expect(exchange.status).toBe(409);

    await turn(mug.id, true);
    const rectified = await call('POST', '/tickets', {
      lines: [{ productId: mug.id, quantity: 1, unitPriceCents: 700 }],
      rectify: { ticketId: ticket.id, returns },
      payment: 'cash',
    });
    expect(rectified.status).toBe(201);
    expect((rectified.body as Ticket).totalCents).toBe(-100);
  });
});
