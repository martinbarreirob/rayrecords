import {
  CreateTicketSchema,
  DEFAULT_VOUCHER_DAYS,
  DEFAULT_VAT_RATE,
  DateOnlySchema,
  ObjectIdString,
  ProductSalesSchema,
  RECTIFICATION_SERIES,
  TICKET_SERIES,
  TICKET_STATES,
  TicketSchema,
  UpdateTicketSchema,
  VoidTicketSchema,
  expiryAfter,
  giftVouchersCents,
  nextNumber,
  numberingYear,
  ticketDueCents,
  ticketPayment,
  normalizeCode,
  rectifyBlock,
  unitsLeft,
  voucherState,
  voidBlock,
  type CreateTicket,
  type PaymentMethod,
  type Ticket,
  type UpdateTicket,
} from '@rayrecords/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ObjectId, type Filter } from 'mongodb';
import { z } from 'zod';
import type { Collections } from '../../db/client';
import type { ProductDoc, TicketDoc, TicketRefDoc, VoucherDoc } from '../../db/documents';
import { ApiError } from '../../http/errors';
import { RETRY_ATTEMPTS, dayRange, insertNumbered, isDuplicateKey } from '../../http/mongo';
import { assertChargeable, linkTicket, unlinkTicket } from '../appointments/agenda';
import { hasSection, serviceForbidden } from '../auth/access';
import { hasUnits, movedQuantity } from '../stock/units';
import { newCode } from './codes';
import { TICKET_STATE_FILTERS, VOIDABLE, seriesFilter, yearSeriesFilter } from './ticket-filters';

const newGiftCode = () => newCode('RG');

type ReturnDoc = NonNullable<TicketDoc['returns']>[number];
type LineDoc = TicketDoc['lines'][number];
/** Units of a product: a line of a ticket, or of what an exchange gives back. */
type Units = Pick<LineDoc, 'productId' | 'quantity'>;
/** Units with the product's name, for the message when the stock falls short. */
type NamedUnits = Units & Pick<LineDoc, 'name'>;

/** Another ticket, by id and number (and series), as the API gives it. */
function ref(doc: TicketRefDoc): { ticketId: string; number: number; series?: 'R' } {
  return {
    ticketId: doc.ticketId.toHexString(),
    number: doc.number,
    ...(doc.series && { series: doc.series }),
  };
}

/** A ticket as another one names it. */
function refOf(doc: Pick<TicketDoc, '_id' | 'number' | 'series'>): TicketRefDoc {
  return { ticketId: doc._id, number: doc.number, ...(doc.series && { series: doc.series }) };
}

export function toTicket(doc: TicketDoc): Ticket {
  return {
    id: doc._id.toHexString(),
    number: doc.number,
    ...(doc.series && { series: doc.series }),
    lines: doc.lines.map((line) => ({ ...line, productId: line.productId.toHexString() })),
    totalCents: doc.totalCents,
    ...(doc.returns && {
      returns: doc.returns.map((line) => ({ ...line, productId: line.productId.toHexString() })),
    }),
    ...(doc.exchangeOf && { exchangeOf: ref(doc.exchangeOf) }),
    ...(doc.rectifies && {
      rectifies: { ...ref(doc.rectifies), createdAt: doc.rectifies.createdAt.toISOString() },
    }),
    ...(doc.rectifiedBy?.length && { rectifiedBy: doc.rectifiedBy.map(ref) }),
    ...(doc.customer && { customer: doc.customer }),
    ...(doc.giftCode && { giftCode: doc.giftCode }),
    ...(doc.voucherIssued && {
      voucherIssued: {
        ...doc.voucherIssued,
        expiresAt: doc.voucherIssued.expiresAt?.toISOString() ?? null,
      },
    }),
    ...(doc.giftVouchers?.length && {
      giftVouchers: doc.giftVouchers.map((voucher) => ({
        ...voucher,
        expiresAt: voucher.expiresAt?.toISOString() ?? null,
      })),
    }),
    ...(doc.voucherPaid && { voucherPaid: doc.voucherPaid }),
    ...(doc.payment && { payment: doc.payment }),
    ...(doc.cashGivenCents !== undefined && { cashGivenCents: doc.cashGivenCents }),
    ...(doc.cashClose !== undefined && { cashClose: doc.cashClose }),
    ...(doc.voidedAt && { voidedAt: doc.voidedAt.toISOString() }),
    ...(doc.voidReason && { voidReason: doc.voidReason }),
    ...(doc.voidNote && { voidNote: doc.voidNote }),
    createdAt: doc.createdAt.toISOString(),
  };
}

/**
 * Puts units back on the shelf, in one write. With `now` the products count as updated (a void, a
 * restock); undoing a take that just failed leaves them as they were.
 */
async function addUnits(c: Collections, lines: readonly Units[], now?: Date): Promise<void> {
  if (!lines.length) return;
  await c.products.bulkWrite(
    lines.map((line) => ({
      updateOne: {
        filter: { _id: line.productId },
        update: [
          { $set: { quantity: movedQuantity(line.quantity), ...(now && { updatedAt: now }) } },
        ],
      },
    })),
  );
}

/**
 * Takes the units of each line out of the stock, each only while the product still has enough, so
 * two sales cannot take the same unit; one that does not work with stock always has. If one line fails, the ones already taken are put back (a
 * standalone Mongo has no transactions) and that line is the answer; `null` when all were taken.
 */
async function takeUnits<T extends Units>(
  c: Collections,
  lines: readonly T[],
  now: Date,
): Promise<T | null> {
  const taken: T[] = [];
  for (const line of lines) {
    const { matchedCount } = await c.products.updateOne(
      { _id: line.productId, ...hasUnits(line.quantity) },
      [{ $set: { quantity: movedQuantity(-line.quantity), updatedAt: now } }],
    );
    if (!matchedCount) {
      await addUnits(c, taken);
      return line;
    }
    taken.push(line);
  }
  return null;
}

