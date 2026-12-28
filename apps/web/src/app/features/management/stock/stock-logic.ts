import { NO_CATEGORY } from '../../categories/uncategorized';
import {
  DEFAULT_VAT_RATE,
  MAX_UNITS,
  isVatRate,
  stockLevel,
  type CreateProduct,
  type Manufacturer,
  type Product,
  type ProductSales,
  type StockCategory,
  type StockLevel,
  type VatRate,
} from '@rayrecords/shared';
import { centsToField, eurosToCents, formatCents, formatUnits } from '../../../core/format';
import { normalizeText } from '../../../core/text';
import type { TableColumn } from '../../../core/ui/data-table/table-model';

/** Category filter: every product, only the uncategorized ones, or one category id. */
export type CategoryFilter = 'all' | 'none' | (string & {});

/** One of the stock levels, or `off` for the products that are off sale, whatever is left of them. */
export type LevelFilter = 'all' | 'off' | StockLevel;

/** Manufacturer filter: every product, or the ones of one manufacturer id. */
export type ManufacturerFilter = 'all' | (string & {});

export interface StockFilters {
  query: string;
  category: CategoryFilter;
  level: LevelFilter;
  manufacturer?: ManufacturerFilter;
}

export const NO_FILTERS: StockFilters = {
  query: '',
  category: 'all',
  level: 'all',
  manufacturer: 'all',
};

export { NO_CATEGORY };

/** Product with everything the table sorts and filters by already resolved. */
export interface ProductRow extends Product {
  categoryName: string;
  /** The category itself, for its badge; `null` when the product has none. */
  category: StockCategory | null;
  /** Who it is bought from; empty when it is not known. */
  manufacturerName: string;
  /** Units sold over every ticket. */
  soldUnits: number;
  level: StockLevel;
  /** Quantity times unit price. */
  valueCents: number;
  /** What the search looks at, folded: name, reference, category and manufacturer, one per line. */
  searchText: string;
  /** Unit price without its VAT minus unit cost: what one unit leaves. */
  marginCents: number;
}

/** The columns of the stock; what a row shows as a dash is sorted as empty. */
export const STOCK_COLUMNS: readonly TableColumn<ProductRow>[] = [
  {
    id: 'name',
    label: 'Producto',
    width: 299,
    minWidth: 140,
    hideable: false,
    sort: (row) => row.name,
  },
  { id: 'cat', label: 'Categoría', width: 162, minWidth: 96, sort: (row) => row.categoryName },
  {
    id: 'qty',
    label: 'Cantidad',
    numeric: true,
    width: 150,
    minWidth: 118,
    sort: (row) => (row.level === 'none' ? null : row.quantity),
  },
  {
    id: 'sold',
    label: 'Vendidos',
    numeric: true,
    width: 117,
    minWidth: 88,
    sort: (row) => row.soldUnits,
  },
  {
    id: 'cost',
    label: 'Compra',
    numeric: true,
    width: 112,
    minWidth: 88,
    sort: (row) => row.costCents,
  },
  {
    id: 'price',
    label: 'PVP',
    numeric: true,
    width: 112,
    minWidth: 88,
    sort: (row) => (row.openPrice ? null : row.priceCents),
  },
  {
    id: 'margin',
    label: 'Margen',
    numeric: true,
    width: 152,
    minWidth: 126,
    sort: (row) => (row.openPrice ? null : row.marginCents),
  },
  {
    id: 'value',
    label: 'Valor',
    numeric: true,
    width: 138,
    minWidth: 100,
    sort: (row) => (row.level === 'none' ? null : row.valueCents),
  },
];

export const LEVEL_CHOICES: readonly { id: LevelFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'ok', label: 'Con stock' },
  { id: 'low', label: 'Stock bajo' },
  { id: 'out', label: 'Agotado' },
  { id: 'none', label: 'No llevan stock' },
  { id: 'off', label: 'Inactivos' },
];

/** What the price column says of a product whose price is asked at each sale. */
export const OPEN_PRICE_LABEL = 'Libre';

/** «12,50 €», or «Libre» when the till asks for the price. */
export function priceText(product: Pick<Product, 'priceCents' | 'openPrice'>): string {
  return product.openPrice ? OPEN_PRICE_LABEL : formatCents(product.priceCents);
}

