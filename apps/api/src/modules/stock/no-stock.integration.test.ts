import type { Dashboard, Product, Purchase, Ticket } from '@rayrecords/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../../test/harness';

const h = await createHarness();

describe.skipIf(!h)('products without stock or with an open price (integration)', () => {
  const { call } = h ?? ({} as Harness);

  afterAll(async () => {
    await h?.close();
  });

  const create = async (body: Record<string, unknown>) =>
    (await call('POST', '/stock/products', body)).body as Product;
  const read = async (id: string) =>
    ((await call('GET', '/stock/products')).body as Product[]).find((p) => p.id === id)!;
  const sell = (lines: Record<string, unknown>[]) => call('POST', '/tickets', { lines });

  it('sells without limit and never moves its quantity', async () => {
    const service = await create({ name: 'Envío', quantity: 8, priceCents: 500, noStock: true });
    expect(service).toMatchObject({ quantity: 0, noStock: true });
    const res = await sell([{ productId: service.id, quantity: 40 }]);
    expect(res.status).toBe(201);
    const ticket = res.body as Ticket;
    expect(ticket.totalCents).toBe(20000);
    const body = { number: ticket.number, reason: 'test' };
    expect((await call('POST', `/tickets/${ticket.id}/void`, body)).status).toBe(200);
    expect((await read(service.id)).quantity).toBe(0);
    expect((await call('POST', `/tickets/${ticket.id}/reopen`)).status).toBe(200);
    expect((await read(service.id)).quantity).toBe(0);
  });

  it('puts the units of the others back when one line of the sale falls short', async () => {
    const service = await create({ name: 'Montaje', noStock: true });
    const chair = await create({ name: 'Silla', quantity: 3 });
    const table = await create({ name: 'Mesa', quantity: 1 });
    const res = await sell([
      { productId: service.id, quantity: 1 },
      { productId: chair.id, quantity: 2 },
      { productId: table.id, quantity: 2 },
    ]);
    expect(res.status).toBe(409);
    expect((await read(chair.id)).quantity).toBe(3);
    expect((await read(service.id)).quantity).toBe(0);
  });

  it('drops the units when it stops working with stock, and takes them again after', async () => {
    const product = await create({ name: 'Tarjeta', quantity: 50, minQuantity: 5 });
    const patch = (body: Record<string, unknown>) =>
      call('PATCH', `/stock/products/${product.id}`, body);
    expect((await patch({ noStock: true })).body).toMatchObject({ quantity: 0, minQuantity: 0 });
    // The restock buttons send only a quantity.
    expect((await patch({ quantity: 7 })).body).toMatchObject({ quantity: 0 });
    const back = (await patch({ noStock: false, quantity: 7 })).body as Product;
    expect(back.quantity).toBe(7);
    expect(back.noStock).toBeUndefined();
  });

  it('can be bought and the purchase undone without counting units', async () => {
    const service = await create({ name: 'Bolsa', noStock: true });
    const lines = [{ productId: service.id, quantity: 10, unitCostCents: 20 }];
    const res = await call('POST', '/purchases', {
      manufacturerId: null,
      date: '2026-12-01',
      lines,
    });
    expect(res.status).toBe(201);
    expect(await read(service.id)).toMatchObject({ quantity: 0, costCents: 20 });
    const { id } = res.body as Purchase;
    expect((await call('DELETE', `/purchases/${id}`)).status).toBe(204);
    expect((await read(service.id)).quantity).toBe(0);
  });

  it('is never sold out on the dashboard', async () => {
    const before = ((await call('GET', '/dashboard')).body as Dashboard).management!.stock.out;
    const service = await create({ name: 'Arreglo', noStock: true });
    const { stock, lowStock } = ((await call('GET', '/dashboard')).body as Dashboard).management!;
    expect(stock.out).toBe(before);
    expect(lowStock.map(({ id }) => id)).not.toContain(service.id);
  });

  it('asks for the price of an open one and refuses a price on any other', async () => {
    const open = await create({ name: 'Varios', noStock: true, openPrice: true, priceCents: 100 });
    const fixed = await create({ name: 'Fijo', quantity: 5, priceCents: 100 });
    const missing = await sell([{ productId: open.id, quantity: 1 }]);
    expect(missing.status).toBe(400);
    expect(JSON.stringify(missing.body)).toContain('Falta el precio');
    const typed = await sell([{ productId: open.id, quantity: 2, unitPriceCents: 1234 }]);
    expect((typed.body as Ticket).totalCents).toBe(2468);
    const refused = await sell([{ productId: fixed.id, quantity: 1, unitPriceCents: 1 }]);
    expect(refused.status).toBe(400);
    expect((await read(fixed.id)).quantity).toBe(5);
  });
});
