import { DashboardSchema } from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import { describe, expect, it } from 'vitest';
import type { ProductDoc, StockCategoryDoc, TicketDoc } from '../../db/documents';
import type { CountedAppointment } from './appointments';
import type { ManagementSources } from './management';
import { summarize } from './summary';

const ZONE = 'Europe/Madrid';
/** Thursday 19 November 2026, 13:00 in Madrid. */
const NOW = new Date('2026-11-19T12:00:00.000Z');
const DRINKS = new ObjectId();

const DRINKS_MARK = {
  id: DRINKS.toHexString(),
  name: 'Bebidas',
  icon: 'bottle',
  color: '#e8effc',
  iconColor: '#1d4fb8',
} as const;
const { id: _id, ...look } = DRINKS_MARK;
const categories: StockCategoryDoc[] = [
  { _id: DRINKS, ...look, nameKey: 'bebidas', createdAt: NOW },
];

const NOTHING: ManagementSources = { tickets: [], products: [] };
/** The management part of a 7-day dashboard. */
const manage = (sources: Partial<ManagementSources>) =>
  summarize({ management: { ...NOTHING, categories, ...sources } }, 7, ZONE, NOW).management!;

function product(name: string, overrides: Partial<ProductDoc> = {}): ProductDoc {
  return {
    _id: new ObjectId(),
    name,
    categoryId: null,
    quantity: 10,
    minQuantity: 0,
    priceCents: 100,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

let nextNumber = 1;
/** `legacy` is a ticket made before costs were recorded: its lines carry no unit cost. */
function ticket(iso: string, lines: [ProductDoc, number][], legacy = false): TicketDoc {
  const docs = lines.map(([p, quantity]) => ({
    productId: p._id,
    name: p.name,
    quantity,
    unitPriceCents: p.priceCents,
    ...(!legacy && p.costCents !== undefined && { unitCostCents: p.costCents }),
  }));
  return {
    _id: new ObjectId(),
    number: nextNumber++,
    lines: docs,
    totalCents: docs.reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0),
    createdAt: new Date(iso),
  };
}

const water = product('Agua', {
  categoryId: DRINKS,
  priceCents: 60,
  costCents: 25,
  quantity: 40,
});
const coffee = product('Café', {
  categoryId: DRINKS,
  priceCents: 350,
  costCents: 200,
  quantity: 2,
  minQuantity: 5,
});
const batteries = product('Pilas', {
  priceCents: 500,
  costCents: 300,
  quantity: 0,
  minQuantity: 2,
});
const gone = product('Descatalogado', { priceCents: 1000 });
const products = [water, coffee, batteries];

const tickets = [
  ticket('2026-11-19T09:00:00.000Z', [[water, 3]]), // today: 180
  ticket('2026-11-19T10:30:00.000Z', [
    [coffee, 1],
    [batteries, 2],
  ]), // today: 1350
  ticket('2026-11-17T23:30:00.000Z', [[water, 10]], true), // already the 18th in Madrid: 600
  ticket('2026-11-13T12:00:00.000Z', [[gone, 1]]), // first day of the 7-day period: 1000
  ticket('2026-11-12T22:59:00.000Z', [[coffee, 2]]), // still the 12th: previous period, 700
  ticket('2026-11-06T12:00:00.000Z', [[water, 1]]), // first day of the previous period: 60
  ticket('2026-11-05T12:00:00.000Z', [[water, 100]]), // before both: ignored
];

const whole = summarize({ management: { tickets, products, categories } }, 7, ZONE, NOW);
const summary = whole.management!;

describe('summarize', () => {
  it('covers the last days up to today, one entry per day', () => {
    expect(whole.from).toBe('2026-11-13');
    expect(whole.to).toBe('2026-11-19');
    expect(whole.income.days.map((day) => day.date)).toEqual([
      '2026-11-13',
      '2026-11-14',
      '2026-11-15',
      '2026-11-16',
      '2026-11-17',
      '2026-11-18',
      '2026-11-19',
    ]);
  });

  it('puts each ticket on its day in the app time zone, with zeros on the quiet days', () => {
    const byDate = Object.fromEntries(whole.income.days.map((day) => [day.date, day]));
    expect(byDate['2026-11-18']).toMatchObject({ totalCents: 600, tickets: 1, visits: 0 });
    expect(byDate['2026-11-17']).toMatchObject({ totalCents: 0, tickets: 0 });
    expect(byDate['2026-11-13']).toMatchObject({ totalCents: 1000, tickets: 1 });
  });

  it('totals the period, the one before it and today', () => {
    // Costs: 75 + 800, the legacy ticket at the current cost (250) and the deleted product (0).
    expect(summary.totals).toMatchObject({
      totalCents: 180 + 1350 + 600 + 1000,
      costCents: 75 + 800 + 250,
      tickets: 4,
      units: 17,
    });
    expect(summary.previous).toMatchObject({
      totalCents: 760,
      costCents: 425,
      tickets: 2,
      units: 3,
    });
    expect(summary.today).toMatchObject({ totalCents: 1530, costCents: 875, tickets: 2, units: 6 });
  });

  it('ranks the best sellers of the period by units', () => {
    expect(summary.topProducts.map((p) => [p.name, p.units, p.totalCents])).toEqual([
      ['Agua', 13, 780],
      ['Pilas', 2, 1000],
      ['Descatalogado', 1, 1000],
      ['Café', 1, 350],
    ]);
    // Each carries its current category; a product without one or deleted has none.
    expect(summary.topProducts.map((p) => p.category?.id ?? null)).toEqual([
      DRINKS.toHexString(),
      null,
      null,
      DRINKS.toHexString(),
    ]);
  });

  it('splits the sales by the current category; a deleted product has none', () => {
    expect(summary.categories).toEqual([
      { category: null, units: 3, totalCents: 2000 },
      { category: DRINKS_MARK, units: 14, totalCents: 1130 },
    ]);
  });

  it('gives a category saved before they had a look the default one', () => {
    const old = { _id: DRINKS, name: 'Bebidas', nameKey: 'bebidas', createdAt: NOW };
    const sources = { tickets, products, categories: [old as StockCategoryDoc] };
    const board = summarize({ management: sources }, 7, ZONE, NOW);
    expect(DashboardSchema.safeParse(board).success).toBe(true);
    expect(board.management!.categories[1]!.category).toMatchObject({ name: 'Bebidas' });
  });

  it('costs a line at the unit cost of the sale, not at the one of today', () => {
    const repriced = { ...water, costCents: 50 };
    const sale = ticket('2026-11-19T09:00:00.000Z', [[water, 4]]); // sold when it cost 25
    const result = manage({ tickets: [sale], products: [repriced] });
    expect(result.totals).toMatchObject({ totalCents: 240, costCents: 100 });
  });

  it('describes the stock as it is now', () => {
    expect(summary.stock).toEqual({
      products: 3,
      units: 42,
      valueCents: 40 * 60 + 2 * 350,
      costValueCents: 40 * 25 + 2 * 200,
      ok: 1,
      low: 1,
      out: 1,
    });
  });

  it('does not ask for more of a product that is off sale', () => {
    const off = { ...batteries, inactive: true };
    const { stock, lowStock } = manage({ products: [water, coffee, off] });
    expect(stock).toMatchObject({ products: 3, ok: 2, low: 1, out: 0 });
    expect(lowStock.map(({ name }) => name)).toEqual(['Café']);
  });

  it('lists the stock of the best sellers, most sold first, without deleted products', () => {
    expect(summary.topStock.map((p) => [p.name, p.units, p.quantity, p.minQuantity])).toEqual([
      ['Agua', 13, 40, 0],
      ['Pilas', 2, 0, 2],
      ['Café', 1, 2, 5],
    ]);
  });

  it('shows at most the last six tickets', () => {
    const many = Array.from({ length: 12 }, () => ticket('2026-11-19T09:00:00.000Z', [[water, 1]]));
    expect(manage({ tickets: many, products }).recentTickets).toHaveLength(6);
  });

  it('shows the last tickets, newest first', () => {
    expect(summary.recentTickets).toHaveLength(6);
    const times = summary.recentTickets.map((t) => t.createdAt);
    expect(times).toEqual([...times].sort().reverse());
  });

  it('is all zeros with no sales and no products', () => {
    const { income, management } = summarize({ management: NOTHING }, 30, ZONE, NOW);
    const blank = management!;
    expect(income.days).toHaveLength(30);
    expect(blank.totals).toEqual({
      totalCents: 0,
      goodsCents: 0,
      vatCents: 0,
      costCents: 0,
      tickets: 0,
      units: 0,
    });
    expect(blank.manufacturers).toEqual([]);
    expect(blank.purchases).toEqual({ count: 0, units: 0, totalCents: 0 });
    expect(blank.lowStock).toEqual([]);
    expect(blank.topProducts).toEqual([]);
    expect(blank.stock.products).toBe(0);
  });

  it('works out the VAT inside the sales, sales by manufacturer and what to restock', () => {
    const maker = new ObjectId();
    const bag = product('Bolso', { priceCents: 1210, manufacturerId: maker, quantity: 0 });
    const book = product('Libro', { priceCents: 1040, vatRate: 4, quantity: 2, minQuantity: 3 });
    const summary = manage({
      tickets: [
        ticket('2026-11-19T09:00:00.000Z', [
          [bag, 1],
          [book, 1],
        ]),
      ],
      products: [bag, book, product('Agua')],
      manufacturers: [{ _id: maker, name: 'Textil Norte' }],
    });
    // 12,10 at 21 % carries 2,10; a line with no rate (like these) reads as 21 %: 10,40 carries 1,80.
    expect(summary.totals.vatCents).toBe(210 + 180);
    expect(summary.manufacturers).toEqual([
      {
        manufacturer: { id: maker.toHexString(), name: 'Textil Norte' },
        units: 1,
        totalCents: 1210,
      },
      { manufacturer: null, units: 1, totalCents: 1040 },
    ]);
    expect(summary.lowStock.map((p) => [p.name, p.quantity])).toEqual([
      ['Bolso', 0],
      ['Libro', 2],
    ]);
  });
});

describe('summarize: exchanges', () => {
  /** One coffee sold for water: the exchange ticket gives a water back and sells a coffee. */
  function exchange(restock: boolean): TicketDoc {
    const sold = ticket('2026-11-19T09:00:00.000Z', [[coffee, 1]]);
    return {
      ...sold,
      totalCents: sold.totalCents - water.priceCents,
      returns: [
        {
          productId: water._id,
          name: water.name,
          quantity: 1,
          unitPriceCents: water.priceCents,
          unitCostCents: water.costCents ?? 0,
          restock,
        },
      ],
    };
  }

  const only = (restock: boolean) => manage({ tickets: [exchange(restock)], products });

  it('can be shown when more was given back than sold, with no best seller below zero', () => {
    const refund = {
      ...exchange(true),
      lines: [],
      totalCents: -water.priceCents,
      payment: 'cash' as const,
    };
    const board = summarize({ management: { tickets: [refund], products } }, 7, ZONE, NOW);
    expect(DashboardSchema.safeParse(board).success).toBe(true);
    const result = board.management!;
    expect(result.today).toMatchObject({ totalCents: -water.priceCents, units: -1 });
    expect(result.topProducts).toEqual([]);
    expect(result.topStock).toEqual([]);
  });

  it('keeps the goods apart from the sales when a gift voucher paid them', () => {
    const sold = ticket('2026-11-19T09:00:00.000Z', [[coffee, 1]]);
    const amountCents = sold.totalCents;
    const paid = {
      ...sold,
      voucherPaid: { code: 'VL-AAAAAA', amountCents, balanceCents: 0, gift: true as const },
    };
    const { totals } = manage({ tickets: [paid], products });
    expect(totals).toMatchObject({ totalCents: 0, goodsCents: amountCents });
  });

  it('sells what the till says: nothing for a compensation or an exchange that leaves a voucher', () => {
    const sold = ticket('2026-11-19T09:00:00.000Z', [[coffee, 1]]);
    const amountCents = sold.totalCents;
    const compensated = {
      ...sold,
      voucherPaid: { code: 'VL-AAAAAA', amountCents, balanceCents: 0, compensation: true as const },
    };
    const left = { ...exchange(true), lines: [], totalCents: -water.priceCents };
    const { totals } = manage({ tickets: [compensated, left], products });
    expect(totals.totalCents).toBe(0);
  });

  it('counts the money and the units net of what came back', () => {
    const { totals } = only(true);
    expect(totals.totalCents).toBe(coffee.priceCents - water.priceCents);
    expect(totals.units).toBe(0);
    expect(totals.tickets).toBe(1);
  });

  it('gives back the cost of a unit that went on the shelf, not of a defective one', () => {
    const restocked = only(true).totals.costCents;
    const defective = only(false).totals.costCents;
    expect(defective - restocked).toBe(water.costCents ?? 0);
  });

  it('takes the returned units off the product that was sold', () => {
    const waterSold = ticket('2026-11-19T08:00:00.000Z', [[water, 2]]);
    const result = manage({ tickets: [waterSold, exchange(true)], products });
    expect(result.topProducts.find((row) => row.name === 'Agua')?.units).toBe(1);
  });
});

describe('summarize: appointments', () => {
  let clients = 0;
  function visit(date: string, overrides: Partial<CountedAppointment> = {}): CountedAppointment {
    return {
      _id: new ObjectId(),
      kind: 'appointment',
      date,
      time: '10:00',
      status: 'done',
      name: `Cliente ${++clients}`,
      serviceName: 'Corte',
      priceCents: 1200,
      ...overrides,
    };
  }
  const visits = [
    visit('2026-11-10'), // the period before
    visit('2026-11-14'),
    visit('2026-11-15', { status: 'no_show' }),
    visit('2026-11-16', { status: 'cancelled' }),
    visit('2026-11-18', { serviceName: 'Tinte', priceCents: 4000 }),
    visit('2026-11-19', { ticketId: new ObjectId() }), // charged at the till
    visit('2026-11-19', { status: 'confirmed', time: '12:30' }), // gone by, not marked yet
    visit('2026-11-19', { status: 'confirmed', time: '18:00', staffName: 'Lucía' }),
    visit('2026-12-24', { status: 'pending', priceCents: 2500 }),
  ];

  it('alone, counts the price of what was attended, charged at the till or not', () => {
    const { income, appointments, management } = summarize({ appointments: visits }, 7, ZONE, NOW);
    expect(management).toBeUndefined();
    expect(income.totals).toEqual({ totalCents: 1200 + 4000 + 1200, tickets: 0, visits: 3 });
    expect(income.previous).toMatchObject({ totalCents: 1200, visits: 1 });
    expect(income.today).toMatchObject({ totalCents: 1200, visits: 1 });
    expect(appointments).toMatchObject({
      attended: 3,
      previousAttended: 1,
      missed: 1,
      cancelled: 1,
      totalCents: 6400,
      today: { count: 3, left: 1 },
      booked: { count: 2, totalCents: 3700 },
    });
  });

  it('with the sales, adds both up and counts once what was charged at the till', () => {
    const sales = { tickets, products };
    const { income } = summarize({ management: sales, appointments: visits }, 7, ZONE, NOW);
    expect(income.totals).toEqual({
      totalCents: summary.totals.totalCents + 1200 + 4000,
      tickets: 4,
      visits: 3,
    });
    expect(income.today).toMatchObject({ totalCents: 1530, tickets: 2, visits: 1 });
    const byDate = Object.fromEntries(income.days.map((day) => [day.date, day]));
    expect(byDate['2026-11-18']).toMatchObject({ totalCents: 600 + 4000, tickets: 1, visits: 1 });
  });

  it('lists what comes next and the services attended most', () => {
    const board = summarize({ appointments: visits }, 7, ZONE, NOW);
    expect(DashboardSchema.safeParse(board).success).toBe(true);
    const { next, services } = board.appointments!;
    expect(next.map(({ date, time, staffName }) => [date, time, staffName])).toEqual([
      ['2026-11-19', '18:00', 'Lucía'],
      ['2026-12-24', '10:00', undefined],
    ]);
    expect(services).toEqual([
      { name: 'Corte', count: 2, totalCents: 2400 },
      { name: 'Tinte', count: 1, totalCents: 4000 },
    ]);
  });

  it('leaves the blocks of the agenda out', () => {
    const block = visit('2026-11-19', { kind: 'block', status: 'confirmed', time: '20:00' });
    const { appointments } = summarize({ appointments: [block] }, 7, ZONE, NOW);
    expect(appointments).toMatchObject({ today: { count: 0, left: 0 }, booked: { count: 0 } });
  });
});
