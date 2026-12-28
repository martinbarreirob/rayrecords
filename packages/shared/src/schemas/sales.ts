import { z } from 'zod';
import { Cents, IsoDateTime, ObjectIdString } from './common';
import { VatRateSchema } from './stock';
import {
  MAX_GIFT_VOUCHERS,
  MAX_GIFT_VOUCHER_CENTS,
  MAX_VOID_NOTE_LENGTH,
  PAYMENT_METHODS,
  TICKET_SERIES,
  VOID_REASONS,
} from '../cash';

/** How the customer paid what was left after any voucher. */
export const PaymentMethodSchema = z.enum(PAYMENT_METHODS);

const SoldQuantity = z.number().int().positive().max(1_000_000);

/** A line keeps the name and price of the moment: later edits to the product do not change it. */
export const TicketLineSchema = z.object({
  productId: ObjectIdString,
  name: z.string(),
  /** The product's reference at the time of the sale, when it had one. */
  sku: z.string().optional(),
  quantity: SoldQuantity,
  /** VAT included. */
  unitPriceCents: Cents.nonnegative(),
  /** The VAT inside the price; missing on tickets made before rates existed (read as the default). */
  vatRate: VatRateSchema.optional(),
  /** The product's unit cost at the time of the sale; missing on tickets made before costs existed. */
  unitCostCents: Cents.nonnegative().optional(),
  /** Units already given back in an exchange; missing (read as 0) until some are. */
  returnedQuantity: z.number().int().nonnegative().optional(),
});
export type TicketLine = z.infer<typeof TicketLineSchema>;

/**
 * A line given back in an exchange: what the customer returns, valued at what they paid (the price,
 * VAT and cost of the original line, not the product's current ones).
 */
export const TicketReturnSchema = TicketLineSchema.omit({ returnedQuantity: true }).extend({
  /** The units went back to the stock; false for a defective one that must not be sold again. */
  restock: z.boolean(),
});
export type TicketReturn = z.infer<typeof TicketReturnSchema>;

/**
 * The customer of a ticket, when they ask for an invoice: with their tax id and address the
 * receipt is a qualified simplified invoice.
 */
export const TicketCustomerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  taxId: z.string().trim().min(1).max(32),
  address: z.string().trim().min(1).max(200),
});
export type TicketCustomer = z.infer<typeof TicketCustomerSchema>;

/** The numbering series of a ticket; missing on a plain ticket. */
export const TicketSeriesSchema = z.enum(TICKET_SERIES);

/** Another ticket, by id and number, with its series when it is not a plain ticket. */
const TicketRefSchema = z.object({
  ticketId: ObjectIdString,
  number: z.number().int().positive(),
  series: TicketSeriesSchema.optional(),
});

