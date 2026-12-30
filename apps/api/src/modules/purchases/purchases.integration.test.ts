import type { Dashboard, Manufacturer, Product, Purchase, Ticket } from '@rayrecords/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../../test/harness';

const h = await createHarness();

describe.skipIf(!h)('manufacturers and purchases (integration)', () => {
  const { call } = h ?? ({} as Harness);

  afterAll(async () => {
    await h?.close();
  });

  const product = async (name: string, extra: Record<string, unknown> = {}) =>
    (await call('POST', '/stock/products', { name, ...extra })).body as Product;
  const productNow = async (id: string) =>
    ((await call('GET', '/stock/products')).body as Product[]).find((p) => p.id === id)!;
  const manufacturer = async (name: string) =>
    (await call('POST', '/manufacturers', { name })).body as Manufacturer;

  it('creates, lists, edits and refuses a manufacturer with a name already taken', async () => {
    const created = await call('POST', '/manufacturers', {
      name: 'Textil Norte',
      contact: 'Ana',
      phone: '600 000 000',
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: 'Textil Norte', contact: 'Ana' });

    expect((await call('POST', '/manufacturers', { name: 'textil nórte' })).status).toBe(409);

    const patched = await call('PATCH', `/manufacturers/${created.body.id}`, {
      name: 'Textil del Norte',
      contact: null,
      email: 'pedidos@example.com',
    });
    expect(patched.body.name).toBe('Textil del Norte');
    expect(patched.body.contact).toBeUndefined();
    expect(patched.body.email).toBe('pedidos@example.com');

    const names = ((await call('GET', '/manufacturers')).body as Manufacturer[]).map((m) => m.name);
    expect(names).toContain('Textil del Norte');
  });

  it('gives a product a manufacturer and a VAT rate, and refuses unknown ones', async () => {
    const maker = await manufacturer('Joyas Sur');
    const ring = await product('Anillo', { manufacturerId: maker.id, vatRate: 10 });
    expect(ring.manufacturerId).toBe(maker.id);
    expect(ring.vatRate).toBe(10);
    expect((await product('Pulsera')).vatRate).toBe(21);

    const unknown = await call('POST', '/stock/products', {
      name: 'Collar',
      manufacturerId: 'f'.repeat(24),
    });
    expect(unknown.status).toBe(400);
    expect((await call('POST', '/stock/products', { name: 'Reloj', vatRate: 101 })).status).toBe(
      400,
    );
    expect((await call('POST', '/stock/products', { name: 'Reloj', vatRate: 7.5 })).status).toBe(
      400,
    );
    expect((await call('POST', '/stock/products', { name: 'Reloj', vatRate: 23 })).status).toBe(
      201,
    );

    // Deleting the manufacturer leaves the product, without one.
    expect((await call('DELETE', `/manufacturers/${maker.id}`)).status).toBe(204);
    expect((await productNow(ring.id)).manufacturerId).toBeNull();
  });

  it('records a purchase: numbers it, adds the units and sets cost and manufacturer', async () => {
    const maker = await manufacturer('Bolsos Este');
    const tote = await product('Tote', { quantity: 2, costCents: 900, priceCents: 2990 });
    const purse = await product('Monedero', { vatRate: 10 });

    const response = await call('POST', '/purchases', {
      manufacturerId: maker.id,
      date: '2026-11-20',
      reference: 'ALB-77',
      lines: [
        { productId: tote.id, quantity: 10, unitCostCents: 1000 },
        { productId: purse.id, quantity: 4, unitCostCents: 500 },
      ],
    });
    expect(response.status).toBe(201);
    const purchase = response.body as Purchase;
    expect(purchase.number).toBeGreaterThanOrEqual(1);
    expect(purchase.manufacturerName).toBe('Bolsos Este');
    expect(purchase.lines.map((line) => [line.name, line.quantity, line.vatRate])).toEqual([
      ['Tote', 10, 21],
      ['Monedero', 4, 10],
    ]);
    // 10 × 10,00 at 21 % and 4 × 5,00 at 10 %.
    expect(purchase.baseCents).toBe(12000);
    expect(purchase.vatCents).toBe(2100 + 200);
    expect(purchase.totalCents).toBe(14300);

    const after = await productNow(tote.id);
    expect(after.quantity).toBe(12);
    expect(after.costCents).toBe(1000);
    expect(after.manufacturerId).toBe(maker.id);

    const listed = (await call('GET', `/purchases?manufacturer=${maker.id}`)).body as Purchase[];
    expect(listed.map((p) => p.id)).toEqual([purchase.id]);
    expect(
      ((await call('GET', '/purchases?from=2026-11-21')).body as Purchase[]).map((p) => p.id),
    ).not.toContain(purchase.id);
  });

  it('refuses a purchase with an unknown product or manufacturer', async () => {
    const real = await product('Gorro');
    const line = { productId: real.id, quantity: 1, unitCostCents: 100 };
    const missingProduct = await call('POST', '/purchases', {
      date: '2026-11-20',
      lines: [{ ...line, productId: 'e'.repeat(24) }],
    });
    expect(missingProduct.status).toBe(400);
    const missingMaker = await call('POST', '/purchases', {
      manufacturerId: 'e'.repeat(24),
      date: '2026-11-20',
      lines: [line],
    });
    expect(missingMaker.status).toBe(400);
    expect((await productNow(real.id)).quantity).toBe(0);
  });

  it('undoes a purchase, unless its units were already sold', async () => {
    const scarf = await product('Bufanda', { priceCents: 1500 });
    const buy = async () =>
      (
        await call('POST', '/purchases', {
          date: '2026-11-20',
          lines: [{ productId: scarf.id, quantity: 5, unitCostCents: 600 }],
        })
      ).body as Purchase;

    const first = await buy();
    expect((await call('DELETE', `/purchases/${first.id}`)).status).toBe(204);
    expect((await productNow(scarf.id)).quantity).toBe(0);

    const second = await buy();
    await call('POST', '/tickets', { lines: [{ productId: scarf.id, quantity: 2 }] });
    expect((await call('DELETE', `/purchases/${second.id}`)).status).toBe(409);
    expect((await productNow(scarf.id)).quantity).toBe(3);
  });

  it('keeps the color of a manufacturer and counts its purchases', async () => {
    const created = await call('POST', '/manufacturers', {
      name: 'Bijusol',
      color: '#E8EFFC',
      textColor: '#1d4fb8',
    });
    expect(created.body).toMatchObject({ color: '#e8effc', textColor: '#1d4fb8' });
    expect((await call('POST', '/manufacturers', { name: 'Gris', color: 'blue' })).status).toBe(
      400,
    );
    const patched = await call('PATCH', `/manufacturers/${created.body.id}`, { color: '#fde2e8' });
    expect(patched.body.color).toBe('#fde2e8');

    // A new manufacturer has none, and a purchase left empty does not count.
    expect(created.body.purchaseCount).toBe(0);
    const bead = await product('Cuenta de cristal');
    const lines = [{ productId: bead.id, quantity: 1, unitCostCents: 10 }];
    const maker = { manufacturerId: created.body.id };
    await call('POST', '/purchases', { ...maker, date: '2026-11-30', lines });
    await call('POST', '/purchases', { ...maker, date: '2026-12-01', lines });
    await call('POST', '/purchases', { ...maker, date: '2026-12-02' });
    const listed = ((await call('GET', '/manufacturers')).body as Manufacturer[]).find(
      (m) => m.id === created.body.id,
    );
    expect(listed?.purchaseCount).toBe(2);
    const renamed = await call('PATCH', `/manufacturers/${created.body.id}`, {
      name: 'Bijusol SL',
    });
    expect(renamed.body.purchaseCount).toBe(2);
  });

  it('keeps a lowered line and the cost of its product when the units were already sold', async () => {
    const charm = await product('Colgante', { quantity: 0, costCents: 100 });
    const opened = (await call('POST', '/purchases', { date: '2026-12-02' })).body as Purchase;
    const line = { productId: charm.id, quantity: 4, unitCostCents: 120 };
    await call('POST', `/purchases/${opened.id}/lines`, line);
    await call('POST', '/tickets', { lines: [{ productId: charm.id, quantity: 3 }] });

    const refused = await call('PATCH', `/purchases/${opened.id}/lines/${charm.id}`, {
      quantity: 1,
      unitCostCents: 999,
      vatRate: 4,
    });
    expect(refused.status).toBe(409);
    expect(await productNow(charm.id)).toMatchObject({ quantity: 1, costCents: 120, vatRate: 21 });
    const read = (await call('GET', `/purchases/${opened.id}`)).body as Purchase;
    expect(read.lines).toMatchObject([{ quantity: 4, unitCostCents: 120 }]);
  });

  it('never leaves units in the stock for a line two requests at once could not both save', async () => {
    const a = await product('Broche A', { quantity: 0 });
    const b = await product('Broche B', { quantity: 0 });
    const opened = (await call('POST', '/purchases', { date: '2026-12-02' })).body as Purchase;
    const add = (productId: string) =>
      call('POST', `/purchases/${opened.id}/lines`, { productId, quantity: 5, unitCostCents: 10 });
    await Promise.all([add(a.id), add(b.id)]);

    const read = (await call('GET', `/purchases/${opened.id}`)).body as Purchase;
    const onPurchase = (id: string) =>
      read.lines.find((line) => line.productId === id)?.quantity ?? 0;
    expect((await productNow(a.id)).quantity).toBe(onPurchase(a.id));
    expect((await productNow(b.id)).quantity).toBe(onPurchase(b.id));
  });

  it('starts a new line at the VAT rate of the last one, then of the last purchase from that manufacturer', async () => {
    const lisbon = await manufacturer('Tecidos Lisboa');
    const shirt = await product('Camisa', { manufacturerId: lisbon.id });
    const scarf = await product('Bufanda', { manufacturerId: lisbon.id });
    const cap = await product('Gorra', { manufacturerId: lisbon.id });
    const open = async () =>
      (
        (await call('POST', '/purchases', { manufacturerId: lisbon.id, date: '2026-12-03' }))
          .body as Purchase
      ).id;
    const add = (id: string, productId: string, extra: Record<string, unknown> = {}) =>
      call('POST', `/purchases/${id}/lines`, {
        productId,
        quantity: 1,
        unitCostCents: 100,
        ...extra,
      });

    const first = await open();
    // Nothing to go by yet: the product's own rate.
    expect((await add(first, shirt.id)).body.lines.at(-1).vatRate).toBe(21);
    await call('PATCH', `/purchases/${first}/lines/${shirt.id}`, { vatRate: 23 });
    expect((await add(first, scarf.id)).body.lines.at(-1).vatRate).toBe(23);
    expect((await add(first, cap.id, { vatRate: 10 })).body.lines.at(-1).vatRate).toBe(10);

    const second = await open();
    expect((await add(second, shirt.id)).body.lines.at(-1).vatRate).toBe(10);
    // Bought at another rate, still sold at its own.
    expect((await productNow(cap.id)).vatRate).toBe(21);
  });

  it('fills an open purchase line by line, with the stock following each change', async () => {
    const maker = await manufacturer('Abalorios Oeste');
    const other = await manufacturer('Abalorios Este');
    const ring = await product('Anillo de plata', { sku: 'AN-1', quantity: 3, costCents: 100 });

    const opened = await call('POST', '/purchases', {
      manufacturerId: maker.id,
      date: '2026-12-02',
    });
    expect(opened.status).toBe(201);
    const id = (opened.body as Purchase).id;
    expect(opened.body).toMatchObject({ status: 'open', lines: [], totalCents: 0 });

    const added = await call('POST', `/purchases/${id}/lines`, {
      productId: ring.id,
      quantity: 10,
      unitCostCents: 150,
    });
    expect(added.status).toBe(201);
    expect(added.body.lines).toMatchObject([
      { name: 'Anillo de plata', sku: 'AN-1', quantity: 10 },
    ]);
    expect(await productNow(ring.id)).toMatchObject({
      quantity: 13,
      costCents: 150,
      manufacturerId: maker.id,
    });
    const again = { productId: ring.id, quantity: 1, unitCostCents: 150 };
    expect((await call('POST', `/purchases/${id}/lines`, again)).status).toBe(409);

    const lowered = await call('PATCH', `/purchases/${id}/lines/${ring.id}`, {
      quantity: 6,
      unitCostCents: 200,
      vatRate: 10,
    });
    expect(lowered.body).toMatchObject({ baseCents: 1200, vatCents: 120, totalCents: 1320 });
    // The rate it was bought at stays on the line; the product keeps the one it is sold with.
    expect(lowered.body.lines[0]).toMatchObject({ vatRate: 10 });
    expect(await productNow(ring.id)).toMatchObject({ quantity: 9, costCents: 200, vatRate: 21 });

    // Seven sold: only two of the six received are left, so the line cannot drop to zero.
    await call('POST', '/tickets', { lines: [{ productId: ring.id, quantity: 7 }] });
    expect((await call('DELETE', `/purchases/${id}/lines/${ring.id}`)).status).toBe(409);
    expect((await productNow(ring.id)).quantity).toBe(2);
    expect(
      (await call('PATCH', `/purchases/${id}/lines/${ring.id}`, { quantity: 5 })).body.lines[0]
        .quantity,
    ).toBe(5);
    expect((await productNow(ring.id)).quantity).toBe(1);

    const header = await call('PATCH', `/purchases/${id}`, {
      manufacturerId: other.id,
      reference: 'FR-23015',
      date: '2026-11-30',
    });
    expect(header.body).toMatchObject({
      manufacturerName: 'Abalorios Este',
      reference: 'FR-23015',
      date: '2026-11-30',
    });
    const cleared = await call('PATCH', `/purchases/${id}`, { reference: null });
    expect(cleared.body.reference).toBeUndefined();

    const closed = await call('PATCH', `/purchases/${id}`, { status: 'closed' });
    expect(closed.body.status).toBe('closed');
    expect((await call('PATCH', `/purchases/${id}/lines/${ring.id}`, { quantity: 6 })).status).toBe(
      409,
    );
    await call('PATCH', `/purchases/${id}`, { status: 'open' });
    await call('PATCH', `/stock/products/${ring.id}`, { quantity: 20 });
    expect((await call('DELETE', `/purchases/${id}/lines/${ring.id}`)).status).toBe(200);
    expect((await productNow(ring.id)).quantity).toBe(15);

    const read = await call('GET', `/purchases/${id}`);
    expect(read.body).toMatchObject({ id, status: 'open', lines: [], totalCents: 0 });
    expect((await call('GET', `/purchases/${'c'.repeat(24)}`)).status).toBe(404);
  });

  it('copies reference and VAT rate onto ticket lines and makes a ticket out to a customer', async () => {
    const tea = await product('Té', { sku: 'TE-1', quantity: 5, priceCents: 440, vatRate: 10 });
    const customer = { name: 'Ana Ruiz', taxId: '00000000T', address: 'Calle Mayor 1, Vigo' };

    const plain = (await call('POST', '/tickets', { lines: [{ productId: tea.id, quantity: 1 }] }))
      .body as Ticket;
    expect(plain.lines[0]).toMatchObject({ sku: 'TE-1', vatRate: 10 });
    expect(plain.customer).toBeUndefined();

    const invoiced = (
      await call('POST', '/tickets', { lines: [{ productId: tea.id, quantity: 1 }], customer })
    ).body as Ticket;
    expect(invoiced.customer).toEqual(customer);

    const later = await call('PATCH', `/tickets/${plain.id}`, { customer });
    expect(later.body.customer).toEqual(customer);
    const cleared = await call('PATCH', `/tickets/${plain.id}`, { customer: null });
    expect(cleared.body.customer).toBeUndefined();
    expect((await call('PATCH', `/tickets/${'d'.repeat(24)}`, { customer })).status).toBe(404);

    const withInvoice = (await call('GET', '/tickets?invoice=true&limit=5000')).body as Ticket[];
    expect(withInvoice.map((t) => t.id)).toEqual([invoiced.id]);
  });

  it('shows sales by manufacturer, purchases and low stock on the dashboard', async () => {
    const dashboard = ((await call('GET', '/dashboard?days=7')).body as Dashboard).management!;
    expect(dashboard.manufacturers.length).toBeGreaterThan(0);
    expect(dashboard.purchases).toEqual(
      expect.objectContaining({ count: expect.any(Number), totalCents: expect.any(Number) }),
    );
    expect(dashboard.lowStock.every((p) => p.quantity === 0 || p.quantity <= p.minQuantity)).toBe(
      true,
    );
  });

  it('keeps the arrangement of the dashboard on the account', async () => {
    expect((await call('GET', '/dashboard/layout')).body).toEqual({ tiles: [] });
    const tiles = [
      { id: 'daily', w: 4, h: 2 },
      { id: 'sales', w: 1, h: 1 },
      { id: 'daily', w: 1, h: 1 },
    ];
    const saved = await call('PUT', '/dashboard/layout', { tiles });
    expect(saved.body).toEqual({ tiles: tiles.slice(0, 2) });
    expect((await call('GET', '/dashboard/layout')).body).toEqual({ tiles: tiles.slice(0, 2) });
    const bad = await call('PUT', '/dashboard/layout', { tiles: [{ id: 'nope', w: 1, h: 1 }] });
    expect(bad.status).toBe(400);
    expect(
      (await call('PUT', '/dashboard/layout', { tiles: [{ id: 'sales', w: 5, h: 1 }] })).status,
    ).toBe(400);
  });
});