/**
 * What a sale does to the stock once units leave (`out`) and others come back (`back`), product by
 * product: what is left to take and what is left to put back. A product that comes back as it
 * leaves (a price corrected by a rectification, the same item swapped) is not touched, so the last
 * unit on the shelf does not stop it.
 */
function netUnits(
  out: readonly NamedUnits[],
  back: readonly NamedUnits[],
): { take: NamedUnits[]; put: NamedUnits[] } {
  const net = new Map<string, NamedUnits>();
  const add = (line: NamedUnits, sign: number) => {
    const key = line.productId.toHexString();
    const had = net.get(key);
    net.set(key, {
      productId: line.productId,
      name: line.name,
      quantity: (had?.quantity ?? 0) + sign * line.quantity,
    });
  };
  for (const line of out) add(line, 1);
  for (const line of back) add(line, -1);
  const units = [...net.values()];
  return {
    take: units.filter((line) => line.quantity > 0),
    put: units
      .filter((line) => line.quantity < 0)
      .map((line) => ({ ...line, quantity: -line.quantity })),
  };
}

/**
 * Charges again the voucher a ticket was paid with, its redemption back in place, only while the
 * voucher still has the amount and was not voided. False when it was not charged (true when no voucher paid for the
 * ticket).
 */
async function chargeVoucher(c: Collections, doc: TicketDoc): Promise<boolean> {
  const paid = doc.voucherPaid;
  if (!paid) return true;
  const { matchedCount } = await c.vouchers.updateOne(
    { code: paid.code, balanceCents: { $gte: paid.amountCents }, voidedAt: { $exists: false } },
    {
      $inc: { balanceCents: -paid.amountCents },
      $push: {
        redemptions: {
          ...refOf(doc),
          amountCents: paid.amountCents,
          createdAt: doc.createdAt,
        },
      },
    },
  );
  return matchedCount > 0;
}

/** Undoes `chargeVoucher`: the voucher a ticket was paid with gets that amount back. */
async function refundVoucher(c: Collections, doc: TicketDoc): Promise<void> {
  const paid = doc.voucherPaid;
  if (!paid) return;
  await c.vouchers.updateOne(
    { code: paid.code },
    { $inc: { balanceCents: paid.amountCents }, $pull: { redemptions: { ticketId: doc._id } } },
  );
}

/**
 * Voids the gift vouchers sold with a ticket, all or none, each only while nothing of it was spent.
 * One already voided on its own is left as it is. The code of the one that could not be, or `null`
 * when all were.
 */
async function voidGiftVouchers(c: Collections, doc: TicketDoc, now: Date): Promise<string | null> {
  for (const { code, amountCents } of doc.giftVouchers ?? []) {
    const { matchedCount } = await c.vouchers.updateOne(
      { code, balanceCents: amountCents, voidedAt: { $exists: false } },
      { $set: { voidedAt: now } },
    );
    if (matchedCount) continue;
    if (await c.vouchers.countDocuments({ code, voidedAt: { $exists: true } })) continue;
    await restoreGiftVouchers(c, doc, now);
    return code;
  }
  return null;
}

/** Undoes `voidGiftVouchers`: those voided with the ticket, at `voidedAt`, can be spent again. */
async function restoreGiftVouchers(c: Collections, doc: TicketDoc, voidedAt: Date): Promise<void> {
  if (!doc.giftVouchers?.length) return;
  await c.vouchers.updateMany(
    { code: { $in: doc.giftVouchers.map(({ code }) => code) }, voidedAt },
    { $unset: { voidedAt: '' } },
  );
}

/** Takes the units given back off the lines of the ticket they came from (undoing the marks). */
async function unmarkReturns(
  c: Collections,
  ticketId: ObjectId,
  returns: readonly Units[],
): Promise<void> {
  await Promise.all(
    returns.map(({ productId, quantity }) =>
      c.tickets.updateOne(
        { _id: ticketId, 'lines.productId': productId },
        { $inc: { 'lines.$.returnedQuantity': -quantity } },
      ),
    ),
  );
}

/** The lines of a sale, one per product with the quantities of the cart added up. */
function saleLines(
  wanted: ReadonlyMap<string, Wanted>,
  products: readonly ProductDoc[],
): LineDoc[] {
  const byId = new Map(products.map((product) => [product._id.toHexString(), product]));
  return [...wanted].map(([id, { quantity, unitPriceCents }]) => {
    const product = byId.get(id)!;
    return {
      productId: product._id,
      name: product.name,
      ...(product.sku !== undefined && { sku: product.sku }),
      quantity,
      // Typed at the till: an open price, or one a rectification corrects (`checkPrices`).
      unitPriceCents: unitPriceCents ?? product.priceCents,
      unitCostCents: product.costCents ?? 0,
      vatRate: product.vatRate ?? DEFAULT_VAT_RATE,
    };
  });
}

/**
 * A product with an open price must come with the one the till asked for; any other sells at its own,
 * which only a rectification can correct.
 */
function checkPrices(
  wanted: ReadonlyMap<string, Wanted>,
  products: readonly ProductDoc[],
  kind: Kind,
): void {
  for (const product of products) {
    const typed = wanted.get(product._id.toHexString())!.unitPriceCents !== undefined;
    if (product.openPrice && !typed) {
      throw new ApiError(400, 'validation_error', `Falta el precio de «${product.name}»`);
    }
    if (typed && !product.openPrice && kind !== 'rectification') {
      throw new ApiError(
        400,
        'validation_error',
        `«${product.name}» tiene un precio fijo: solo una rectificación puede cambiarlo`,
      );
    }
  }
}