export function toRows(
  products: readonly Product[],
  categories: readonly StockCategory[],
  manufacturers: readonly Manufacturer[] = [],
  sales: readonly ProductSales[] = [],
): ProductRow[] {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const makers = new Map(manufacturers.map((manufacturer) => [manufacturer.id, manufacturer]));
  const sold = new Map(sales.map((row) => [row.productId, row.units]));
  return products.map((product) => {
    // A category deleted elsewhere reads as none until the list reloads.
    const category = (product.categoryId && byId.get(product.categoryId)) || null;
    const categoryName = category?.name ?? NO_CATEGORY;
    const manufacturerName =
      (product.manufacturerId && makers.get(product.manufacturerId)?.name) || '';
    return {
      ...product,
      category,
      categoryName,
      manufacturerName,
      searchText: normalizeText(
        [product.name, product.sku, categoryName, manufacturerName].join('\n'),
      ),
      soldUnits: sold.get(product.id) ?? 0,
      level: stockLevel(product),
      valueCents: product.quantity * product.priceCents,
      marginCents:
        Math.round((product.priceCents * 100) / (100 + product.vatRate)) - product.costCents,
    };
  });
}

/**
 * The search looks at the name, the reference, the category and the manufacturer, ignoring
 * accents and case.
 */
export function filterProducts<T extends ProductRow>(
  rows: readonly T[],
  filters: StockFilters,
): T[] {
  const needle = normalizeText(filters.query);
  return rows.filter((row) => {
    if (filters.category === 'none' && row.categoryId !== null) return false;
    if (
      filters.category !== 'all' &&
      filters.category !== 'none' &&
      row.categoryId !== filters.category
    ) {
      return false;
    }
    if (filters.level !== 'all' && (row.inactive ? 'off' : row.level) !== filters.level) {
      return false;
    }
    const manufacturer = filters.manufacturer ?? 'all';
    if (manufacturer !== 'all' && row.manufacturerId !== manufacturer) return false;
    return row.searchText.includes(needle);
  });
}

/** How many filters of the folding panel are on (the search box is not one of them). */
export function activeFilterCount(filters: StockFilters): number {
  return (
    Number(filters.category !== 'all') +
    Number(filters.level !== 'all') +
    Number((filters.manufacturer ?? 'all') !== 'all')
  );
}

export interface StockTotals {
  units: number;
  valueCents: number;
}

/** Units and value of the products on screen (what the filters leave). */
export function stockTotals(rows: readonly ProductRow[]): StockTotals {
  return rows.reduce<StockTotals>(
    (totals, row) => ({
      units: totals.units + row.quantity,
      valueCents: totals.valueCents + row.valueCents,
    }),
    { units: 0, valueCents: 0 },
  );
}

/** How many products each category holds, by id. */
export function productCounts(products: readonly Product[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { categoryId } of products) {
    if (categoryId) counts.set(categoryId, (counts.get(categoryId) ?? 0) + 1);
  }
  return counts;
}

/** Whole, non-negative number typed in a field; empty counts as 0. `null` if it is not one. */
export function parseQuantity(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return 0;
  return /^\d{1,7}$/.test(trimmed) && Number(trimmed) <= MAX_UNITS ? Number(trimmed) : null;
}

/** The product form as the user types it: everything is text. */
export interface ProductDraft {
  name: string;
  sku: string;
  categoryId: string | null;
  manufacturerId: string | null;
  quantity: string;
  minQuantity: string;
  /** The retail price, VAT included. */
  price: string;
  /** The purchase price, before VAT. */
  cost: string;
  /** Whole percentage, as typed. */
  vatRate: string;
  /** It does not work with stock: no quantity, no minimum, never sold out. */
  noStock: boolean;
  /** The till asks for its price; `price` is then only the one it suggests. */
  openPrice: boolean;
  notes: string;
}

export const EMPTY_DRAFT: ProductDraft = {
  name: '',
  sku: '',
  categoryId: null,
  manufacturerId: null,
  quantity: '',
  minQuantity: '',
  price: '',
  cost: '',
  vatRate: String(DEFAULT_VAT_RATE),
  noStock: false,
  openPrice: false,
  notes: '',
};

/** What a new product starts with: the choices of the last one created, so a batch goes faster. */
export interface DraftDefaults {
  vatRate: number;
  categoryId?: string | null;
  manufacturerId?: string | null;
}

/** An empty draft that starts with the VAT rate, category and manufacturer of the last product. */
export function emptyDraft({
  vatRate,
  categoryId = null,
  manufacturerId = null,
}: DraftDefaults): ProductDraft {
  return { ...EMPTY_DRAFT, vatRate: String(vatRate), categoryId, manufacturerId };
}

/** Parses a typed VAT rate: a whole percentage from 0 to 100, or `null`. */
export function parseVatRate(text: string): VatRate | null {
  const trimmed = text.trim();
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const rate = Number(trimmed);
  return isVatRate(rate) ? rate : null;
}

