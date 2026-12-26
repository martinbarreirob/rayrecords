import { ticketNumberLabel, type PaperWidth, type Receipt } from '@rayrecords/shared';
import { DOTS_PER_MM, type PrintableLogo } from './printable-logo';
import { escapeHtml, receiptMarkdown } from './receipt-markdown';

/** How the numbers and the date of a receipt are written (the printer does not know the locale). */
export interface ReceiptFormat {
  money: (cents: number) => string;
  date: (iso: string) => string;
  /** The date without the time (the gift receipt's purchase and exchange dates); `date` if missing. */
  day?: (iso: string) => string;
}

/** The logo takes at most this share of the printable width, so it does not crowd the header. */
export const LOGO_WIDTH_SHARE = 0.8;

/** Printable width of each roll, in mm: the paper minus the margins the heads cannot reach. */
export const PRINTABLE_MM: Record<PaperWidth, number> = { 58: 48, 80: 72 };

/**
 * How the text of a receipt is drawn. Cheap thermal drivers drop the grey edges of thin strokes, so
 * a thin font prints faded; each option thickens the text in one way, to be compared on paper.
 */
export const RECEIPT_TEXTS = ['bold', 'consolas', 'large'] as const;
export type ReceiptText = (typeof RECEIPT_TEXTS)[number];
export const DEFAULT_RECEIPT_TEXT: ReceiptText = 'bold';

/** Name of each text option in the settings dialog. */
export const RECEIPT_TEXT_LABELS: Record<ReceiptText, string> = {
  bold: 'Negrita',
  consolas: 'Consolas',
  large: 'Más grande',
};

/** The body font of each option: weight, size and family. */
export const TEXT_FONTS: Record<ReceiptText, string> = {
  bold: "bold 12px/1.35 'Courier New', ui-monospace, monospace",
  consolas: "12px/1.35 Consolas, 'Lucida Console', ui-monospace, monospace",
  large: "13px/1.35 'Courier New', ui-monospace, monospace",
};

/**
 * The stylesheet every page for the roll starts from (receipts and the «Z» of a close): the page
 * sized to the roll, black on white in the chosen text, the shop's header, the dashed block of
 * details (`.meta`), the section titles (`.sub`), the label-and-amount rows (`.sums`) and the VAT
 * table. Each page adds its own rules after it.
 */
export function rollStyles(width: PaperWidth, text: ReceiptText): string {
  return `
  @page { size: ${width}mm auto; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #fff; color: #000; }
  body {
    width: ${PRINTABLE_MM[width]}mm;
    margin: 0 auto;
    padding: 4mm 0;
    font: ${TEXT_FONTS[text]};
  }
  h1 { margin: 0 0 1mm; font-size: 15px; text-align: center; }
  header p { margin: 0; text-align: center; }
  .meta { margin: 3mm 0; padding: 2mm 0; border-top: 1px dashed #000; border-bottom: 1px dashed #000; }
  .meta p { margin: 0; }
  .meta .kind { font-weight: bold; text-transform: uppercase; }
  .sub { margin: 3mm 0 1mm; font-weight: bold; }
  .sums { display: flex; justify-content: space-between; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 0; text-align: right; font-weight: inherit; }
  th:first-child, td:first-child { text-align: left; }
  thead th { border-bottom: 1px dashed #000; }`;
}

/** A row of the roll: a label on the left and its amount on the right; `cls` adds its variants. */
export function sumsRow(label: string, value: string, cls = ''): string {
  return `<div class="sums${cls && ` ${cls}`}"><span>${label}</span><span>${value}</span></div>`;
}

/** What a receipt is drawn with besides its data: the text option and, for the printer, the logo. */
export interface ReceiptOptions {
  text?: ReceiptText;
  /** The logo's black-and-white copy, drawn one pixel per dot of the head instead of the shop's. */
  printLogo?: PrintableLogo;
  /**
   * What goes on paper, in order: the copy the customer keeps (`customer`, the default), the gift
   * copy without prices (`gift`), the voucher an exchange left (`voucher`) and the gift vouchers sold
   * (`giftVouchers`, a paper each). Each one is its own page, so the driver cuts between them.
   */
  copies?: ReceiptCopy[];
}

