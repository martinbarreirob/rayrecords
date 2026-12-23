import { z } from 'zod';
import { MAX_COMPENSATION_CENTS, TICKET_SERIES } from '../cash';
import { Cents, DateOnlySchema, IsoDateTime, ObjectIdString } from './common';

/**
 * A voucher: what is left in the customer's favour after an exchange, since money is never given
 * back. It is a balance under a printed code (`VL-` and six characters), spent in later sales in
 * full or in part until it runs out or expires. It is not a sale: the VAT of the returned goods was
 * already taken off by the exchange ticket and is charged again on what the voucher pays for.
 */
export const VoucherSchema = z.object({
  id: ObjectIdString,
  code: z.string(),
  /** What it was issued for. */
  amountCents: Cents.positive(),
  /** What is left to spend. */
  balanceCents: Cents.nonnegative(),
  /** The last instant it is accepted; `null` when the shop sets no limit. */
  expiresAt: IsoDateTime.nullable(),
  /** The exchange ticket that issued it; `null` for a compensation voucher, made by hand. */
  issuedBy: z.object({ ticketId: ObjectIdString, number: z.number().int().positive() }).nullable(),
  /**
   * Only on a compensation voucher: given to a customer with nothing paid for it (an apology, a
   * courtesy). What it pays for is not a sale: the cash close counts it apart, as compensations.
   */
  compensation: z.object({ reason: z.string() }).optional(),
  /**
   * Only on a gift voucher: sold for money, with the ticket in `issuedBy`, for someone to spend
   * later. Its sale is not a sale of goods: what it pays for is, with its VAT.
   */
  gift: z.literal(true).optional(),
  /** Each sale it paid for, oldest first. */
  redemptions: z.array(
    z.object({
      ticketId: ObjectIdString,
      number: z.number().int().positive(),
      /** `R` when a rectifying invoice was paid with it. */
      series: z.enum(TICKET_SERIES).optional(),
      amountCents: Cents.positive(),
      createdAt: IsoDateTime,
    }),
  ),
  createdAt: IsoDateTime,
  /** When it was voided: it no longer pays for anything, and keeps the balance it had. */
  voidedAt: IsoDateTime.optional(),
});
export type Voucher = z.infer<typeof VoucherSchema>;

/** Voids a voucher: its code typed again (in any form `normalizeCode` reads) as the confirmation. */
export const VoidVoucherSchema = z.object({ code: z.string().trim().min(1).max(20) });
export type VoidVoucher = z.infer<typeof VoidVoucherSchema>;

/** A compensation voucher: its amount and, optionally, why it was given. */
export const CreateCompensationVoucherSchema = z.object({
  amountCents: Cents.positive().max(MAX_COMPENSATION_CENTS),
  reason: z.string().trim().max(200).optional(),
});
export type CreateCompensationVoucher = z.infer<typeof CreateCompensationVoucherSchema>;

/**
 * The vouchers, newest first: every one, only the compensation ones (given by hand) or those the
 * tickets screen lists (`listed`: compensation and gift ones; an exchange's shows on its ticket),
 * made between the days `from` and `to` (in the app's time zone, both included) when given.
 */
export const VouchersQuerySchema = z.object({
  kind: z.enum(['compensation', 'listed']).optional(),
  from: DateOnlySchema.optional(),
  to: DateOnlySchema.optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(200),
});
export type VouchersQuery = z.input<typeof VouchersQuerySchema>;