export function draftOf(product: Product): ProductDraft {
  return {
    name: product.name,
    sku: product.sku ?? '',
    categoryId: product.categoryId,
    manufacturerId: product.manufacturerId,
    quantity: String(product.quantity),
    minQuantity: product.minQuantity ? String(product.minQuantity) : '',
    price: product.priceCents ? centsToField(product.priceCents) : '',
    cost: product.costCents ? centsToField(product.costCents) : '',
    vatRate: String(product.vatRate),
    noStock: !!product.noStock,
    openPrice: !!product.openPrice,
    notes: product.notes ?? '',
  };
}

export type DraftField = 'name' | 'quantity' | 'minQuantity' | 'vatRate' | 'price' | 'cost';

/** Values ready to send. Empty `sku` and `notes` come as `null`, which clears them when editing. */
export interface ProductValues {
  name: string;
  sku: string | null;
  categoryId: string | null;
  manufacturerId: string | null;
  quantity: number;
  minQuantity: number;
  priceCents: number;
  costCents: number;
  vatRate: VatRate;
  noStock: boolean;
  openPrice: boolean;
  notes: string | null;
}

export type DraftResult =
  { ok: true; values: ProductValues } | { ok: false; field: DraftField; message: string };

export function readDraft(draft: ProductDraft): DraftResult {
  const name = draft.name.trim();
  if (!name) return { ok: false, field: 'name', message: 'El nombre no puede estar vacío' };
  // Without stock its two boxes are off: whatever was typed in them does not count.
  const quantity = draft.noStock ? 0 : parseQuantity(draft.quantity);
  if (quantity === null) {
    return { ok: false, field: 'quantity', message: 'La cantidad debe ser un número entero' };
  }
  const minQuantity = draft.noStock ? 0 : parseQuantity(draft.minQuantity);
  if (minQuantity === null) {
    return { ok: false, field: 'minQuantity', message: 'El mínimo debe ser un número entero' };
  }
  const vatRate = parseVatRate(draft.vatRate);
  if (vatRate === null) {
    return { ok: false, field: 'vatRate', message: 'El IVA debe ser un número entero de 0 a 100' };
  }
  const priceCents = draft.price.trim() === '' ? 0 : eurosToCents(draft.price);
  if (priceCents === null || priceCents < 0) {
    return { ok: false, field: 'price', message: 'El PVP no es válido; por ejemplo 12,50' };
  }
  const costCents = draft.cost.trim() === '' ? 0 : eurosToCents(draft.cost);
  if (costCents === null || costCents < 0) {
    return {
      ok: false,
      field: 'cost',
      message: 'El precio de compra no es válido; por ejemplo 7,50',
    };
  }
  return {
    ok: true,
    values: {
      name,
      sku: draft.sku.trim() || null,
      categoryId: draft.categoryId,
      manufacturerId: draft.manufacturerId,
      quantity,
      minQuantity,
      priceCents,
      costCents,
      vatRate,
      noStock: draft.noStock,
      openPrice: draft.openPrice,
      notes: draft.notes.trim() || null,
    },
  };
}

/** A new product carries no empty fields. */
export function toCreate(values: ProductValues): CreateProduct {
  const { sku, notes, ...rest } = values;
  return { ...rest, ...(sku !== null && { sku }), ...(notes !== null && { notes }) };
}

/** What one unit leaves once its cost is paid: in euros and as a share of the price. */
export interface UnitMargin {
  cents: number;
  /** Whole percentage of the price; `null` when the price is 0. */
  percent: number | null;
}

export function unitMargin(priceCents: number, costCents: number): UnitMargin {
  const cents = priceCents - costCents;
  return { cents, percent: priceCents > 0 ? Math.round((cents / priceCents) * 100) : null };
}

/** "3,40 € (57 %)", or just the amount when there is no price to take a percentage of. */
export function marginText(priceCents: number, costCents: number): string {
  const { cents, percent } = unitMargin(priceCents, costCents);
  const amount = formatCents(cents);
  return percent === null ? amount : `${amount} (${percent} %)`;
}

/**
 * What one unit leaves once its cost is paid and its VAT handed over: the retail price without
 * its VAT minus the purchase price (which carries none), in euros and as a share of that net price.
 */
export function netMarginText(priceCents: number, costCents: number, vatRate: number): string {
  const netPrice = Math.round((priceCents * 100) / (100 + vatRate));
  return marginText(netPrice, costCents);
}

/** What is told after adding units to a product (or taking them out, with a negative `change`). */
export function restockedMessage(
  { name, quantity }: Pick<Product, 'name' | 'quantity'>,
  change: number,
): string {
  const units = Math.abs(change);
  const [verb, noun] =
    units === 1
      ? [change > 0 ? 'Añadida' : 'Retirada', 'ud.']
      : [change > 0 ? 'Añadidas' : 'Retiradas', 'uds.'];
  return `${verb} ${formatUnits(units)} ${noun} de «${name}». En stock: ${formatUnits(quantity)}.`;
}
