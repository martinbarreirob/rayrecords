import { Injectable, inject } from '@angular/core';
import {
  buildReceipt,
  DEFAULT_TIME_ZONE,
  type CashClose,
  type Ticket,
  type Voucher,
} from '@rayrecords/shared';
import { cashCloseHtml } from './cash-close-html';
import { voucherHtml } from './voucher-html';
import { formatCents } from '../format';
import { BusinessStore } from '../business/business.store';
import { PrintSettingsStore } from './print-settings';
import { DOTS_PER_MM, printableLogo, type PrintableLogo } from './printable-logo';
import {
  LOGO_WIDTH_SHARE,
  PRINTABLE_MM,
  copiesOf,
  receiptHtml,
  type ReceiptCopy,
  type ReceiptFormat,
} from './receipt-html';

/** A frame that never gets its `afterprint` (the dialog was closed some odd way) is removed anyway. */
const FRAME_LIFETIME_MS = 60_000;

const DATE = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: DEFAULT_TIME_ZONE,
});

const DAY = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: DEFAULT_TIME_ZONE,
});

/** The language of a receipt: euros and the date of the app's time zone. */
export const RECEIPT_FORMAT: ReceiptFormat = {
  money: formatCents,
  date: (iso) => DATE.format(new Date(iso)).replace(/\./g, ''),
  day: (iso) => DAY.format(new Date(iso)).replace(/\./g, ''),
};

/**
 * Prints a ticket as a receipt with the browser's own print: the receipt goes into a hidden frame
 * and that frame is printed, so the app's page is never touched. The roll's width is in the
 * receipt's `@page`; the driver chosen in the print dialog does the rest. A thermal printer that
 * needs raw ESC/POS (cutter, cash drawer) would be another implementation of `print`.
 *
 * The logo is first dithered to pure black and white at the head's own resolution: the drivers of
 * receipt printers drop greys, so the stored greyscale logo shows on screen but prints blank.
 */
@Injectable({ providedIn: 'root' })
export class TicketPrinter {
  private readonly settings = inject(PrintSettingsStore);
  private readonly business = inject(BusinessStore);

  /**
   * Prints every copy of a ticket in one job: the one the customer keeps, with prices (and the
   * invoice data, if they asked for one), the gift copy without them on a gift sale, the voucher when
   * an exchange left something in the customer's favour and the gift vouchers sold. A `reprint` (from
   * Tickets) leaves the vouchers out: they may be partly spent by now, and a second paper with the
   * first amount would mislead. `only` prints that one copy and nothing else: what a customer asks for at the counter
   * ("another ticket", "a gift receipt").
   */
  print(
    ticket: Ticket,
    { reprint = false, only }: { reprint?: boolean; only?: ReceiptCopy } = {},
  ): void {
    const { width, text } = this.settings.settings();
    const receipt = buildReceipt(ticket, this.business.business());
    const logo: Promise<PrintableLogo | undefined> = receipt.shop.logo
      ? printableLogo(
          receipt.shop.logo,
          // Drawn at the head's dots at the logo's own width, never stretched afterwards.
          Math.floor(PRINTABLE_MM[width] * DOTS_PER_MM * LOGO_WIDTH_SHARE),
        ).catch(() => undefined)
      : Promise.resolve(undefined);
    void logo.then((printLogo) =>
      this.printHtml(
        receiptHtml(receipt, width, RECEIPT_FORMAT, {
          text,
          printLogo,
          copies: only
            ? [only]
            : copiesOf(receipt).filter(
                (copy) => !reprint || (copy !== 'voucher' && copy !== 'giftVouchers'),
              ),
        }),
      ),
    );
  }

  /** The report of a cash close («Z»), on the same roll and with the same text as the receipts. */
  printCashClose(close: CashClose): void {
    const { width, text } = this.settings.settings();
    this.printHtml(cashCloseHtml(close, this.business.business(), width, RECEIPT_FORMAT, text));
  }

  /** A voucher printed on its own: a compensation one, or a gift one whose paper is asked again. */
  printVoucher(voucher: Voucher): void {
    const { width, text } = this.settings.settings();
    this.printHtml(voucherHtml(voucher, this.business.business(), width, RECEIPT_FORMAT, text));
  }

  private printHtml(html: string): void {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    // Not `visibility:hidden` nor 0 × 0: the browser skips decoding the pictures of a frame it
    // considers invisible and the logo would print as a blank gap.
    frame.style.cssText =
      'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
    const remove = () => frame.remove();
    frame.addEventListener(
      'load',
      () => {
        const view = frame.contentWindow;
        if (!view) return remove();
        // `load` does not mean the logo is decoded: printing before that leaves it out.
        const images = Array.from(view.document?.images ?? []);
        void Promise.all(images.map((image) => image.decode().catch(() => undefined))).then(() => {
          view.addEventListener('afterprint', remove, { once: true });
          view.focus();
          view.print();
        });
      },
      { once: true },
    );
    setTimeout(remove, FRAME_LIFETIME_MS);
    frame.srcdoc = html;
    document.body.appendChild(frame);
  }
}