export type ReceiptCopy = 'customer' | 'gift' | 'voucher' | 'giftVouchers';

/** The copies a ticket prints: always the customer's, then the gift one and the vouchers it has. */
export function copiesOf(
  receipt: Pick<Receipt, 'gift' | 'voucherIssued' | 'giftVouchers'>,
): ReceiptCopy[] {
  return [
    'customer',
    ...(receipt.gift ? (['gift'] as const) : []),
    ...(receipt.voucherIssued ? (['voucher'] as const) : []),
    ...(receipt.giftVouchers.length ? (['giftVouchers'] as const) : []),
  ];
}

/** What a receipt is called: a sales ticket is, in law, a simplified invoice. */
export const RECEIPT_TITLE = 'Factura simplificada';

/**
 * What a rectifying invoice (series R) is called: it corrects a ticket already issued, which is
 * never changed.
 */
export const RECTIFICATION_TITLE = 'Factura rectificativa';

/** The title of the gift copy: it is not a tax document, only a proof of what was bought. */
export const GIFT_TITLE = 'Ticket regalo';

/** The title of a gift voucher: paid in advance, for someone to spend in the shop. */
export const GIFT_VOUCHER_TITLE = 'Cheque regalo';

/**
 * What a ticket that only sold gift vouchers is called: no goods were sold yet, so it is no invoice,
 * only the proof of what was paid.
 */
export const PAYMENT_PROOF_TITLE = 'Justificante de pago';

/** The title of the voucher copy: a balance to spend in the shop, not money. */
export const VOUCHER_TITLE = 'Vale';

/**
 * The receipt as a standalone HTML page sized to a thermal roll: `@page` takes the roll's width and
 * an automatic height, so the driver cuts where the content ends. Every text from the user is
 * escaped. Nothing here depends on the app's styles: the page is printed from an empty frame.
 *
 * It carries what a simplified invoice needs: who issues it and their tax id, its number, the
 * issue date, each item with its reference, unit price, VAT rate and VAT amount, quantity and
 * total, and the base and the VAT of each rate. With a customer on it (they asked for an invoice)
 * their name, tax id and address are printed too.
 */
