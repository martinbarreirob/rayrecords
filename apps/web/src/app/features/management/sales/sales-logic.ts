import {
  unitsOnSale,
  type Product,
  type ProductSales,
  type StockCategory,
} from '@rayrecords/shared';
import type { CategoryLook } from '../../categories/category-badge';
import { NO_CATEGORY, type CategoryFilter } from '../stock/stock-logic';
import { byName } from '../../../core/text';

/**
 * What the cart remembers: which product and how many. Name, price and stock come from the stock,
 * except the price of a product whose price the till asks for.
 */
export interface CartLine {
  productId: string;
  quantity: number;
  /** Only on a product with an open price: the one typed for this sale. */
  unitPriceCents?: number;
}

/** A cart line ready to show. */
export interface CartRow extends CartLine {
  name: string;
  unitPriceCents: number;
  totalCents: number;
  /** Units in stock (or the most a line takes, without stock): the quantity cannot go above it. */
  max: number;
  /** The till asked for its price, and it can be typed again. */
  openPrice: boolean;
}

/** Size of a product card in the bento grid: the best sellers get the wide one. */
export type TileSize = 'wide' | 'normal';

export interface Tile {
  product: Product;
  /** Units sold over every ticket. */
  units: number;
  size: TileSize;
}

export interface CategoryTab {
  id: CategoryFilter;
  label: string;
  /** The category behind the tab, for its badge; "Todas" and "Sin categoría" have none. */
  category?: StockCategory;
  /** The badge of the "Todas" tab, which the user can restyle. */
  look?: CategoryLook;
}

/** How many of the best sellers on screen get the wide card. */
const WIDE_TILES = 5;

export function unitsByProduct(sales: readonly ProductSales[]): Map<string, number> {
  return new Map(sales.map((row) => [row.productId, row.units]));
}

export function inCategory(product: Product, category: CategoryFilter): boolean {
  if (category === 'all') return true;
  if (category === 'none') return product.categoryId === null;
  return product.categoryId === category;
}

/** With this many products or fewer, the cards grow to the width of three columns. */
export const FEW_TILES = 2;

/**
 * Cards of a category, best sellers first (then by name). The ranking is within what is on
 * screen, so every category has its own large cards; a product never sold stays small.
 */
export function bentoTiles(
  products: readonly Product[],
  units: ReadonlyMap<string, number>,
  category: CategoryFilter,
): Tile[] {
  return products
    .filter((product) => inCategory(product, category))
    .map((product) => ({ product, units: units.get(product.id) ?? 0 }))
    .sort((a, b) => b.units - a.units || byName(a.product, b.product))
    .map(({ product, units: sold }, index) => ({
      product,
      units: sold,
      size: sold > 0 && index < WIDE_TILES ? 'wide' : 'normal',
    }));
}

/** "Todas", then the user's categories, then "Sin categoría" when some product has none. */
export function categoryTabs(
  categories: readonly StockCategory[],
  products: readonly Product[],
  allLook?: CategoryLook,
): CategoryTab[] {
  const tabs: CategoryTab[] = [
    { id: 'all', label: 'Todas', ...(allLook && { look: allLook }) },
    ...categories.map((category) => ({ id: category.id, label: category.name, category })),
  ];
  if (categories.length && products.some((product) => product.categoryId === null)) {
    tabs.push({ id: 'none', label: NO_CATEGORY });
  }
  return tabs;
}

/** The tab before or after the current one; the arrows go round at both ends. */
export function stepCategory(
  tabs: readonly CategoryTab[],
  current: CategoryFilter,
  delta: 1 | -1,
): CategoryFilter {
  if (!tabs.length) return 'all';
  const index = Math.max(
    0,
    tabs.findIndex((tab) => tab.id === current),
  );
  return tabs[(index + delta + tabs.length) % tabs.length]!.id;
}

/** Units of a product already in the cart. */
export function quantityInCart(lines: readonly CartLine[], productId: string): number {
  return lines.find((line) => line.productId === productId)?.quantity ?? 0;
}

