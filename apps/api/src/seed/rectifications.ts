import { RECTIFICATION_SERIES } from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import type { CashCloseDoc, ProductDoc, TicketDoc } from '../db/documents';
import { seedNumber } from './stock';

/**
 * The rectifying invoices of the demo, made today after the last close so the open till has them:
 * one charges an item that was not rung (cash), one refunds a unit charged by mistake (cash, so
 * the drawer expects less) and one corrects a ticket an older close already took in (refunded by
 * card, a price rung too high). Nothing is random: they follow from the tickets.
 */
export function buildRectifications(
  tickets: TicketDoc[],
  products: ProductDoc[],
  closes: readonly CashCloseDoc[],
  now: Date,
): TicketDoc[] {
  const open = tickets.filter((ticket) => ticket.cashClose === undefined);
  const firstClosed = tickets.filter((ticket) => ticket.cashClose === 1);
  const since = closes.at(-1)?.createdAt ?? null;
  const rectifications: TicketDoc[] = [];

  /** A moment after the original and the last close, a few minutes apart, never after now. */
  const momentAfter = (original: TicketDoc, step: number): Date => {
    const from = Math.max(original.createdAt.getTime(), since?.getTime() ?? 0);
    return new Date(Math.min(now.getTime(), from + (step + 1) * 7 * 60_000));
  };

  const add = (
    original: TicketDoc | undefined,
    change: (original: TicketDoc) => Pick<TicketDoc, 'lines' | 'returns'> | null,
    payment: TicketDoc['payment'],
  ) => {
    if (!original) return;
    const made = change(original);
    if (!made) return;
    const returns = made.returns ?? [];
    const totalCents =
      made.lines.reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0) -
      returns.reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0);
    const createdAt = momentAfter(original, rectifications.length);
    const doc: TicketDoc = {
      _id: new ObjectId(),
      number: seedNumber(rectifications, createdAt),
      series: RECTIFICATION_SERIES,
      lines: made.lines,
      totalCents,
      returns,
      rectifies: {
        ticketId: original._id,
        number: original.number,
        createdAt: original.createdAt,
      },
      ...(original.customer && { customer: original.customer }),
      ...(totalCents !== 0 && { payment }),
      createdAt,
    };
    // What came off the original counts as given back on it, and it lists its rectification.
    for (const ret of returns) {
      const line = original.lines.find((l) => l.productId.equals(ret.productId))!;
      line.returnedQuantity = (line.returnedQuantity ?? 0) + ret.quantity;
      const product = products.find((p) => p._id.equals(ret.productId));
      if (product && ret.restock) product.quantity += ret.quantity;
    }
    for (const line of made.lines) {
      const product = products.find((p) => p._id.equals(line.productId))!;
      product.quantity -= line.quantity;
    }
    original.rectifiedBy = [
      ...(original.rectifiedBy ?? []),
      { ticketId: doc._id, number: doc.number, series: RECTIFICATION_SERIES },
    ];
    rectifications.push(doc);
  };

  // An item that was not rung: one more unit of something still on the shelf, charged in cash.
  add(
    open[3],
    () => {
      const product = products.find((p) => p.quantity > 0);
      if (!product) return null;
      return {
        lines: [
          {
            productId: product._id,
            name: product.name,
            ...(product.sku !== undefined && { sku: product.sku }),
            quantity: 1,
            unitPriceCents: product.priceCents,
            unitCostCents: product.costCents ?? 0,
            ...(product.vatRate !== undefined && { vatRate: product.vatRate }),
          },
        ],
        returns: [],
      };
    },
    'cash',
  );

  // A unit charged by mistake: taken off and given back in cash, back on the shelf.
  add(
    open[10],
    (original) => {
      const { returnedQuantity: _returned, ...line } = original.lines[0]!;
      return { lines: [], returns: [{ ...line, quantity: 1, restock: true }] };
    },
    'cash',
  );

  // A price rung too high on a ticket an older close took in: off at what was charged, on again
  // a fifth lower, and the difference back to the card.
  add(
    firstClosed[2],
    (original) => {
      const { returnedQuantity: _returned, ...line } = original.lines[0]!;
      const unitPriceCents = Math.round((line.unitPriceCents * 0.8) / 10) * 10;
      return {
        lines: [{ ...line, quantity: 1, unitPriceCents }],
        returns: [{ ...line, quantity: 1, restock: true }],
      };
    },
    'card',
  );

  return rectifications;
}
