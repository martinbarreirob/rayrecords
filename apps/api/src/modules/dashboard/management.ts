import {
  DEFAULT_VAT_RATE,
  stockLevel,
  ticketAmountCents,
  ticketSalesCents,
  todayIn,
  vatBreakdown,
  type CategoryMark,
  type ManagementBoard,
  type SalesTotals,
} from '@rayrecords/shared';
import type {
  ManufacturerDoc,
  ProductDoc,
  PurchaseDoc,
  StockCategoryDoc,
  TicketDoc,
} from '../../db/documents';
import { toCategory } from '../stock/category';
import { partOf, tally, type IncomeTally, type Span } from './span';

const TOP_PRODUCTS = 5;
const TOP_STOCK = 6;
const RECENT_TICKETS = 6;
const LOW_STOCK = 8;

const SALES = ['totalCents', 'goodsCents', 'vatCents', 'costCents', 'tickets', 'units'] as const;

/** What the management part of the dashboard is worked out from. */
export interface ManagementSources {
  /** At least those of the period and of the one before it; older ones are ignored. */
  tickets: readonly TicketDoc[];
  products: readonly ProductDoc[];
  /** Those of the period. */
  purchases?: readonly PurchaseDoc[];
  categories?: readonly StockCategoryDoc[];
  manufacturers?: readonly Pick<ManufacturerDoc, '_id' | 'name'>[];
}

const byId = <T extends { _id: { toHexString(): string } }>(docs: readonly T[] = []) =>
  new Map(docs.map((doc) => [doc._id.toHexString(), doc]));

/** Units and money added up by some key of the product sold, the most money first. */
function groupSales() {
  const groups = new Map<string | null, { units: number; totalCents: number }>();
  return {
    add(key: string | null, units: number, cents: number): void {
      const group = groups.get(key) ?? { units: 0, totalCents: 0 };
      group.units += units;
      group.totalCents += cents;
      groups.set(key, group);
    },
    sorted: () => [...groups].sort(([, a], [, b]) => b.totalCents - a.totalCents),
  };
}

/** Units sold minus the units given back in an exchange. */
const unitsOf = (ticket: TicketDoc) =>
  ticket.lines.reduce((sum, line) => sum + line.quantity, 0) -
  (ticket.returns ?? []).reduce((sum, line) => sum + line.quantity, 0);

/**
 * What the units of a line cost the business: the unit cost of the moment of the sale. A ticket
 * made before costs were recorded uses the product's current cost (0 if it was deleted).
 */
function costOf(
  line: Pick<TicketDoc['lines'][number], 'productId' | 'quantity' | 'unitCostCents'>,
  productById: ReadonlyMap<string, ProductDoc>,
): number {
  const unit = line.unitCostCents ?? productById.get(line.productId.toHexString())?.costCents ?? 0;
  return line.quantity * unit;
}

/** The VAT inside a ticket, worked out once per rate like on its receipt (returns take it off). */
function vatOf(ticket: TicketDoc): number {
  return vatBreakdown([
    ...ticket.lines.map((line) => ({
      rate: line.vatRate ?? DEFAULT_VAT_RATE,
      grossCents: line.quantity * line.unitPriceCents,
    })),
    ...(ticket.returns ?? []).map((line) => ({
      rate: line.vatRate ?? DEFAULT_VAT_RATE,
      grossCents: -(line.quantity * line.unitPriceCents),
    })),
  ]).reduce((sum, row) => sum + row.vatCents, 0);
}

/** What one ticket adds to a set of totals. */
function totalsOf(ticket: TicketDoc, productById: ReadonlyMap<string, ProductDoc>): SalesTotals {
  const soldCost = ticket.lines.reduce((sum, line) => sum + costOf(line, productById), 0);
  // A returned unit that went back on the shelf costs nothing after all; a defective one is a loss.
  const restockedCost = (ticket.returns ?? [])
    .filter((line) => line.restock)
    .reduce((sum, line) => sum + costOf(line, productById), 0);
  return {
    // As the till counts it; the VAT and the cost go with the goods, however they were paid.
    totalCents: ticketSalesCents(ticket),
    goodsCents: ticket.totalCents,
    vatCents: vatOf(ticket),
    costCents: soldCost - restockedCost,
    tickets: 1,
    units: unitsOf(ticket),
  };
}

/**
 * What the dashboard shows of the management, and its sales added to the `income` of the business.
 * Pure: the route only fetches.
 */