export function receiptHtml(
  receipt: Receipt,
  width: PaperWidth,
  format: ReceiptFormat,
  { text = DEFAULT_RECEIPT_TEXT, printLogo, copies = ['customer'] }: ReceiptOptions = {},
): string {
  const { shop } = receipt;
  const money = (cents: number) => escapeHtml(format.money(cents));
  const day = format.day ?? format.date;
  const logo = !shop.logo
    ? ''
    : printLogo
      ? `<img class="logo print" alt="" src="${escapeHtml(printLogo.src)}" style="width:${printLogo.widthDots / DOTS_PER_MM}mm">`
      : `<img class="logo" alt="" src="${escapeHtml(shop.logo)}">`;
  const header = [
    logo,
    shop.name && `<h1>${escapeHtml(shop.name)}</h1>`,
    shop.address && `<div class="md">${receiptMarkdown(shop.address)}</div>`,
    shop.taxId && `<p>NIF ${escapeHtml(shop.taxId)}</p>`,
  ].filter(Boolean);
  // The same on every copy: drawn once.
  const headerHtml = header.length ? `<header>${header.join('')}</header>` : '';
  const footerHtml = shop.footer
    ? `<footer class="md">${receiptMarkdown(shop.footer)}</footer>`
    : '';
  const unitsHtml =
    receipt.rectifies && receipt.units === 0
      ? ''
      : `<p class="units">${receipt.units} ${receipt.units === 1 ? 'artículo' : 'artículos'}</p>`;
  const note = (text: string) =>
    text ? `<div class="note md">${receiptMarkdown(text)}</div>` : '';

  /** One item: its name and reference, then what the copy shows of it (prices, or only units). */
  const item = (line: { name: string; sku: string }, rest: string) => `
    <li>
      <span class="name">${escapeHtml(line.name)}</span>${
        line.sku ? `\n      <span class="ref">Ref. ${escapeHtml(line.sku)}</span>` : ''
      }${rest}
    </li>`;
  const calc = (line: { quantity: number; unitPriceCents: number }) =>
    `\n      <span class="calc">${line.quantity} × ${money(line.unitPriceCents)}</span>`;

  const lines = receipt.lines
    .map((line) =>
      item(
        line,
        `${calc(line)}
      <span class="amount">${money(line.totalCents)}</span>
      <span class="tax">IVA ${line.vatRate} %: ${money(line.vatCents)}</span>`,
      ),
    )
    .join('');

  const returned = receipt.returns
    .map((line) =>
      item(line, `${calc(line)}\n      <span class="amount">−${money(line.totalCents)}</span>`),
    )
    .join('');
  const exchangeBlock = receipt.exchangeOf
    ? `
<p class="sub">Devolución del ticket n.º ${ticketNumberLabel(receipt.exchangeOf.number)}</p>
<ul>${returned}
</ul>
${sumsRow('Artículos nuevos', money(receipt.newCents))}
${sumsRow('Devuelto', `−${money(receipt.returnedCents)}`)}`
    : '';
  // A rectifying invoice: what comes off the ticket (negative) and what is added, then both sums.
  const items = receipt.rectifies
    ? [
        receipt.returns.length &&
          `
<p class="sub">Se quita</p>
<ul>${returned}
</ul>`,
        receipt.lines.length &&
          `
<p class="sub">Se añade</p>
<ul>${lines}
</ul>`,
        `
${sumsRow('Se añade', money(receipt.newCents))}`,
        `
${sumsRow('Se quita', `−${money(receipt.returnedCents)}`)}`,
      ]
        .filter(Boolean)
        .join('')
    : `
<ul>${lines}
</ul>${exchangeBlock}`;

  const vat = receipt.vat
    .map(
      (row) => `
    <tr><td>${row.rate} %</td><td>${money(row.baseCents)}</td><td>${money(row.vatCents)}</td></tr>`,
    )
    .join('');

  const { customer } = receipt;
  const customerBlock = customer
    ? `
<div class="customer">
  <p class="label">Cliente</p>
  <p>${escapeHtml(customer.name)}</p>
  <p>NIF ${escapeHtml(customer.taxId)}</p>
  <p>${escapeHtml(customer.address)}</p>
</div>`
    : '';

  /** Only gift vouchers: nothing sold, so neither lines, nor VAT, nor units to print. */
  const onlyVouchers =
    receipt.giftVouchers.length > 0 && !receipt.lines.length && !receipt.returns.length;
  const customerTitle = receipt.rectifies
    ? RECTIFICATION_TITLE
    : onlyVouchers
      ? PAYMENT_PROOF_TITLE
      : RECEIPT_TITLE;
  const rectifiesHtml = receipt.rectifies
    ? `\n  <p>Rectifica al ticket n.º ${ticketNumberLabel(receipt.rectifies.number)} del ${escapeHtml(day(receipt.rectifies.createdAt))}</p>`
    : '';

  /** Each copy: its title and how it is drawn. */
  const COPIES: Record<ReceiptCopy, { title: string; draw: () => string | string[] }> = {
    customer: { title: customerTitle, draw: customerCopy },
    gift: { title: GIFT_TITLE, draw: giftCopy },
    voucher: { title: VOUCHER_TITLE, draw: voucherCopy },
    giftVouchers: { title: GIFT_VOUCHER_TITLE, draw: giftVoucherCopies },
  };

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>${COPIES[copies[0] ?? 'customer'].title} n.º ${receipt.numberLabel}</title>
<style>${rollStyles(width, text)}
  .logo { display: block; max-width: ${LOGO_WIDTH_SHARE * 100}%; height: auto; margin: 0 auto 2mm; }
  .logo.print { image-rendering: pixelated; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .customer { margin: 0 0 3mm; padding-bottom: 2mm; border-bottom: 1px dashed #000; }
  .customer p { margin: 0; overflow-wrap: anywhere; }
  .customer .label { font-weight: bold; }
  ul { margin: 0; padding: 0; list-style: none; }
  li { display: grid; grid-template-columns: 1fr auto; margin-bottom: 1.5mm; }
  .name, .ref, .tax { grid-column: 1 / -1; overflow-wrap: anywhere; }
  .ref, .calc, .tax { padding-left: 2mm; }
  .amount { text-align: right; }
  .total { display: flex; justify-content: space-between; margin-top: 3mm; padding-top: 2mm; border-top: 1px dashed #000; font-size: 15px; font-weight: bold; }
  .included { margin: 0; text-align: right; }
  table { margin-top: 3mm; }
  .units { margin: 2mm 0 0; }
  footer { margin-top: 4mm; text-align: center; }
  .copy + .copy { break-before: page; page-break-before: always; }
  .code { margin: 0 0 3mm; text-align: center; font-size: 18px; font-weight: bold; letter-spacing: 1px; }
  .code span { display: block; font-size: 12px; letter-spacing: 0; }
  .note { margin: 3mm 0 0; text-align: center; overflow-wrap: anywhere; }
  .md p { margin: 0; overflow-wrap: anywhere; }
  .md p + p { margin-top: 1mm; }
  .md .md-h { font-size: 1.15em; font-weight: bold; }
  .md .md-li + p:not(.md-li), .md p:not(.md-li) + .md-li { margin-top: 1mm; }
  .md .md-li + .md-li { margin-top: 0; }
  .md hr { margin: 1.5mm 0; border: 0; border-top: 1px dashed #000; }
  .payment { margin-top: 2mm; }
  .sums span:first-child { overflow-wrap: anywhere; }
  .sums.due { margin-top: 1mm; font-weight: bold; }
</style>
</head>
<body>
${copies
  .flatMap((copy) => COPIES[copy].draw())
  .map((html) => `<section class="copy">${html}</section>`)
  .join('\n')}
</body>
</html>`;

  /**
   * The copy the customer keeps: every price, the VAT and, with an invoice, who it is made out to.
   * A rectifying invoice names the ticket it corrects and lists what comes off it and what is added.
   * The gift vouchers sold go after the goods, outside their total and their VAT.
   */
  function customerCopy(): string {
    const goods = onlyVouchers
      ? ''
      : `${items}
<div class="total"><span>TOTAL</span><span>${money(receipt.totalCents)}</span></div>
<p class="included">IVA incluido</p>`;
    const vatTable = onlyVouchers
      ? ''
      : `
<table>
  <thead><tr><th scope="col">IVA</th><th scope="col">Base</th><th scope="col">Cuota</th></tr></thead>
  <tbody>${vat}
  </tbody>
</table>
${unitsHtml}`;
    return `
${headerHtml}
<div class="meta">
  <p class="kind">${customerTitle}</p>
  <p>N.º ${receipt.numberLabel}</p>
  <p>Fecha de expedición: ${escapeHtml(format.date(receipt.createdAt))}</p>${rectifiesHtml}${
    receipt.exchangeOf ? '\n  <p class="kind">Cambio</p>' : ''
  }${receipt.gift ? `\n  <p>Ticket regalo: ${escapeHtml(receipt.gift.code)}</p>` : ''}
</div>${customerBlock}${goods}${payment()}${vatTable}${
      receipt.giftVouchers.length
        ? '\n<p class="note">El IVA de los cheques regalo se aplica al gastarlos.</p>'
        : ''
    }
${footerHtml}`;
  }

  /**
   * How the total was settled: what a voucher paid and what it kept, or the voucher an exchange
   * issued for what was left in the customer's favour, then what the till took; and how the till
   * took it, with what the customer handed over and the change when the cashier worked it out. A
   * rectifying invoice says what is left to pay, or to give back, and how it went back.
   */
  function payment(): string {
    const { voucherPaid, voucherIssued, payment: paid } = receipt;
    const rows: string[] = [];
    if (voucherPaid) {
      rows.push(
        sumsRow(
          `Pagado con ${voucherPaid.gift ? 'cheque regalo' : 'vale'} ${escapeHtml(voucherPaid.code)}`,
          `−${money(voucherPaid.amountCents)}`,
        ),
        sumsRow(
          `Saldo que queda en el ${voucherPaid.gift ? 'cheque' : 'vale'}`,
          money(voucherPaid.balanceCents),
        ),
      );
    }
    if (voucherIssued) {
      rows.push(
        sumsRow(
          `A favor del cliente, en vale ${escapeHtml(voucherIssued.code)}`,
          money(voucherIssued.amountCents),
        ),
      );
    }
    for (const voucher of receipt.giftVouchers) {
      rows.push(sumsRow(`Cheque regalo ${escapeHtml(voucher.code)}`, money(voucher.amountCents)));
    }
    const refund = receipt.dueCents < 0;
    if (rows.length || (receipt.rectifies && receipt.dueCents !== 0)) {
      rows.push(
        sumsRow(refund ? 'A devolver' : 'A pagar', money(Math.abs(receipt.dueCents)), 'due'),
      );
    }
    if (paid) {
      const label = refund
        ? paid.method === 'card'
          ? 'Devuelto a la tarjeta'
          : 'Devuelto en efectivo'
        : paid.method === 'card'
          ? 'Pagado con tarjeta'
          : 'Pagado en efectivo';
      rows.push(sumsRow(label, money(Math.abs(receipt.dueCents))));
      if (paid.givenCents !== null) {
        rows.push(sumsRow('Entregado', money(paid.givenCents)));
        rows.push(sumsRow('Cambio', money(paid.changeCents ?? 0)));
      }
    }
    if (!rows.length) return '';
    return `
<div class="payment">${rows.join('')}</div>`;
  }

  /** The voucher: what is left in the customer's favour after an exchange. */
  function voucherCopy(): string {
    return receipt.voucherIssued ? voucherPaper(VOUCHER_TITLE, receipt.voucherIssued) : '';
  }

  /** The gift vouchers sold, a paper each, to hand to whoever gets them. */
  function giftVoucherCopies(): string[] {
    return receipt.giftVouchers.map((voucher) => voucherPaper(GIFT_VOUCHER_TITLE, voucher));
  }

  /**
   * The paper of a voucher: its code to give at the till, its amount, until when it is accepted and
   * the ticket it came with.
   */
  function voucherPaper(
    title: string,
    voucher: { code: string; amountCents: number; expiresAt: string | null },
  ): string {
    return `
${headerHtml}
<div class="meta">
  <p class="kind">${title}</p>
  <p>Emitido con el ticket n.º ${receipt.numberLabel}</p>
  <p>Fecha: ${escapeHtml(day(receipt.createdAt))}</p>
  <p>${voucher.expiresAt ? `Válido hasta el ${escapeHtml(day(voucher.expiresAt))}` : 'Sin caducidad'}</p>
</div>
<p class="code"><span>Código</span>${escapeHtml(voucher.code)}</p>
<div class="total"><span>IMPORTE</span><span>${money(voucher.amountCents)}</span></div>
<p class="note">Se puede gastar en una o varias compras hasta agotar el saldo.</p>
${note(shop.voucherNote)}
${footerHtml}`;
  }

  /**
   * The gift copy: what was bought and how to find the ticket, with no price, VAT, total or customer
   * on it, so whoever is given it never sees what it cost. It says until when it is accepted.
   */
  function giftCopy(): string {
    const { gift } = receipt;
    const giftLines = receipt.lines
      .map((line) => item(line, `\n      <span class="amount">× ${line.quantity}</span>`))
      .join('');
    return `
${headerHtml}
<div class="meta">
  <p class="kind">${GIFT_TITLE}</p>
  <p>N.º ${receipt.numberLabel}</p>
  <p>Fecha de compra: ${escapeHtml(day(receipt.createdAt))}</p>${
    gift?.until ? `\n  <p>Cambios hasta el ${escapeHtml(day(gift.until))}</p>` : ''
  }
</div>
${gift ? `<p class="code"><span>Código</span>${escapeHtml(gift.code)}</p>` : ''}
<ul>${giftLines}
</ul>
${unitsHtml}
${note(shop.giftNote)}
${footerHtml}`;
  }
}
