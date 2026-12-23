import type { PaperWidth, ReceiptShop, Voucher } from '@rayrecords/shared';
import {
  DEFAULT_RECEIPT_TEXT,
  GIFT_VOUCHER_TITLE,
  rollStyles,
  type ReceiptFormat,
  type ReceiptText,
} from './receipt-html';
import { escapeHtml, receiptMarkdown } from './receipt-markdown';

/** The title of a voucher made by hand: given to the customer, not left by an exchange. */
export const COMPENSATION_VOUCHER_TITLE = 'Vale de compensación';

/**
 * A voucher as a standalone HTML page for the receipt roll: who issues it, its code in large type,
 * the amount, until when it is accepted, the shop's voucher note and its closing line. A
 * compensation one has no ticket behind it, so it is printed on its own; a gift one, when its paper
 * is asked for again. Every text from the user is escaped;
 * nothing depends on the app's styles.
 */
export function voucherHtml(
  voucher: Voucher,
  shop: Pick<ReceiptShop, 'name' | 'address' | 'taxId' | 'footer' | 'voucherNote'>,
  width: PaperWidth,
  format: ReceiptFormat,
  text: ReceiptText = DEFAULT_RECEIPT_TEXT,
): string {
  const title = voucher.gift ? GIFT_VOUCHER_TITLE : COMPENSATION_VOUCHER_TITLE;
  const money = (cents: number) => escapeHtml(format.money(cents));
  const day = format.day ?? format.date;
  const markdown = (cls: string, source: string, tag = 'div') =>
    source.trim() ? `<${tag} class="${cls}">${receiptMarkdown(source)}</${tag}>` : '';
  const header = [
    shop.name.trim() && `<h1>${escapeHtml(shop.name.trim())}</h1>`,
    markdown('md', shop.address),
    shop.taxId.trim() && `<p>NIF ${escapeHtml(shop.taxId.trim())}</p>`,
  ]
    .filter(Boolean)
    .join('');

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>${title} ${escapeHtml(voucher.code)}</title>
<style>${rollStyles(width, text)}
  .code { margin: 0 0 3mm; text-align: center; font-size: 18px; font-weight: bold; letter-spacing: 1px; }
  .code span { display: block; font-size: 12px; letter-spacing: 0; }
  .total { display: flex; justify-content: space-between; margin-top: 3mm; padding-top: 2mm; border-top: 1px dashed #000; font-size: 15px; font-weight: bold; }
  .note { margin: 3mm 0 0; text-align: center; overflow-wrap: anywhere; }
  footer { margin-top: 4mm; text-align: center; }
  .md p { margin: 0; overflow-wrap: anywhere; }
  .md p + p { margin-top: 1mm; }
  .md .md-h { font-size: 1.15em; font-weight: bold; }
  .md .md-li + p:not(.md-li), .md p:not(.md-li) + .md-li { margin-top: 1mm; }
  .md .md-li + .md-li { margin-top: 0; }
  .md hr { margin: 1.5mm 0; border: 0; border-top: 1px dashed #000; }
</style>
</head>
<body>
<header>${header}</header>
<div class="meta">
  <p class="kind">${title}</p>
  <p>Fecha: ${escapeHtml(day(voucher.createdAt))}</p>
  <p>${voucher.expiresAt ? `Válido hasta el ${escapeHtml(day(voucher.expiresAt))}` : 'Sin caducidad'}</p>
</div>
<p class="code"><span>Código</span>${escapeHtml(voucher.code)}</p>
<div class="total"><span>IMPORTE</span><span>${money(voucher.amountCents)}</span></div>
<p class="note">Se puede gastar en una o varias compras hasta agotar el saldo.</p>
${markdown('note md', shop.voucherNote)}
${markdown('md', shop.footer, 'footer')}
</body>
</html>`;
}