/** A product off sale can only be on a rectification, which corrects what was sold already. */
function checkOnSale(products: readonly ProductDoc[], kind: Kind): void {
  const off = kind !== 'rectification' && products.find(({ inactive }) => inactive);
  if (off) throw new ApiError(409, 'conflict', `«${off.name}» está desactivado: no se vende`);
}

/** What the cart asks for of a product: its units and, when it was typed, its price. */
interface Wanted {
  quantity: number;
  unitPriceCents?: number;
}

/** The cart's lines by product, quantities added up; a product cannot go at two prices. */
function wantedLines(lines: CreateTicket['lines']): Map<string, Wanted> {
  const wanted = new Map<string, Wanted>();
  for (const { productId, quantity, unitPriceCents } of lines) {
    const had = wanted.get(productId);
    if (had && had.unitPriceCents !== unitPriceCents) {
      throw new ApiError(400, 'validation_error', 'Un mismo producto no puede ir a dos precios');
    }
    wanted.set(productId, {
      quantity: (had?.quantity ?? 0) + quantity,
      ...(unitPriceCents !== undefined && { unitPriceCents }),
    });
  }
  return wanted;
}

/** What makes a ticket that refers to an earlier one: an exchange or a rectification. */
type Kind = 'sale' | 'exchange' | 'rectification';

const KIND_WORDS = {
  exchange: { ticket: 'que se cambia', changed: 'se hacía el cambio' },
  rectification: { ticket: 'que se rectifica', changed: 'se rectificaba' },
} as const;

/**
 * What the customer gives back in an exchange, or what a rectification takes off the original,
 * valued as the original ticket sold it.
 */
function givenBack(
  kind: Exclude<Kind, 'sale'>,
  wanted: readonly { productId: string; quantity: number; restock: boolean }[],
  original: TicketDoc,
): ReturnDoc[] {
  const returns: ReturnDoc[] = [];
  for (const given of wanted) {
    const line = original.lines.find((l) => l.productId.toHexString() === given.productId);
    if (!line || returns.some((r) => r.productId.equals(line.productId))) {
      throw new ApiError(
        400,
        'validation_error',
        `Una línea devuelta no está en el ticket ${KIND_WORDS[kind].ticket}`,
      );
    }
    const left = unitsLeft(line);
    if (given.quantity > left) {
      throw new ApiError(
        409,
        'conflict',
        `De «${line.name}» solo quedan ${left} unidades por devolver`,
      );
    }
    const { returnedQuantity: _returned, ...sold } = line;
    returns.push({ ...sold, quantity: given.quantity, restock: given.restock });
  }
  return returns;
}

/** What some lines add up to, VAT included. */
export function linesCents(lines: readonly { quantity: number; unitPriceCents: number }[]): number {
  return lines.reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0);
}

/** A voucher to pay with: it takes as much as is due, up to what it has left. */
async function voucherPayment(
  c: Collections,
  paying: CreateTicket['voucher'],
  dueCents: number,
  now: Date,
): Promise<{ voucher: VoucherDoc; amountCents: number } | null> {
  if (!paying) return null;
  if (dueCents <= 0) {
    throw new ApiError(400, 'validation_error', 'No queda nada que pagar con el vale');
  }
  const voucher = await c.vouchers.findOne({ code: normalizeCode(paying.code, 'VL') });
  if (!voucher) throw new ApiError(404, 'not_found', 'No hay ningún vale con ese código');
  const state = voucherState(voucher, now.getTime());
  if (state === 'voided') throw new ApiError(409, 'conflict', 'Ese vale está anulado');
  if (state === 'spent') throw new ApiError(409, 'conflict', 'Ese vale ya está gastado');
  if (state === 'expired' && !paying.acceptExpired) {
    throw new ApiError(409, 'voucher_expired', 'Ese vale está caducado');
  }
  return { voucher, amountCents: Math.min(voucher.balanceCents, dueCents) };
}

/**
 * Takes the amount from the voucher, only while it still has it: two tills cannot spend it twice.
 * Its balance after, or a 409.
 */
async function spendVoucher(
  c: Collections,
  payment: { voucher: VoucherDoc; amountCents: number },
): Promise<number> {
  const after = await c.vouchers.findOneAndUpdate(
    {
      _id: payment.voucher._id,
      balanceCents: { $gte: payment.amountCents },
      voidedAt: { $exists: false },
    },
    { $inc: { balanceCents: -payment.amountCents } },
    { returnDocument: 'after' },
  );
  if (!after) {
    throw new ApiError(409, 'conflict', 'El vale cambió mientras se cobraba: aplícalo de nuevo');
  }
  return after.balanceCents;
}

/** What a ticket stores of the voucher that paid it. */
function voucherPaidOf(
  payment: { voucher: VoucherDoc; amountCents: number },
  balanceCents: number,
): NonNullable<TicketDoc['voucherPaid']> {
  return {
    code: payment.voucher.code,
    amountCents: payment.amountCents,
    balanceCents,
    // Given away, not sold: the close counts it apart.
    ...(payment.voucher.compensation && { compensation: true as const }),
    // Already a sale, the day it was sold.
    ...(payment.voucher.gift && { gift: true as const }),
  };
}

/**
 * How the till settles the rest: cash unless the cashier picked card. Nothing to pay, nothing to
 * record; on a refund (below zero), how the money goes back.
 */
