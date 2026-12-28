import type { Product, StockCategory } from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import { formatCents } from '../../../core/format';
import {
  EMPTY_DRAFT,
  NO_CATEGORY,
  NO_FILTERS,
  activeFilterCount,
  draftOf,
  emptyDraft,
  filterProducts,
  marginText,
  netMarginText,
  parseQuantity,
  priceText,
  productCounts,
  readDraft,
  restockedMessage,
  stockTotals,
  toCreate,
  toRows,
  unitMargin,
} from './stock-logic';

const LOOK = { icon: 'tag', color: '#ededed', iconColor: '#2b2b2b' } as const;

const DRINKS = 'a'.repeat(24);
const SNACKS = 'b'.repeat(24);

const categories: StockCategory[] = [
  { id: DRINKS, name: 'Bebidas', ...LOOK, createdAt: '2026-11-01T00:00:00.000Z' },
  { id: SNACKS, name: 'Aperitivos', ...LOOK, createdAt: '2026-11-01T00:00:00.000Z' },
];

let nextId = 1;
function product(overrides: Partial<Product>): Product {
  return {
    id: String(nextId++).padStart(24, '0'),
    name: 'Producto',
    categoryId: null,
    manufacturerId: null,
    quantity: 5,
    minQuantity: 0,
    priceCents: 100,
    costCents: 0,
    vatRate: 21,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

const products = [
  product({ name: 'Café molido', sku: 'CAF-1', categoryId: DRINKS, quantity: 12, priceCents: 350 }),
  product({ name: 'Agua', categoryId: DRINKS, quantity: 2, minQuantity: 6, priceCents: 60 }),
  product({ name: 'Patatas', categoryId: SNACKS, quantity: 0, minQuantity: 4, priceCents: 150 }),
  product({ name: 'Pilas', quantity: 3, priceCents: 500 }),
];
const rows = toRows(products, categories);

describe('products without stock or with an open price', () => {
  const service = product({ name: 'Grabado', quantity: 0, noStock: true, openPrice: true });
  const [row] = toRows([service], categories);

  it('are not sold out and have a filter of their own', () => {
    expect(row).toMatchObject({ level: 'none', valueCents: 0 });
    const level = (level: 'out' | 'none') =>
      filterProducts([row!], { ...NO_FILTERS, level }).length;
    expect(level('out')).toBe(0);
    expect(level('none')).toBe(1);
  });

  it('say their price is open', () => {
    expect(priceText(service)).toBe('Libre');
    expect(priceText(products[0]!)).toBe(formatCents(350));
  });

  it('save no quantity, whatever was typed before ticking the box', () => {
    const draft = { ...EMPTY_DRAFT, name: 'Grabado', quantity: 'doce', minQuantity: '3' };
    expect(readDraft(draft)).toMatchObject({ ok: false, field: 'quantity' });
    expect(readDraft({ ...draft, noStock: true, openPrice: true })).toMatchObject({
      ok: true,
      values: { quantity: 0, minQuantity: 0, noStock: true, openPrice: true },
    });
    expect(draftOf(service)).toMatchObject({ noStock: true, openPrice: true });
  });
});

describe('toRows', () => {
  it('resolves the category name, the level and the value', () => {
    expect(rows[0]).toMatchObject({ categoryName: 'Bebidas', level: 'ok', valueCents: 4200 });
    expect(rows[3]).toMatchObject({ categoryName: NO_CATEGORY });
  });

  it('reads a category that no longer exists as none', () => {
    const [row] = toRows([product({ categoryId: 'c'.repeat(24) })], categories);
    expect(row?.categoryName).toBe(NO_CATEGORY);
  });
});

describe('filterProducts', () => {
  const names = (filters: Partial<typeof NO_FILTERS>) =>
    filterProducts(rows, { ...NO_FILTERS, ...filters }).map((row) => row.name);

  it('returns everything with no filters', () => {
    expect(names({})).toHaveLength(4);
  });

  it('searches the name ignoring accents and case', () => {
    expect(names({ query: 'CAFE' })).toEqual(['Café molido']);
  });

  it('also searches the reference and the category', () => {
    expect(names({ query: 'caf-1' })).toEqual(['Café molido']);
    expect(names({ query: 'bebidas' })).toEqual(['Café molido', 'Agua']);
  });

  it('filters by category and by products without one', () => {
    expect(names({ category: SNACKS })).toEqual(['Patatas']);
    expect(names({ category: 'none' })).toEqual(['Pilas']);
  });

  it('filters by stock level', () => {
    expect(names({ level: 'low' })).toEqual(['Agua']);
    expect(names({ level: 'out' })).toEqual(['Patatas']);
    expect(names({ level: 'ok' })).toEqual(['Café molido', 'Pilas']);
  });

  it('has the products off sale apart, whatever is left of them', () => {
    const off = rows.map((row) => ({ ...row, inactive: row.name === 'Agua' }));
    const level = (level: typeof NO_FILTERS.level) =>
      filterProducts(off, { ...NO_FILTERS, level }).map((row) => row.name);
    expect(level('off')).toEqual(['Agua']);
    expect(level('low')).toEqual([]);
    expect(level('all')).toHaveLength(4);
  });

  it('combines the search with the filters', () => {
    expect(names({ query: 'a', category: DRINKS, level: 'low' })).toEqual(['Agua']);
  });
});

describe('activeFilterCount', () => {
  it('counts the panel filters, not the search', () => {
    expect(activeFilterCount({ ...NO_FILTERS, query: 'x' })).toBe(0);
    expect(activeFilterCount({ query: '', category: 'none', level: 'out' })).toBe(2);
  });
});

describe('totals and counts', () => {
  it('adds up units and value', () => {
    expect(stockTotals(rows)).toEqual({ units: 17, valueCents: 4200 + 120 + 0 + 1500 });
  });

  it('counts the products of each category', () => {
    const counts = productCounts(products);
    expect(counts.get(DRINKS)).toBe(2);
    expect(counts.get(SNACKS)).toBe(1);
    expect(counts.size).toBe(2);
  });
});

describe('parseQuantity', () => {
  it('reads whole numbers and treats empty as 0', () => {
    expect(parseQuantity(' 12 ')).toBe(12);
    expect(parseQuantity('')).toBe(0);
  });

  it('rejects decimals, negatives, text and huge values', () => {
    for (const text of ['1,5', '-2', 'dos', '1e3', '1000001']) {
      expect(parseQuantity(text)).toBeNull();
    }
  });
});

describe('readDraft', () => {
  it('turns the typed text into values', () => {
    const result = readDraft({
      name: '  Café ',
      sku: ' CAF-1 ',
      categoryId: DRINKS,
      manufacturerId: null,
      quantity: '12',
      minQuantity: '',
      price: '3,50',
      cost: '1,40',
      vatRate: '10',
      noStock: false,
      openPrice: false,
      notes: '',
    });
    expect(result).toEqual({
      ok: true,
      values: {
        name: 'Café',
        sku: 'CAF-1',
        categoryId: DRINKS,
        manufacturerId: null,
        quantity: 12,
        minQuantity: 0,
        priceCents: 350,
        costCents: 140,
        vatRate: 10,
        noStock: false,
        openPrice: false,
        notes: null,
      },
    });
  });

  it('reads any whole VAT rate from 0 to 100 and rejects the rest', () => {
    const read = (vatRate: string) => readDraft({ ...EMPTY_DRAFT, name: 'A', vatRate });
    expect(read(' 23 ')).toMatchObject({ ok: true, values: { vatRate: 23 } });
    expect(read('0')).toMatchObject({ ok: true, values: { vatRate: 0 } });
    for (const bad of ['', 'x', '7,5', '-1', '101'])
      expect(read(bad)).toMatchObject({ ok: false, field: 'vatRate' });
  });

  it('starts an empty draft from the choices of the last product', () => {
    expect(emptyDraft({ vatRate: 23 })).toMatchObject({
      vatRate: '23',
      categoryId: null,
      manufacturerId: null,
    });
    expect(emptyDraft({ vatRate: 10, categoryId: 'c1', manufacturerId: 'm1' })).toMatchObject({
      name: '',
      vatRate: '10',
      categoryId: 'c1',
      manufacturerId: 'm1',
    });
  });

  it('points at the first field that is wrong', () => {
    expect(readDraft(EMPTY_DRAFT)).toMatchObject({ ok: false, field: 'name' });
    expect(readDraft({ ...EMPTY_DRAFT, name: 'A', quantity: 'x' })).toMatchObject({
      field: 'quantity',
    });
    expect(readDraft({ ...EMPTY_DRAFT, name: 'A', minQuantity: '1.5' })).toMatchObject({
      field: 'minQuantity',
    });
    expect(readDraft({ ...EMPTY_DRAFT, name: 'A', price: 'gratis' })).toMatchObject({
      field: 'price',
    });
    expect(readDraft({ ...EMPTY_DRAFT, name: 'A', price: '-1' })).toMatchObject({ field: 'price' });
    expect(readDraft({ ...EMPTY_DRAFT, name: 'A', cost: 'caro' })).toMatchObject({ field: 'cost' });
    expect(readDraft({ ...EMPTY_DRAFT, name: 'A', cost: '-2' })).toMatchObject({ field: 'cost' });
  });

  it('round-trips an existing product', () => {
    const original = products[0]!;
    const result = readDraft(draftOf(original));
    expect(result).toMatchObject({
      ok: true,
      values: { name: 'Café molido', sku: 'CAF-1', quantity: 12, priceCents: 350 },
    });
  });
});

describe('toCreate', () => {
  it('leaves out the empty reference and notes', () => {
    const result = readDraft({ ...EMPTY_DRAFT, name: 'Pilas' });
    if (!result.ok) throw new Error('expected a valid draft');
    expect(toCreate(result.values)).toEqual({
      name: 'Pilas',
      categoryId: null,
      manufacturerId: null,
      quantity: 0,
      minQuantity: 0,
      priceCents: 0,
      costCents: 0,
      vatRate: 21,
      noStock: false,
      openPrice: false,
    });
  });
});

describe('unit cost and margin', () => {
  it('reads an empty cost as 0 and keeps the cost of an existing product', () => {
    const result = readDraft({ ...EMPTY_DRAFT, name: 'Pilas', price: '5' });
    expect(result).toMatchObject({ ok: true, values: { priceCents: 500, costCents: 0 } });
    expect(draftOf({ ...products[0]!, costCents: 1234 }).cost).toBe('12,34');
    expect(draftOf({ ...products[0]!, costCents: 0 }).cost).toBe('');
  });

  it('works out what a unit leaves, as an amount and as a share of the price', () => {
    expect(unitMargin(350, 140)).toEqual({ cents: 210, percent: 60 });
    expect(unitMargin(100, 130)).toEqual({ cents: -30, percent: -30 });
    expect(unitMargin(0, 0)).toEqual({ cents: 0, percent: null });
  });

  it('writes the margin with its percentage, or only the amount without a price', () => {
    expect(marginText(350, 140)).toBe(`${formatCents(210)} (60 %)`);
    expect(marginText(0, 50)).toBe(formatCents(-50));
  });

  it('gives each row its margin', () => {
    // 12,10 with 21 % VAT is 10,00 without it; less the 4,00 it cost.
    const [row] = toRows([{ ...products[0]!, priceCents: 1210, costCents: 400 }], categories);
    expect(row!.marginCents).toBe(600);
    expect(netMarginText(1210, 400, 21)).toBe('6,00 € (60 %)');
  });
});

describe('restockedMessage', () => {
  it('says how many units went in or out and what is left', () => {
    const agua = { name: 'Agua', quantity: 12 };
    expect(restockedMessage(agua, 5)).toBe('Añadidas 5 uds. de «Agua». En stock: 12.');
    expect(restockedMessage(agua, 1)).toBe('Añadida 1 ud. de «Agua». En stock: 12.');
    expect(restockedMessage(agua, -2)).toBe('Retiradas 2 uds. de «Agua». En stock: 12.');
  });
});