export const TicketSchema = z.object({
  id: ObjectIdString,
  /** Consecutive within its series, starting at 1. */
  number: z.number().int().positive(),
  /**
   * `R` on a rectifying invoice (`factura rectificativa`), numbered on its own (R-000001…); missing
   * on a plain ticket.
   */
  series: TicketSeriesSchema.optional(),
  lines: z.array(TicketLineSchema),
  /**
   * VAT included: the lines minus the returns, the value of the operation. Below zero on an
   * exchange whose returns are worth more than what is taken (that rest is `voucherIssued`) and on
   * a rectifying invoice that takes off more than it adds (refunded in cash or by card: `payment`).
   * A voucher spent on it does not lower it (`voucherPaid` is a means of payment, not a discount):
   * what is paid in the till is the total minus the voucher, plus the gift vouchers sold.
   */
  totalCents: Cents,
  /**
   * Only on exchange tickets and rectifying invoices: what the customer gave back, or what the
   * rectification takes off the original, valued as the original sold it and taken off the total.
   */
  returns: z.array(TicketReturnSchema).optional(),
  /** Only on exchange tickets: the ticket the returned units were bought with. */
  exchangeOf: TicketRefSchema.optional(),
  /**
   * Only on a rectifying invoice: the ticket it corrects, with its issue date (printed on the
   * rectification). The original is never changed: the rectification states the differences.
   */
  rectifies: TicketRefSchema.extend({ createdAt: IsoDateTime }).optional(),
  /** Only on a ticket that was rectified: its rectifying invoices, oldest first. */
  rectifiedBy: z.array(TicketRefSchema).optional(),
  /** Only on tickets whose customer asked for an invoice. */
  customer: TicketCustomerSchema.optional(),
  /**
   * Only on tickets sold as a gift: the code printed on the gift receipt (no prices on it), unique
   * among the user's tickets. It is how the ticket is found when someone comes to exchange.
   */
  giftCode: z.string().optional(),
  /** Only on an exchange that left something in the customer's favour: the voucher it issued. */
  voucherIssued: z
    .object({ code: z.string(), amountCents: Cents.positive(), expiresAt: IsoDateTime.nullable() })
    .optional(),
  /**
   * Gift vouchers sold with the ticket. They are not lines nor part of `totalCents`: what is paid
   * for them is money in the till (`ticketDueCents`), but no goods were sold and no VAT is due until
   * they are spent.
   */
  giftVouchers: z
    .array(
      z.object({
        code: z.string(),
        amountCents: Cents.positive(),
        expiresAt: IsoDateTime.nullable(),
      }),
    )
    .optional(),
  /** Only on a sale paid (in part) with a voucher: how much it took and what the voucher kept. */
  voucherPaid: z
    .object({
      code: z.string(),
      amountCents: Cents.positive(),
      balanceCents: Cents.nonnegative(),
      /** The voucher was a compensation: what it paid is not a sale (`compensationCents`). */
      compensation: z.literal(true).optional(),
      /** A gift voucher: what it paid was already a sale the day it was sold (`giftPaidCents`). */
      gift: z.literal(true).optional(),
    })
    .optional(),
  /**
   * How the till took what was due (`ticketDueCents`), or, on a refunding rectification, how the
   * money went back. Missing on tickets made before payments were recorded: they read as cash
   * (`ticketPayment`).
   */
  payment: PaymentMethodSchema.optional(),
  /** Paid in cash with the change worked out: what the customer handed over (the change is the rest). */
  cashGivenCents: Cents.positive().optional(),
  /**
   * The number of the cash close that took this ticket in. From then on how it was paid cannot
   * change: the close printed it.
   */
  cashClose: z.number().int().positive().optional(),
  /**
   * When the ticket was voided: it stays listed with its number, but it no longer counts anywhere
   * (cash close, dashboard, exports) and its units went back to the stock. A ticket voided after a
   * close took it in keeps `cashClose`: that close's figures stay as they were counted.
   */
  voidedAt: IsoDateTime.optional(),
  /** Why it was voided. Missing on tickets voided before a reason was asked. */
  voidReason: z.enum(VOID_REASONS).optional(),
  /** The words that go with the reason; always there with `other`. */
  voidNote: z.string().optional(),
  /** When the sale was made: the issue date of the receipt. */
  createdAt: IsoDateTime,
});
export type Ticket = z.infer<typeof TicketSchema>;

/**
 * A voucher to pay with: its code as typed. `acceptExpired` lets the cashier take one past its date
 * (a special case, their decision).
 */
export const PayingVoucherSchema = z.object({
  code: z.string().trim().min(1).max(20),
  acceptExpired: z.boolean().optional(),
});

/**
 * Changes a ticket already made: sets its customer (or removes it with `null`), makes it a gift,
 * which gives it a code, and/or corrects how it was paid (only until a cash close takes it in):
 * the method, or a voucher forgotten at the till, which pays part of what was due (the rest is
 * given back to the customer). None of it changes the ticket's lines or total. At least one.
 */
export const UpdateTicketSchema = z
  .object({
    customer: TicketCustomerSchema.nullable().optional(),
    gift: z.literal(true).optional(),
    payment: PaymentMethodSchema.optional(),
    voucher: PayingVoucherSchema.optional(),
  })
  .refine(
    (body) => body.customer !== undefined || body.gift || body.payment || body.voucher,
    'Nada que cambiar',
  );
export type UpdateTicket = z.infer<typeof UpdateTicketSchema>;

/**
 * Voids a ticket. Its number is typed again as the confirmation: it must be the ticket's own. The
 * reason is required, and with `other` so is a note that says it.
 */