function tillPayment(
  body: CreateTicket,
  dueCents: number,
): { method: PaymentMethod | null; given: number | undefined } {
  const method = dueCents !== 0 ? (body.payment ?? 'cash') : null;
  if (body.cashGivenCents !== undefined && (method !== 'cash' || dueCents < 0)) {
    throw new ApiError(400, 'validation_error', 'Lo entregado solo cuenta en un cobro en efectivo');
  }
  const given = method === 'cash' ? body.cashGivenCents : undefined;
  if (given !== undefined && given < dueCents) {
    throw new ApiError(400, 'validation_error', 'Lo entregado no llega a lo que hay que pagar');
  }
  return { method, given };
}

/** A voucher that leaves with a ticket: what the ticket keeps of it. */
type IssuedVoucher = NonNullable<TicketDoc['voucherIssued']>;

/**
 * The vouchers that leave with a ticket: what an exchange owes the customer (it never gives money
 * back) or the gift ones sold. They last the days the shop set ("Formato de ticket").
 */
async function vouchersToIssue(
  users: Collections['users'],
  userId: string,
  amounts: readonly number[],
  now: Date,
): Promise<IssuedVoucher[]> {
  if (!amounts.length) return [];
  const user = await users.findOne(
    { _id: new ObjectId(userId) },
    { projection: { 'business.voucherDays': 1 } },
  );
  const expiresAt = expiryAfter(now, user?.business?.voucherDays ?? DEFAULT_VOUCHER_DAYS);
  return amounts.map((amountCents) => ({ code: newCode('VL'), amountCents, expiresAt }));
}

/**
 * Saves a voucher that left with a ticket: the one of an exchange, or a gift one sold (`field` is
 * where the ticket keeps it). Another voucher with the same code (most unlikely): a new code, on the
 * ticket as well.
 */
async function insertIssuedVoucher(
  c: Collections,
  doc: TicketDoc,
  issued: IssuedVoucher,
  field: 'voucherIssued' | `giftVouchers.${number}`,
  now: Date,
): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await c.vouchers.insertOne({
        _id: new ObjectId(),
        code: issued.code,
        amountCents: issued.amountCents,
        balanceCents: issued.amountCents,
        expiresAt: issued.expiresAt,
        issuedBy: { ticketId: doc._id, number: doc.number },
        ...(field !== 'voucherIssued' && { gift: true as const }),
        redemptions: [],
        createdAt: now,
      });
      return;
    } catch (error) {
      if (!isDuplicateKey(error) || attempt === RETRY_ATTEMPTS) throw error;
      issued.code = newCode('VL');
      await c.tickets.updateOne({ _id: doc._id }, { $set: { [`${field}.code`]: issued.code } });
    }
  }
}

/** A sale checked and priced, ready to be made. */
interface Sale {
  body: CreateTicket;
  kind: Kind;
  /** Who sells: where the voucher days of the shop are read from. */
  userId: string;
  lines: LineDoc[];
  returns: ReturnDoc[];
  totalCents: number;
  /** The ticket an exchange gives units back to, or the one a rectification corrects. */
  original: TicketDoc | null;
  now: Date;
}

/**
 * Makes the ticket of a sale, an exchange or a rectification: takes its units out of the stock,
 * marks the units given back on the original ticket, spends the voucher it is paid with, saves it
 * with the next number of its series that year and makes the vouchers that leave with it. A rectification is then listed on the original. If a step
 * fails, the ones already done are undone.
 */
