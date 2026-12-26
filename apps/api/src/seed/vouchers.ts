import { DAY_MS, DEFAULT_VOUCHER_DAYS, expiryAfter, type StockCategory } from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import type { ProductDoc, StockCategoryDoc, TicketDoc, VoucherDoc } from '../db/documents';
import { newCode } from '../modules/sales/codes';
import { linesCents } from '../modules/sales/routes';
import { categoryNameKey } from '../modules/stock/routes';
import { seedNumber, ticketLine, type SeededStock } from './stock';

/** What the shop sells without a stock: one at a fixed price and two whose price the till asks. */
const SERVICES_LOOK: Pick<StockCategory, 'icon' | 'color' | 'iconColor'> = {
  icon: 'needle-thread',
  color: '#e0e7ff',
  iconColor: '#4338ca',
};
const SERVICES: Pick<ProductDoc, 'name' | 'sku' | 'priceCents' | 'openPrice' | 'notes'>[] = [
  { name: 'Envío a domicilio', sku: 'SER-ENV', priceCents: 495 },
  {
    name: 'Arreglo a medida',
    sku: 'SER-ARR',
    priceCents: 1200,
    openPrice: true,
    notes: 'El precio se pone al cobrar; 12 € es solo el sugerido.',
  },
  { name: 'Grabado personalizado', sku: 'SER-GRA', priceCents: 0, openPrice: true },
];

/** One sale in this many is a gift, with a code to exchange it without showing the price. */
const GIFT_EVERY = 14;

/** How far from the last sale of the month the older tickets of the stories are looked for. */
const SOLD_BEFORE = 60;
const EXCHANGED_BEFORE = 45;

/** How many tickets are added after the last sale, to spread them until now. */
const ADDED_TICKETS = 6;

const euros = (amount: number) => amount * 100;

/**
 * What a till does besides selling from the shelf, so the demo has each case to show: gift
 * vouchers (one just sold and whole, one sold weeks ago and partly spent), an exchange that left a
 * voucher, a compensation voucher, services with no stock and with an open price, gift tickets and
 * a voided ticket. It adds its tickets after the last sale (still open in the till) and changes
 * `stock` as those sales would. Call it before the closes, which add the tickets up.
 */