/**
 * Adds units of a product, never going over its stock. A sold-out product is not added. One with an
 * open price comes with it the first time; later units go at the same one, since a ticket holds a
 * product at a single price.
 */
export function addToCart(
  lines: readonly CartLine[],
  product: Product,
  amount = 1,
  unitPriceCents?: number,
): CartLine[] {
  const current = quantityInCart(lines, product.id);
  const quantity = Math.min(current + amount, unitsOnSale(product));
  if (quantity <= 0 || quantity === current) return [...lines];
  return current
    ? lines.map((line) => (line.productId === product.id ? { ...line, quantity } : line))
    : [
        ...lines,
        {
          productId: product.id,
          quantity,
          ...(unitPriceCents !== undefined && { unitPriceCents }),
        },
      ];
}

/** Sets the price typed for a line of a product with an open price. */
export function setLinePrice(
  lines: readonly CartLine[],
  productId: string,
  unitPriceCents: number,
): CartLine[] {
  return lines.map((line) => (line.productId === productId ? { ...line, unitPriceCents } : line));
}

/** Sets the units of a line, between 1 and the stock. Use `removeLine` to take it out. */
export function setQuantity(
  lines: readonly CartLine[],
  productId: string,
  quantity: number,
  max: number,
): CartLine[] {
  const clamped = Math.max(1, Math.min(Math.trunc(quantity) || 1, max));
  return lines.map((line) =>
    line.productId === productId ? { ...line, quantity: clamped } : line,
  );
}

export function removeLine(lines: readonly CartLine[], productId: string): CartLine[] {
  return lines.filter((line) => line.productId !== productId);
}

/**
 * Cart lines against the current stock: a product deleted, sold out or off sale drops out and a
 * quantity above what is left is lowered, so the cart on screen can always be sold.
 */
export function cartRows(lines: readonly CartLine[], products: readonly Product[]): CartRow[] {
  const byId = new Map(products.map((product) => [product.id, product]));
  return lines.flatMap((line) => {
    const product = byId.get(line.productId);
    const max = product ? unitsOnSale(product) : 0;
    if (!product || max === 0) return [];
    const quantity = Math.min(line.quantity, max);
    const openPrice = !!product.openPrice;
    const unitPriceCents = (openPrice && line.unitPriceCents) || product.priceCents;
    return [
      {
        productId: product.id,
        quantity,
        name: product.name,
        unitPriceCents,
        totalCents: quantity * unitPriceCents,
        max,
        openPrice,
      },
    ];
  });
}

export function cartTotal(rows: readonly CartRow[]): { units: number; totalCents: number } {
  return rows.reduce(
    (total, row) => ({
      units: total.units + row.quantity,
      totalCents: total.totalCents + row.totalCents,
    }),
    { units: 0, totalCents: 0 },
  );
}

/**
 * The stock as an exchange or a rectification sees it: the units given back that go back on the
 * shelf can be sold again in the same ticket (the server nets them), so «Otro igual» works even
 * with none left. Without such returns, the stock as it is.
 */
export function stockWithReturns(
  products: Product[],
  returns: readonly { productId: string; quantity: number; restock: boolean }[],
): Product[] {
  const back = new Map<string, number>();
  for (const ret of returns) {
    if (ret.restock) back.set(ret.productId, (back.get(ret.productId) ?? 0) + ret.quantity);
  }
  if (!back.size) return products;
  return products.map((product) => {
    const units = back.get(product.id);
    return units ? { ...product, quantity: product.quantity + units } : product;
  });
}

/** A product as if it were on sale. */
export function backOnSale(product: Product): Product {
  return product.inactive ? { ...product, inactive: false } : product;
}

/**
 * The cart's rows with the prices a rectification corrects: a row with a price of its own is
 * charged at it. Without any, the rows as they are.
 */
export function pricedRows(rows: CartRow[], prices: Readonly<Record<string, number>>): CartRow[] {
  if (!Object.keys(prices).length) return rows;
  return rows.map((row) => {
    const unitPriceCents = prices[row.productId];
    return unitPriceCents === undefined
      ? row
      : { ...row, unitPriceCents, totalCents: row.quantity * unitPriceCents };
  });
}