export const VoidTicketSchema = z
  .object({
    number: z.number().int().positive(),
    reason: z.enum(VOID_REASONS),
    note: z.string().trim().max(MAX_VOID_NOTE_LENGTH).optional(),
  })
  .refine((body) => body.reason !== 'other' || !!body.note, {
    message: 'Escribe el motivo de la anulación',
    path: ['note'],
  });
export type VoidTicket = z.infer<typeof VoidTicketSchema>;

/** Units of an earlier ticket given back, or taken off it by a rectification. */
const ReturnedUnitsSchema = z.object({
  productId: ObjectIdString,
  quantity: SoldQuantity,
  restock: z.boolean(),
});

/**
 * The cart: which products and how many. Names and prices are read from the stock. It may be empty
 * only on an exchange (the customer gives back and takes nothing: all of it goes to a voucher), on
 * a rectification that only takes lines off or when only gift vouchers are sold.
 */
export const CreateTicketSchema = z
  .object({
    lines: z
      .array(
        z.object({
          productId: ObjectIdString,
          quantity: SoldQuantity,
          /**
           * The unit price (VAT included) to charge instead of the product's current one: always
           * for a product with an open price, and on a rectification to correct a price rung
           * wrong. Refused on anything else.
           */
          unitPriceCents: Cents.nonnegative().max(100_000_00).optional(),
        }),
      )
      .max(200),
    /** Gift vouchers to sell, one per item: each gets its own code. Only on a plain sale. */
    giftVouchers: z
      .array(z.object({ amountCents: Cents.positive().max(MAX_GIFT_VOUCHER_CENTS) }))
      .max(MAX_GIFT_VOUCHERS)
      .optional(),
    customer: TicketCustomerSchema.optional(),
    /** The appointment it charges: it is marked as attended and keeps the ticket. */
    appointmentId: ObjectIdString.optional(),
    /** Sold as a gift: the ticket gets a code and a second, price-free receipt is printed. */
    gift: z.boolean().optional(),
    /** An exchange: units of an earlier ticket given back, to be taken off what the cart costs. */
    exchange: z
      .object({
        ticketId: ObjectIdString,
        returns: z.array(ReturnedUnitsSchema).min(1).max(200),
      })
      .optional(),
    /**
     * A rectification (a `factura rectificativa` of series R) of an earlier ticket, which is not
     * changed: `returns` are the units taken off it (valued at its prices), and `lines` what is
     * added (at the current price or `unitPriceCents`). The total is the difference, charged when
     * above zero and refunded in cash or by card (`payment`) when below.
     */
    rectify: z
      .object({ ticketId: ObjectIdString, returns: z.array(ReturnedUnitsSchema).max(200) })
      .optional(),
    /**
     * A voucher to pay with: the server takes from it as much as the goods cost, up to its balance.
     * It never pays for a gift voucher.
     */
    voucher: PayingVoucherSchema.optional(),
    /**
     * How the rest is paid; cash when left out. Ignored when nothing is left to pay. On a
     * rectification that refunds, how the money goes back.
     */
    payment: PaymentMethodSchema.optional(),
    /** Cash only: what the customer handed over, at least what is due, to print the change. */
    cashGivenCents: Cents.positive().max(100_000_00).optional(),
  })
  .refine(
    (body) =>
      body.lines.length > 0 ||
      body.exchange ||
      body.rectify?.returns.length ||
      body.giftVouchers?.length,
    { message: 'El carrito está vacío', path: ['lines'] },
  )
  .refine((body) => !(body.exchange && body.rectify), {
    message: 'Un cambio no puede ser también una rectificación',
    path: ['rectify'],
  })
  .refine((body) => !(body.appointmentId && (body.exchange || body.rectify)), {
    message: 'Una cita se cobra en un ticket aparte',
    path: ['appointmentId'],
  })
  .refine((body) => !(body.giftVouchers?.length && (body.exchange || body.rectify)), {
    message: 'Vende el cheque regalo en un ticket aparte',
    path: ['giftVouchers'],
  });
export type CreateTicket = z.infer<typeof CreateTicketSchema>;

/** Units of a product sold across every ticket. */
export const ProductSalesSchema = z.object({
  productId: ObjectIdString,
  units: z.number().int().nonnegative(),
});
export type ProductSales = z.infer<typeof ProductSalesSchema>;
