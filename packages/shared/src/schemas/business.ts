import { z } from 'zod';
import { LOGO_MAX_STORED_BYTES, MAX_GIFT_DAYS, MAX_VOUCHER_DAYS, RECEIPT_TEXT_MAX } from '../shop';

/** A logo as an inline PNG; the base64 of the largest allowed file is the longest it can be. */
const LOGO_DATA_URL_MAX =
  'data:image/png;base64,'.length + Math.ceil(LOGO_MAX_STORED_BYTES / 3) * 4;

/**
 * The business of the user: what heads their receipts and brands the app. One per account. The logo
 * is a PNG data URL (empty for none); the server checks its real size and dimensions on top of this.
 */
export const BusinessSchema = z.object({
  name: z.string().trim().max(80),
  /** Markdown: several lines are kept. */
  address: z.string().trim().max(RECEIPT_TEXT_MAX),
  taxId: z.string().trim().max(32),
  /** Markdown, like the address. */
  footer: z.string().trim().max(RECEIPT_TEXT_MAX),
  /** Days a gift receipt is accepted for an exchange; 0 for no limit. */
  giftDays: z.number().int().min(0).max(MAX_GIFT_DAYS),
  /** A note printed on the gift receipt, in Markdown. */
  giftNote: z.string().trim().max(RECEIPT_TEXT_MAX),
  /** Days a voucher can be spent; 0 for no limit. */
  voucherDays: z.number().int().min(0).max(MAX_VOUCHER_DAYS),
  /** A note printed on the voucher, in Markdown. */
  voucherNote: z.string().trim().max(RECEIPT_TEXT_MAX),
  logo: z.union([
    z.literal(''),
    z
      .string()
      .max(LOGO_DATA_URL_MAX)
      .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/, 'El logo debe ser un PNG'),
  ]),
});
/** Same shape as `ReceiptShop` (the web uses that one, with `EMPTY_SHOP`, to stay free of Zod). */
export type Business = z.infer<typeof BusinessSchema>;
