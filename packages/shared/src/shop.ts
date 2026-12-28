/*
 * What a shop puts on its receipts, apart from the receipts themselves: the shell reads it for the
 * name and the logo, and it must not bring all of the ticket code into the first load. No Zod.
 */

/** Who issues the receipt: every field is optional text and a blank one is not printed. */
export interface ReceiptShop {
  /** An image at the top (a data URL, already small and in grey tones); empty for none. */
  logo: string;
  /** The title: the name of the business. */
  name: string;
  address: string;
  taxId: string;
  /** A closing line ("Gracias por su compra"). */
  footer: string;
  /** Days after the sale during which a gift receipt is accepted for an exchange; 0 for no limit. */
  giftDays: number;
  /** A note of the gift receipt ("Cambios con este ticket"), in Markdown; blank is not printed. */
  giftNote: string;
  /** Days a voucher can be spent after it is issued; 0 for no limit. */
  voucherDays: number;
  /** A note of the voucher ("No canjeable por dinero"), in Markdown; blank is not printed. */
  voucherNote: string;
}

/** How long a voucher lasts until the shop sets its own period: about six months. */
export const DEFAULT_VOUCHER_DAYS = 180;

/** The longest a voucher can be set to last: five years. */
export const MAX_VOUCHER_DAYS = 1825;

/** How long the free texts of a receipt (address, footer, notes) can be, in Markdown. */
export const RECEIPT_TEXT_MAX = 1000;

/** The exchange period a shop starts with, until it sets its own. */
export const DEFAULT_GIFT_DAYS = 15;

/** The longest exchange period a gift receipt can be given: a year. */
export const MAX_GIFT_DAYS = 365;

export const EMPTY_SHOP: ReceiptShop = {
  logo: '',
  name: '',
  address: '',
  taxId: '',
  footer: '',
  giftDays: DEFAULT_GIFT_DAYS,
  giftNote: '',
  voucherDays: DEFAULT_VOUCHER_DAYS,
  voucherNote: '',
};

/** A logo is only ever an inline image: anything else is dropped before it reaches a page. */
export const LOGO_PATTERN = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

/**
 * What the server keeps of a logo: a PNG at most this many pixels on each side and this many bytes
 * (the web scales and re-encodes before sending; the server only refuses what goes past these).
 */
export const LOGO_MAX_PIXELS = 384;
export const LOGO_MAX_STORED_BYTES = 48 * 1024;

/** Paper widths of thermal rolls, in millimetres. */
export const PAPER_WIDTHS = [58, 80] as const;
export type PaperWidth = (typeof PAPER_WIDTHS)[number];