async function sell(c: Collections, users: Collections['users'], sale: Sale): Promise<TicketDoc> {
  const { body, kind, lines, returns, totalCents, original, now } = sale;
  const rectification = kind === 'rectification';
  const payment = await voucherPayment(c, body.voucher, totalCents, now);
  const giftAmounts = (body.giftVouchers ?? []).map(({ amountCents }) => amountCents);
  // The voucher only pays for goods: the gift vouchers sold are always paid in the till.
  const dueCents =
    totalCents -
    (payment?.amountCents ?? 0) +
    giftVouchersCents({ giftVouchers: body.giftVouchers });
  const { method, given } = tillPayment(body, rectification ? dueCents : Math.max(0, dueCents));
  const [issued] =
    totalCents < 0 && !rectification
      ? await vouchersToIssue(users, sale.userId, [-totalCents], now)
      : [];
  const giftVouchers = await vouchersToIssue(users, sale.userId, giftAmounts, now);

  const restocked = returns.filter((ret) => ret.restock);
  const { take, put } = netUnits(lines, restocked);
  const short = await takeUnits(c, take, now);
  if (short) throw new ApiError(409, 'conflict', `No hay suficiente stock de «${short.name}»`);

  const marked: Units[] = [];
  let spent: { _id: ObjectId; amountCents: number; balanceCents: number } | null = null;
  let doc: TicketDoc | null = null;
  try {
    // The units of the original ticket given back, so none is returned twice. Compare-and-swap on
    // the count read before: if another exchange got there first, the whole sale is undone.
    for (const ret of returns) {
      const current =
        original!.lines.find((l) => l.productId.equals(ret.productId))!.returnedQuantity ?? 0;
      const { matchedCount } = await c.tickets.updateOne(
        {
          _id: original!._id,
          // Voided meanwhile: nothing of it can be given back.
          voidedAt: { $exists: false },
          lines: {
            $elemMatch: {
              productId: ret.productId,
              returnedQuantity: current === 0 ? { $in: [0, null] } : current,
            },
          },
        },
        { $inc: { 'lines.$.returnedQuantity': ret.quantity } },
      );
      if (!matchedCount) {
        throw new ApiError(
          409,
          'conflict',
          `El ticket cambió mientras ${KIND_WORDS[kind as Exclude<Kind, 'sale'>].changed}: ábrelo de nuevo`,
        );
      }
      marked.push({ productId: ret.productId, quantity: ret.quantity });
    }

    if (payment) {
      const balanceCents = await spendVoucher(c, payment);
      spent = { _id: payment.voucher._id, amountCents: payment.amountCents, balanceCents };
    }

    const ticketId = new ObjectId();
    // Each series starts at 1 every year.
    const year = numberingYear(now);
    // A rectification of a gift ticket is a gift too, with a code of its own (codes are unique).
    const gift = body.gift || (rectification && !!original!.giftCode);
    const customer = body.customer ?? (rectification ? original!.customer : undefined);
    doc = await insertNumbered(
      c.tickets,
      (last): TicketDoc => ({
        _id: ticketId,
        number: nextNumber(last?.number, year),
        ...(rectification && { series: RECTIFICATION_SERIES }),
        lines,
        totalCents,
        ...(kind === 'exchange' && { returns, exchangeOf: refOf(original!) }),
        ...(rectification && {
          returns,
          rectifies: { ...refOf(original!), createdAt: original!.createdAt },
        }),
        ...(customer && { customer }),
        ...(gift && { giftCode: newGiftCode() }),
        ...(issued && { voucherIssued: issued }),
        ...(giftVouchers.length && { giftVouchers }),
        ...(spent && payment && { voucherPaid: voucherPaidOf(payment, spent.balanceCents) }),
        ...(method && { payment: method }),
        ...(given !== undefined && { cashGivenCents: given }),
        ...(body.appointmentId && { appointmentId: new ObjectId(body.appointmentId) }),
        createdAt: now,
      }),
      { filter: yearSeriesFilter(rectification ? RECTIFICATION_SERIES : undefined, year) },
    );
    if (doc.voucherIssued) {
      await insertIssuedVoucher(c, doc, doc.voucherIssued, 'voucherIssued', now);
    }
    for (const [index, voucher] of (doc.giftVouchers ?? []).entries()) {
      await insertIssuedVoucher(c, doc, voucher, `giftVouchers.${index}`, now);
    }
    if (rectification) {
      // Listed on the original only while it is not voided: a void racing this one wins or waits.
      const { matchedCount } = await c.tickets.updateOne(
        { _id: original!._id, voidedAt: { $exists: false } },
        { $push: { rectifiedBy: refOf(doc) } },
      );
      if (!matchedCount) {
        throw new ApiError(409, 'conflict', 'El ticket se anuló mientras se rectificaba');
      }
    }
  } catch (error) {
    if (doc) {
      await c.vouchers.deleteMany({ 'issuedBy.ticketId': doc._id });
      await c.tickets.deleteOne({ _id: doc._id });
    }
    await addUnits(c, take);
    if (marked.length) await unmarkReturns(c, original!._id, marked);
    if (spent) {
      await c.vouchers.updateOne({ _id: spent._id }, { $inc: { balanceCents: spent.amountCents } });
    }
    throw error;
  }

  if (spent) {
    await c.vouchers.updateOne(
      { _id: spent._id },
      {
        $push: {
          redemptions: { ...refOf(doc), amountCents: spent.amountCents, createdAt: now },
        },
      },
    );
  }
  // What came back goes onto the shelf again, except what the cashier marked as defective.
  await addUnits(c, put, now);
  return doc;
}

/**
 * Pays part of what a ticket owed with a voucher forgotten at the till: the voucher is charged as
 * much as was due (up to its balance) and the rest is given back to the customer by the way they
 * paid, so the ticket's lines and total stay as they were. It never pays for the gift vouchers sold
 * with it. Only while the ticket is open, has no
 * voucher yet and something was paid in the till.
 */
async function applyVoucher(
  c: Collections,
  existing: TicketDoc,
  paying: NonNullable<UpdateTicket['voucher']>,
): Promise<TicketDoc> {
  if (existing.voidedAt) throw new ApiError(409, 'conflict', 'El ticket está anulado');
  if (existing.cashClose !== undefined) {
    throw new ApiError(
      409,
      'conflict',
      `El ticket está en el cierre de caja n.º ${existing.cashClose}: su pago ya no cambia`,
    );
  }
  if (existing.voucherPaid) {
    throw new ApiError(409, 'conflict', 'Este ticket ya se pagó con un vale');
  }
  const dueCents = ticketDueCents(existing);
  if (dueCents <= 0) {
    throw new ApiError(400, 'validation_error', 'En ese ticket no se pagó nada en caja');
  }
  const goodsCents = dueCents - giftVouchersCents(existing);
  if (goodsCents <= 0) {
    throw new ApiError(400, 'validation_error', 'Un cheque regalo no se paga con un vale');
  }
  const now = new Date();
  const payment = (await voucherPayment(c, paying, goodsCents, now))!;
  const balanceCents = await spendVoucher(c, payment);
  const paidAll = payment.amountCents === dueCents;
  const doc = await c.tickets.findOneAndUpdate(
    {
      _id: existing._id,
      voidedAt: { $exists: false },
      cashClose: { $exists: false },
      voucherPaid: { $exists: false },
    },
    {
      $set: { voucherPaid: voucherPaidOf(payment, balanceCents) },
      // What was handed over no longer matches what was due; with nothing left, no method either.
      $unset: { cashGivenCents: '', ...(paidAll && { payment: '' as const }) },
    },
    { returnDocument: 'after' },
  );
  if (!doc) {
    await c.vouchers.updateOne(
      { _id: payment.voucher._id },
      { $inc: { balanceCents: payment.amountCents } },
    );
    throw new ApiError(
      409,
      'conflict',
      'El ticket cambió mientras se aplicaba el vale: ábrelo de nuevo',
    );
  }
  await c.vouchers.updateOne(
    { _id: payment.voucher._id },
    {
      $push: {
        redemptions: { ...refOf(doc), amountCents: payment.amountCents, createdAt: now },
      },
    },
  );
  return doc;
}