export function buildVouchers(stock: SeededStock, now: Date): VoucherDoc[] {
  const { tickets, products, categories } = stock;
  const vouchers: VoucherDoc[] = [];
  const sales = [...tickets];

  const services: StockCategoryDoc = {
    _id: new ObjectId(),
    name: 'Servicios',
    ...SERVICES_LOOK,
    nameKey: categoryNameKey('Servicios'),
    createdAt: now,
  };
  categories.push(services);
  for (const service of SERVICES) {
    products.push({
      _id: new ObjectId(),
      ...service,
      categoryId: services._id,
      manufacturerId: null,
      quantity: 0,
      minQuantity: 0,
      costCents: 0,
      vatRate: 21,
      noStock: true,
      createdAt: now,
      updatedAt: now,
    });
  }

  sales.forEach((ticket, index) => {
    if (index % GIFT_EVERY === GIFT_EVERY - 1) ticket.giftCode = newCode('RG');
  });

  /** The voucher of a ticket, as the ticket keeps it; its own document goes to `vouchers`. */
  const issue = (ticket: TicketDoc, amountCents: number, gift: boolean) => {
    const issued = {
      code: newCode('VL'),
      amountCents,
      expiresAt: expiryAfter(ticket.createdAt, DEFAULT_VOUCHER_DAYS),
    };
    const doc: VoucherDoc = {
      _id: new ObjectId(),
      ...issued,
      balanceCents: amountCents,
      issuedBy: { ticketId: ticket._id, number: ticket.number },
      ...(gift && { gift: true as const }),
      redemptions: [],
      createdAt: ticket.createdAt,
    };
    vouchers.push(doc);
    return { issued, doc };
  };

  /** A line of a product, taken off the shelf unless it has no stock. */
  const line = (sku: string, unitPriceCents?: number): TicketDoc['lines'][number] => {
    const product = products.find((each) => each.sku === sku)!;
    if (!product.noStock) product.quantity -= 1;
    return { ...ticketLine(product, 1), ...(unitPriceCents !== undefined && { unitPriceCents }) };
  };

  const last = sales.at(-1)!.createdAt.getTime();
  /** The next ticket of today, between the last sale and now. */
  const add = (ticket: Partial<TicketDoc>): TicketDoc => {
    const step = (tickets.length - sales.length + 1) / (ADDED_TICKETS + 1);
    const createdAt = new Date(last + Math.floor((now.getTime() - last) * step));
    const lines = ticket.lines ?? [];
    const doc: TicketDoc = {
      _id: new ObjectId(),
      number: seedNumber(tickets, createdAt),
      lines,
      totalCents: linesCents(lines) - linesCents(ticket.returns ?? []),
      ...ticket,
      createdAt,
    };
    tickets.push(doc);
    return doc;
  };

  // Weeks ago someone took a gift voucher along with their shopping…
  const sold = sales.slice(-SOLD_BEFORE).find((ticket) => !ticket.customer)!;
  const spent = issue(sold, euros(30), true);
  sold.giftVouchers = [spent.issued];

  // …another leaves today, paid by card and with nothing else on the ticket…
  const alone = add({ payment: 'card' });
  alone.giftVouchers = [issue(alone, euros(50), true).issued];

  // …and the first one comes back to pay for a purse and a scrunchie, with something left on it.
  const paid = add({ lines: [line('BOL-006'), line('ACC-008')] });
  spent.doc.balanceCents -= paid.totalCents;
  spent.doc.redemptions.push({
    ticketId: paid._id,
    number: paid.number,
    amountCents: paid.totalCents,
    createdAt: paid.createdAt,
  });
  paid.voucherPaid = {
    code: spent.doc.code,
    amountCents: paid.totalCents,
    balanceCents: spent.doc.balanceCents,
    gift: true,
  };

  // Something given back for a cheaper one: the difference is left in a voucher.
  const exchanged = sales
    .slice(-EXCHANGED_BEFORE)
    .find(
      (ticket) =>
        !ticket.customer &&
        ticket !== sold &&
        ticket.lines.some((each) => each.unitPriceCents >= euros(20)),
    )!;
  const back = exchanged.lines.find((each) => each.unitPriceCents >= euros(20))!;
  const { returnedQuantity: _returned, ...given } = back;
  const exchange = add({
    lines: [line('ACC-009')],
    returns: [{ ...given, quantity: 1, restock: true }],
    exchangeOf: { ticketId: exchanged._id, number: exchanged.number },
  });
  back.returnedQuantity = 1;
  products.find((product) => product._id.equals(back.productId))!.quantity += 1;
  exchange.voucherIssued = issue(exchange, -exchange.totalCents, false).issued;

  // A bag engraved and sent home: goods and services on one ticket, paid in cash with change.
  add({
    lines: [line('BOL-002'), line('SER-GRA', 850), line('SER-ENV')],
    payment: 'cash',
    cashGivenCents: euros(50),
  });

  add({ lines: [line('JOY-001')], payment: 'card', giftCode: newCode('RG') });

  // A test at the till, voided: it counts nowhere and the unit goes back to the shelf.
  const test = add({ lines: [line('ACC-009')], payment: 'cash', voidReason: 'test' });
  test.voidedAt = new Date(Math.min(now.getTime(), test.createdAt.getTime() + 60_000));
  products.find((product) => product.sku === 'ACC-009')!.quantity += 1;

  // Given by hand to a customer, with no ticket behind it.
  const compensatedAt = new Date(now.getTime() - 4 * DAY_MS);
  vouchers.push({
    _id: new ObjectId(),
    code: newCode('VL'),
    amountCents: euros(10),
    balanceCents: euros(10),
    expiresAt: expiryAfter(compensatedAt, DEFAULT_VOUCHER_DAYS),
    issuedBy: null,
    compensation: { reason: 'Retraso en un encargo' },
    redemptions: [],
    createdAt: compensatedAt,
  });

  return vouchers;
}
