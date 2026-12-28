import {
  DEFAULT_VAT_RATE,
  addDays,
  stockLevel,
  ticketAmountCents,
  ticketSalesCents,
  todayIn,
  vatBreakdown,
  type Dashboard,
  type SalesTotals,
} from '@rayrecords/shared';
import type { ProductDoc, PurchaseDoc, TicketDoc } from '../../db/documents';

const TOP_PRODUCTS = 5;
const TOP_STOCK = 6;
const RECENT_TICKETS = 6;
const LOW_STOCK = 8;

const empty = (): SalesTotals => ({
  totalCents: 0,
  goodsCents: 0,
  vatCents: 0,
  costCents: 0,
  tickets: 0,
  units: 0,
});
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

function add(totals: SalesTotals, part: SalesTotals): void {
  totals.totalCents += part.totalCents;
  totals.goodsCents += part.goodsCents;
  totals.vatCents += part.vatCents;
  totals.costCents += part.costCents;
  totals.tickets += part.tickets;
  totals.units += part.units;
}

/**
 * The dashboard, from the tickets and the products. Pure: the route only fetches. `tickets` must
 * hold at least the period and the same span before it (older ones are ignored), newest first
 * or in any order; `purchases` are the ones of the period.
 */
export function summarize(
  tickets: readonly TicketDoc[],
  products: readonly ProductDoc[],
  days: number,
  timeZone: string,
  now: Date = new Date(),
  purchases: readonly PurchaseDoc[] = [],
): Dashboard {
  const to = todayIn(timeZone, now);
  const from = addDays(to, -(days - 1));
  const previousFrom = addDays(from, -days);

  const productById = new Map(products.map((product) => [product._id.toHexString(), product]));
  const byDay = new Map<string, SalesTotals>();
  for (let offset = 0; offset < days; offset++) byDay.set(addDays(from, offset), empty());
  const totals = empty();
  const previous = empty();

  const sold = new Map<string, { name: string; units: number; totalCents: number }>();
  const byCategory = new Map<string | null, { units: number; totalCents: number }>();
  const byManufacturer = new Map<string | null, { units: number; totalCents: number }>();

  for (const ticket of tickets) {
    const day = todayIn(timeZone, ticket.createdAt);
    if (day > to || day < previousFrom) continue;
    const part = totalsOf(ticket, productById);
    if (day < from) {
      add(previous, part);
      continue;
    }
    add(totals, part);
    add(byDay.get(day)!, part);
    // What came back in an exchange counts against its product, category and manufacturer.
    const signed = [
      ...ticket.lines.map((line) => ({ line, sign: 1 })),
      ...(ticket.returns ?? []).map((line) => ({ line, sign: -1 })),
    ];
    for (const { line, sign } of signed) {
      const id = line.productId.toHexString();
      const units = sign * line.quantity;
      const cents = sign * line.quantity * line.unitPriceCents;
      // The name of the moment of the sale; the last one seen wins if it was renamed.
      const product = sold.get(id) ?? { name: line.name, units: 0, totalCents: 0 };
      product.units += units;
      product.totalCents += cents;
      sold.set(id, product);

      // A product deleted since has no category any more.
      const categoryId = productById.get(id)?.categoryId?.toHexString() ?? null;
      const category = byCategory.get(categoryId) ?? { units: 0, totalCents: 0 };
      category.units += units;
      category.totalCents += cents;
      byCategory.set(categoryId, category);

      const manufacturerId = productById.get(id)?.manufacturerId?.toHexString() ?? null;
      const manufacturer = byManufacturer.get(manufacturerId) ?? { units: 0, totalCents: 0 };
      manufacturer.units += units;
      manufacturer.totalCents += cents;
      byManufacturer.set(manufacturerId, manufacturer);
    }
  }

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
    from,
    to,
    days: [...byDay].map(([date, day]) => ({ date, ...day })),
    totals,
    previous,
    today: byDay.get(to)!,
    // One given back more than sold in the period is no best seller.
    topProducts: [...sold]
      .filter(([, product]) => product.units > 0)
      .map(([productId, product]) => ({
        productId,
        ...product,
        categoryId: productById.get(productId)?.categoryId?.toHexString() ?? null,
      }))
      .sort((a, b) => b.units - a.units || b.totalCents - a.totalCents)
      .slice(0, TOP_PRODUCTS),
    categories: [...byCategory]
      .map(([categoryId, category]) => ({ categoryId, ...category }))
      .sort((a, b) => b.totalCents - a.totalCents),
    manufacturers: [...byManufacturer]
      .map(([manufacturerId, manufacturer]) => ({ manufacturerId, ...manufacturer }))
      .sort((a, b) => b.totalCents - a.totalCents),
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
    topStock: [...sold]
      .flatMap(([id, item]) => {
        const product = productById.get(id);
        return product && !product.noStock && item.units > 0
          ? [{ product, units: item.units, totalCents: item.totalCents }]
          : [];
      })
      .sort((a, b) => b.units - a.units || b.totalCents - a.totalCents)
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