/** Ticket numbers joined by commas: a number typed without its year is one for each year. */
const TicketNumbers = z
  .string()
  .regex(/^[1-9]\d{0,9}(,[1-9]\d{0,9}){0,19}$/)
  .transform((numbers) => numbers.split(',').map(Number));

export const salesRoutes: FastifyPluginAsyncZod = async (app) => {
  const c = app.data;

  /**
   * Newest first. `from` and `to` are calendar days in the app's time zone, both included; either
   * can be left out. `invoice=true` keeps the tickets made out to a customer. The screen asks for
   * the newest 200; an export asks for up to 5000 of a range.
   */
  app.get(
    '/tickets',
    {
      schema: {
        querystring: z.object({
          limit: z.coerce.number().int().min(1).max(5000).default(50),
          from: DateOnlySchema.optional(),
          to: DateOnlySchema.optional(),
          invoice: z.enum(['true', 'false']).optional(),
          /**
           * An exact number, or several. Those of plain tickets unless `series` names another.
           */
          number: TicketNumbers.optional(),
          /** Only the documents of a series (`R`: the rectifying invoices). */
          series: z.enum(TICKET_SERIES).optional(),
          /** The tickets a cash close took in. */
          close: z.coerce.number().int().positive().optional(),
          /** Open (no close yet, not voided), closed (in a close, not voided) or voided. */
          state: z.enum(TICKET_STATES).optional(),
          /**
           * Moved to `/tickets/lookup`. Refused and not ignored: a till left open from an earlier
           * version would take the newest tickets for the one of the code.
           */
          giftCode: z.never().optional(),
        }),
        response: { 200: z.array(TicketSchema) },
      },
    },
    async (request) => {
      const { limit, from, to, invoice, number, series, close, state } = request.query;
      const createdAt = dayRange(from, to);
      // Both must hold: a close's tickets are closed, or voided after it took them in.
      const till: Filter<TicketDoc>[] = [
        ...(close !== undefined ? [{ cashClose: close }] : []),
        ...(state ? [TICKET_STATE_FILTERS[state]] : []),
      ];
      const docs = await c.tickets
        .find({
          ...(createdAt && { createdAt }),
          ...(invoice && { customer: { $exists: invoice === 'true' } }),
          ...(number && { number: { $in: number }, ...seriesFilter(series) }),
          ...(series && { series }),
          ...(till.length && { $and: till }),
        })
        // By date: each series has numbers of its own.
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit)
        .toArray();
      return docs.map(toTicket);
    },
  );

  /**
   * The ticket a customer brings to the till, by its number (the same one of each year) or by the
   * code of a gift ticket. Apart from the list, which the till may not browse.
   */
  app.get(
    '/tickets/lookup',
    {
      schema: {
        querystring: z.object({
          number: TicketNumbers.default([]),
          giftCode: z.string().trim().max(20).optional(),
        }),
        response: { 200: z.array(TicketSchema) },
      },
    },
    async (request) => {
      const { number, giftCode } = request.query;
      const docs = await c.tickets
        .find(
          giftCode
            ? { giftCode: normalizeCode(giftCode, 'RG') }
            : { number: { $in: number }, ...seriesFilter(undefined) },
        )
        .sort({ createdAt: -1, _id: -1 })
        .toArray();
      return docs.map(toTicket);
    },
  );

  /**
   * Turns a cart into a ticket and takes the units out of the stock (`sell`). With `exchange` it
   * also takes units of an earlier ticket back; with `rectify` it is a rectifying invoice of series
   * R that corrects an earlier ticket by differences, the earlier one untouched. With
   * `giftVouchers` it sells those too, or only those.
   */
  app.post(
    '/tickets',
    { schema: { body: CreateTicketSchema, response: { 201: TicketSchema } } },
    async (request, reply) => {
      const { body } = request;
      const { exchange, rectify } = body;
      // The till marks the appointment as charged: that is a change in the agenda.
      if (body.appointmentId && !hasSection(request.user, 'appointments.agenda')) {
        throw serviceForbidden();
      }
      const kind: Kind = rectify ? 'rectification' : exchange ? 'exchange' : 'sale';
      const wanted = wantedLines(body.lines);
      const ids = [...wanted.keys()].map((id) => new ObjectId(id));
      const target = exchange ?? rectify;
      const [products, original] = await Promise.all([
        c.products.find({ _id: { $in: ids } }).toArray(),
        target ? c.tickets.findOne({ _id: new ObjectId(target.ticketId) }) : null,
      ]);
      if (products.length !== ids.length) {
        throw new ApiError(400, 'validation_error', 'Un producto del carrito ya no existe');
      }
      checkOnSale(products, kind);
      checkPrices(wanted, products, kind);
      const appointmentId = body.appointmentId && new ObjectId(body.appointmentId);
      if (appointmentId) {
        const appointment = await c.appointments.findOne({ _id: appointmentId });
        if (!appointment) throw new ApiError(404, 'not_found', 'No existe esa cita');
        assertChargeable(appointment);
      }
      let returns: ReturnDoc[] = [];
      if (kind !== 'sale') {
        if (!original) {
          throw new ApiError(404, 'not_found', `El ticket ${KIND_WORDS[kind].ticket} no existe`);
        }
        const blocked = rectify
          ? rectifyBlock(toTicket(original))
          : original.voidedAt && 'El ticket que se cambia está anulado';
        if (blocked) throw new ApiError(409, 'conflict', blocked);
        returns = givenBack(kind, target!.returns, original);
      }
      const lines = saleLines(wanted, products);
      const totalCents = linesCents(lines) - linesCents(returns);
      const sold = await sell(c, app.db.collections.users, {
        body,
        kind,
        userId: request.user!.id,
        lines,
        returns,
        totalCents,
        original,
        now: new Date(),
      });
      if (appointmentId) await linkTicket(c, appointmentId, sold._id);
      return reply.status(201).send(toTicket(sold));
    },
  );

  /**
   * Makes a ticket out to a customer who asks for an invoice afterwards (or takes the customer off
   * with `null`), makes it a gift, or corrects how it was paid: the method, or a voucher forgotten
   * at the till (`applyVoucher`). The payment only changes while no cash close has taken the
   * ticket in, and only when something was paid in the till. Nothing else of a ticket can change.
   */
  app.patch(
    '/tickets/:id',
    {
      schema: {
        params: z.object({ id: ObjectIdString }),
        body: UpdateTicketSchema,
        response: { 200: TicketSchema },
      },
    },
    async (request) => {
      const { customer, gift, payment, voucher } = request.body;
      const _id = new ObjectId(request.params.id);
      if (voucher) {
        const existing = await c.tickets.findOne({ _id });
        if (!existing) throw new ApiError(404, 'not_found', 'El ticket no existe');
        const doc = await applyVoucher(c, existing, voucher);
        if (customer === undefined && !gift && !payment) return toTicket(doc);
      }
      for (let attempt = 1; ; attempt++) {
        const existing = await c.tickets.findOne({ _id });
        if (!existing) throw new ApiError(404, 'not_found', 'El ticket no existe');
        if (existing.voidedAt) throw new ApiError(409, 'conflict', 'El ticket está anulado');
        // A ticket that is already a gift keeps its code: it is printed on a receipt out there.
        const wantsCode = gift && !existing.giftCode;
        const repay = payment !== undefined && payment !== ticketPayment(existing);
        if (repay) {
          if (existing.cashClose !== undefined) {
            throw new ApiError(
              409,
              'conflict',
              `El ticket está en el cierre de caja n.º ${existing.cashClose}: su pago ya no cambia`,
            );
          }
          if (ticketDueCents(existing) === 0) {
            throw new ApiError(400, 'validation_error', 'En ese ticket no se pagó nada en caja');
          }
        }
        const $set = {
          ...(customer && { customer }),
          ...(wantsCode && { giftCode: newGiftCode() }),
          ...(repay && { payment }),
        };
        // What was handed over in cash means nothing once it was paid by card.
        const $unset = {
          ...(customer === null && { customer: '' as const }),
          ...(repay && existing.cashGivenCents !== undefined && { cashGivenCents: '' as const }),
        };
        const ops = {
          ...(Object.keys($set).length && { $set }),
          ...(Object.keys($unset).length && { $unset }),
        };
        if (!Object.keys(ops).length) return toTicket(existing);
        try {
          // Only while it still has no code: another request may have given it one meanwhile.
          const doc = await c.tickets.findOneAndUpdate(
            {
              _id,
              voidedAt: { $exists: false },
              ...(wantsCode && { giftCode: { $exists: false } }),
              // A close may take the ticket in meanwhile: then its payment is left as it was.
              ...(repay && { cashClose: { $exists: false } }),
            },
            ops,
            { returnDocument: 'after' },
          );
          if (doc) return toTicket(doc);
          if (attempt === RETRY_ATTEMPTS) {
            throw new ApiError(409, 'conflict', 'El ticket cambió mientras se guardaba');
          }
        } catch (error) {
          if (!isDuplicateKey(error) || attempt === RETRY_ATTEMPTS) throw error;
        }
      }
    },
  );

  /**
   * Voids a ticket that should never have existed (a test, a receipt printed twice, a customer
   * who did not buy): it keeps its number and stays listed, but no cash close, dashboard or export
   * counts it. A real sale with a mistake is rectified instead; a ticket is never deleted. The
   * number typed again (`number`) must be the ticket's own, and the reason is stored with it.
   * Its units go back to the stock, a voucher it was paid with gets that amount back and the gift
   * vouchers sold with it are voided (refused once any of them was spent). Never an
   * exchange ticket, one with units given back or one with rectifying invoices. A rectifying
   * invoice is voided the same way, undone in full: what it put back on the shelf leaves it again
   * (only while it is still there) and the units it took off the original count as sold on it
   * again.
   *
   * A ticket a cash close took in can be voided too: it keeps `cashClose`, and the close keeps
   * its figures, since they are what was counted that day; the close lists it under `voidedLater`.
   * The open till does not change either: the ticket's cash, if any, was in that close's drawer.
   */
  app.post(
    '/tickets/:id/void',
    {
      schema: {
        params: z.object({ id: ObjectIdString }),
        body: VoidTicketSchema,
        response: { 200: TicketSchema },
      },
    },
    async (request) => {
      const _id = new ObjectId(request.params.id);
      const existing = await c.tickets.findOne({ _id });
      if (!existing) throw new ApiError(404, 'not_found', 'El ticket no existe');
      if (request.body.number !== existing.number) {
        throw new ApiError(400, 'validation_error', 'El número no es el de este ticket');
      }
      const blocked = voidBlock(toTicket(existing));
      if (blocked) throw new ApiError(409, 'conflict', blocked);
      const { reason, note } = request.body;

      const now = new Date();
      // What the ticket put back on the shelf leaves it again first, as a sale would take it.
      const restocked = (existing.returns ?? []).filter((ret) => ret.restock);
      const { take, put } = netUnits(restocked, existing.lines);
      const short = await takeUnits(c, take, now);
      if (short) {
        throw new ApiError(
          409,
          'conflict',
          `Ya no quedan en el stock las unidades de «${short.name}» que volvieron con esta rectificativa: no se puede anular`,
        );
      }
      const used = await voidGiftVouchers(c, existing, now);
      if (used) {
        await addUnits(c, take);
        throw new ApiError(
          409,
          'conflict',
          `El cheque regalo ${used} de este ticket ya se usó: no se puede anular`,
        );
      }
      // The same checks, at the moment of writing: an exchange or a rectification may get there
      // first, and the ticket must still be where it was read: a close taking it in, or reopening
      // the one it was in, changes what voiding it means for the till.
      const doc = await c.tickets.findOneAndUpdate(
        {
          _id,
          ...VOIDABLE,
          cashClose: existing.cashClose ?? { $exists: false },
        },
        { $set: { voidedAt: now, voidReason: reason, ...(note && { voidNote: note }) } },
        { returnDocument: 'after' },
      );
      if (!doc) {
        await addUnits(c, take);
        await restoreGiftVouchers(c, existing, now);
        throw new ApiError(
          409,
          'conflict',
          'El ticket cambió mientras se anulaba: ábrelo de nuevo',
        );
      }

      await Promise.all([
        addUnits(c, put, now),
        refundVoucher(c, doc),
        ...(doc.appointmentId ? [unlinkTicket(c, doc.appointmentId, doc._id)] : []),
        ...(doc.rectifies
          ? [
              unmarkReturns(c, doc.rectifies.ticketId, doc.returns ?? []),
              c.tickets.updateOne(
                { _id: doc.rectifies.ticketId },
                { $pull: { rectifiedBy: { ticketId: doc._id } } },
              ),
            ]
          : []),
      ]);
      return toTicket(doc);
    },
  );

  /**
   * Undoes a void: the ticket counts again (in the next cash close), its units leave the stock
   * again, a voucher it was paid with is charged again, the gift vouchers voided with it can be
   * spent again and its reason goes. 409 if it is not
   * voided, if it is a rectifying invoice (another one is made instead), if it was voided inside a
   * cash close (that close is a record of a day already counted: the sale, if real, is rung up
   * again), if a product no longer has enough units or if the voucher no longer has the balance;
   * then nothing changes.
   */
  app.post(
    '/tickets/:id/reopen',
    {
      schema: { params: z.object({ id: ObjectIdString }), response: { 200: TicketSchema } },
    },
    async (request) => {
      const _id = new ObjectId(request.params.id);
      const existing = await c.tickets.findOne({ _id });
      if (!existing) throw new ApiError(404, 'not_found', 'El ticket no existe');
      if (!existing.voidedAt) throw new ApiError(409, 'conflict', 'El ticket no está anulado');
      if (existing.series) {
        throw new ApiError(
          409,
          'conflict',
          'Una rectificativa anulada no se reabre: haz una nueva desde el ticket original',
        );
      }
      if (existing.cashClose !== undefined) {
        throw new ApiError(
          409,
          'conflict',
          `Se anuló estando en el cierre de caja n.º ${existing.cashClose}: no se reabre. Si la venta fue real, haz un ticket nuevo`,
        );
      }
      const ids = existing.lines.map((line) => line.productId);
      const found = await c.products.countDocuments({ _id: { $in: ids } });
      if (found !== new Set(ids.map((id) => id.toHexString())).size) {
        throw new ApiError(
          409,
          'conflict',
          'Un producto del ticket ya no existe en el stock: no se puede reabrir',
        );
      }

      const now = new Date();
      // The units, as a sale takes them, and the voucher, only while it still has the amount.
      const short = await takeUnits(c, existing.lines, now);
      if (short) {
        throw new ApiError(
          409,
          'conflict',
          `No hay suficiente stock de «${short.name}» para reabrir el ticket`,
        );
      }
      if (!(await chargeVoucher(c, existing))) {
        await addUnits(c, existing.lines);
        throw new ApiError(
          409,
          'conflict',
          `El vale ${existing.voucherPaid!.code} está anulado o ya no tiene saldo para pagar este ticket`,
        );
      }

      const doc = await c.tickets.findOneAndUpdate(
        { _id, voidedAt: { $exists: true }, cashClose: { $exists: false } },
        { $unset: { voidedAt: '', voidReason: '', voidNote: '' } },
        { returnDocument: 'after' },
      );
      if (!doc) {
        await addUnits(c, existing.lines);
        await refundVoucher(c, existing);
        throw new ApiError(
          409,
          'conflict',
          'El ticket cambió mientras se reabría: ábrelo de nuevo',
        );
      }
      await restoreGiftVouchers(c, existing, existing.voidedAt);
      if (doc.appointmentId) await linkTicket(c, doc.appointmentId, doc._id);
      return toTicket(doc);
    },
  );

  /** Units sold per product over every ticket, best seller first. */
  app.get(
    '/sales/top-products',
    { schema: { response: { 200: z.array(ProductSalesSchema) } } },
    async () => {
      const rows = await c.tickets
        .aggregate<{ _id: ObjectId; units: number }>([
          { $match: { voidedAt: { $exists: false } } },
          // What was sold minus what came back in exchanges and rectifications.
          {
            $project: {
              items: {
                $concatArrays: [
                  {
                    $map: {
                      input: '$lines',
                      as: 'l',
                      in: { p: '$$l.productId', u: '$$l.quantity' },
                    },
                  },
                  {
                    $map: {
                      input: { $ifNull: ['$returns', []] },
                      as: 'r',
                      in: { p: '$$r.productId', u: { $multiply: ['$$r.quantity', -1] } },
                    },
                  },
                ],
              },
            },
          },
          { $unwind: '$items' },
          { $group: { _id: '$items.p', units: { $sum: '$items.u' } } },
          { $sort: { units: -1, _id: 1 } },
        ])
        .toArray();
      return rows.map((row) => ({ productId: row._id.toHexString(), units: row.units }));
    },
  );
};