export function summarizeManagement(
  sources: ManagementSources,
  span: Span,
  timeZone: string,
  income: IncomeTally,
): ManagementBoard {
  const { tickets, products, purchases = [] } = sources;
  const productById = byId(products);
  const categoryById = byId(sources.categories);
  const manufacturerById = byId(sources.manufacturers);
  const markOf = (id: string | null | undefined): CategoryMark | null => {
    const category = id ? categoryById.get(id) : undefined;
    if (!id || !category) return null;
    const { name, icon, color, iconColor } = toCategory(category);
    return { id, name, icon, color, iconColor };
  };
  /** The current category of a product, if both are still there. */
  const categoryOf = (productId: string) =>
    markOf(productById.get(productId)?.categoryId?.toHexString());

  const sales = tally(span, SALES);
  const sold = new Map<string, { name: string; units: number; totalCents: number }>();
  const byCategory = groupSales();
  const byManufacturer = groupSales();

  for (const ticket of tickets) {
    const day = todayIn(timeZone, ticket.createdAt);
    const part = partOf(span, day);
    if (!part) continue;
    const totals = totalsOf(ticket, productById);
    sales.add(day, totals);
    income.add(day, totals);
    if (part === 'previous') continue;
    // What came back in an exchange counts against its product, category and manufacturer.
    const signed = [
      ...ticket.lines.map((line) => ({ line, sign: 1 })),
      ...(ticket.returns ?? []).map((line) => ({ line, sign: -1 })),
    ];
    for (const { line, sign } of signed) {
      const id = line.productId.toHexString();
      const units = sign * line.quantity;
      const cents = units * line.unitPriceCents;
      // The name of the moment of the sale; the last one seen wins if it was renamed.
      const product = sold.get(id) ?? { name: line.name, units: 0, totalCents: 0 };
      product.units += units;
      product.totalCents += cents;
      sold.set(id, product);
      byCategory.add(categoryOf(id)?.id ?? null, units, cents);
      const manufacturerId = productById.get(id)?.manufacturerId?.toHexString() ?? null;
      byManufacturer.add(
        manufacturerId && manufacturerById.has(manufacturerId) ? manufacturerId : null,
        units,
        cents,
      );
    }
  }
  // One given back more than sold in the period is no best seller.
  const best = [...sold]
    .filter(([, product]) => product.units > 0)
    .sort(([, a], [, b]) => b.units - a.units || b.totalCents - a.totalCents);

  const stock = {
    products: products.length,
    units: 0,
    valueCents: 0,
    costValueCents: 0,
    ok: 0,
    low: 0,
    out: 0,
  };
  for (const product of products) {
    const level = stockLevel(product);
    stock.units += product.quantity;
    stock.valueCents += product.quantity * product.priceCents;
    stock.costValueCents += product.quantity * (product.costCents ?? 0);
    // One that does not work with stock never runs out, and one off sale is not missed: they count
    // with those that are fine.
    if (product.inactive) stock.ok += 1;
    else if (level === 'out') stock.out += 1;
    else if (level === 'low') stock.low += 1;
    else stock.ok += 1;
  }

  return {
    totals: sales.totals,
    previous: sales.previous,
    today: sales.today,
    topProducts: best
      .slice(0, TOP_PRODUCTS)
      .map(([productId, product]) => ({ productId, ...product, category: categoryOf(productId) })),
    categories: byCategory.sorted().map(([id, group]) => ({ category: markOf(id), ...group })),
    manufacturers: byManufacturer.sorted().map(([id, group]) => ({
      manufacturer: id ? { id, name: manufacturerById.get(id)!.name } : null,
      ...group,
    })),
    purchases: {
      count: purchases.length,
      units: purchases.reduce(
        (sum, purchase) => sum + purchase.lines.reduce((units, line) => units + line.quantity, 0),
        0,
      ),
      totalCents: purchases.reduce((sum, purchase) => sum + purchase.totalCents, 0),
    },
    lowStock: products
      .filter((product) => !product.inactive && ['out', 'low'].includes(stockLevel(product)))
      .sort((a, b) => a.quantity - b.quantity || a.name.localeCompare(b.name, 'es'))
      .slice(0, LOW_STOCK)
      .map((product) => ({
        id: product._id.toHexString(),
        name: product.name,
        quantity: product.quantity,
        minQuantity: product.minQuantity,
      })),
    stock,
    // A product deleted since, or that does not work with stock, has none to show.
    topStock: best
      .flatMap(([id, { units }]) => {
        const product = productById.get(id);
        return product && !product.noStock ? [{ product, units }] : [];
      })
      .slice(0, TOP_STOCK)
      .map(({ product, units }) => ({
        id: product._id.toHexString(),
        name: product.name,
        units,
        quantity: product.quantity,
        minQuantity: product.minQuantity,
      })),
    recentTickets: [...tickets]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.number - a.number)
      .slice(0, RECENT_TICKETS)
      .map((ticket) => ({
        id: ticket._id.toHexString(),
        number: ticket.number,
        createdAt: ticket.createdAt.toISOString(),
        totalCents: ticketAmountCents(ticket),
        units: unitsOf(ticket),
      })),
  };
}
