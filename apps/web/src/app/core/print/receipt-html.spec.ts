import { buildReceipt, type Ticket } from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import { copiesOf, receiptHtml, type ReceiptFormat } from './receipt-html';

const format: ReceiptFormat = {
  money: (cents) => `${(cents / 100).toFixed(2).replace('.', ',')} €`,
  date: () => '19 nov 2026, 10:30',
};

const ticket: Ticket = {
  id: 'a'.repeat(24),
  number: 12,
  lines: [
    { productId: 'b'.repeat(24), name: 'Agua <b>fría</b> & más', quantity: 3, unitPriceCents: 120 },
    { productId: 'c'.repeat(24), name: 'Café', quantity: 1, unitPriceCents: 250 },
  ],
  totalCents: 610,
  createdAt: '2026-11-19T10:30:00.000Z',
};

const shop = {
  logo: '',
  name: 'Tienda Ray',
  address: 'Calle Mayor 1',
  taxId: 'B123',
  footer: 'Gracias',
  giftDays: 15,
  giftNote: '',
  voucherDays: 180,
  voucherNote: '',
};

describe('receiptHtml', () => {
  it('draws the number, date, lines, units and total', () => {
    const html = receiptHtml(buildReceipt(ticket, shop), 80, format);
    expect(html).toContain('Factura simplificada');
    expect(html).toContain('N.º 000012');
    expect(html).toContain('Fecha de expedición: 19 nov 2026, 10:30');
    expect(html).toContain('19 nov 2026, 10:30');
    expect(html).toContain('3 × 1,20 €');
    expect(html).toContain('3,60 €');
    expect(html).toContain('4 artículos');
    expect(html).toContain('6,10 €');
  });

  describe('with gift vouchers', () => {
    const giftVouchers = [
      { code: 'VL-AAAAAA', amountCents: 5000, expiresAt: '2027-05-18T10:30:00.000Z' },
      { code: 'VL-BBBBBB', amountCents: 2000, expiresAt: null },
    ];
    const print = (sold: Ticket) => {
      const receipt = buildReceipt(sold, shop);
      const html = receiptHtml(receipt, 80, format, { copies: copiesOf(receipt) });
      return [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('.copy')].map(
        (copy) => copy.textContent!.replace(/\s+/g, ' '),
      );
    };

    it('prints a paper for each, and what was paid outside the total of the goods', () => {
      const papers = print({ ...ticket, giftVouchers, payment: 'cash' });
      expect(papers).toHaveLength(3);
      expect(papers[0]).toContain('Factura simplificada');
      expect(papers[0]).toContain('TOTAL6,10 €');
      expect(papers[0]).toContain('Cheque regalo VL-AAAAAA50,00 €');
      expect(papers[0]).toContain('A pagar76,10 €');
      expect(papers[1]).toContain('VL-AAAAAA');
      expect(papers[1]).toContain('IMPORTE50,00 €');
      expect(papers[1]).toContain('Válido hasta');
      expect(papers[2]).toContain('VL-BBBBBB');
      expect(papers[2]).toContain('Sin caducidad');
    });

    it('is a proof of payment, not an invoice, when nothing else was sold', () => {
      const [paper] = print({
        ...ticket,
        lines: [],
        totalCents: 0,
        giftVouchers,
        payment: 'card',
      });
      expect(paper).toContain('Justificante de pago');
      expect(paper).not.toContain('Factura');
      expect(paper).not.toContain('Cuota');
      expect(paper).not.toContain('0 artículos');
      expect(paper).toContain('A pagar70,00 €');
      expect(paper).toContain('Pagado con tarjeta70,00 €');
    });
  });

  it('says how the till took it, with what was handed over and the change', () => {
    const card = receiptHtml(buildReceipt({ ...ticket, payment: 'card' }, shop), 80, format);
    expect(card).toContain('Pagado con tarjeta');
    expect(card).not.toContain('Cambio<');

    const cash = receiptHtml(
      buildReceipt({ ...ticket, payment: 'cash', cashGivenCents: 1000 }, shop),
      80,
      format,
    );
    expect(cash).toContain('<span>Pagado en efectivo</span><span>6,10 €</span>');
    expect(cash).toContain('<span>Entregado</span><span>10,00 €</span>');
    expect(cash).toContain('<span>Cambio</span><span>3,90 €</span>');
  });

  it('prints the shop header and footer only when they are filled', () => {
    const full = receiptHtml(buildReceipt(ticket, shop), 80, format);
    expect(full).toContain('<h1>Tienda Ray</h1>');
    expect(full).toContain('NIF B123');
    expect(full).toContain('<footer class="md"><p>Gracias</p></footer>');
    // The logo takes at most 80 % of the roll, a little under the full width.
    expect(full).toContain('.logo { display: block; max-width: 80%;');

    const bare = receiptHtml(
      buildReceipt(ticket, {
        logo: '',
        name: '',
        address: '',
        taxId: '',
        footer: '',
        giftDays: 15,
        giftNote: '',
        voucherDays: 180,
        voucherNote: '',
      }),
      80,
      format,
    );
    expect(bare).not.toContain('<header>');
    expect(bare).not.toContain('<footer');
  });

  it('draws the logo above the title, only when it is an inline image', () => {
    const logo = 'data:image/png;base64,iVBORw0KGgo=';
    const html = receiptHtml(buildReceipt(ticket, { ...shop, logo }), 80, format);
    expect(html).toContain(`<img class="logo" alt="" src="${logo}">`);
    expect(html.indexOf('class="logo"')).toBeLessThan(html.indexOf('<h1>'));

    const other = receiptHtml(
      buildReceipt(ticket, { ...shop, logo: 'https://x.test/a.png' }),
      80,
      format,
    );
    expect(other).not.toContain('<img');
  });

  it('prints the black-and-white copy of the logo one pixel per dot', () => {
    const logo = 'data:image/png;base64,iVBORw0KGgo=';
    const printLogo = { src: 'data:image/png;base64,bw', widthDots: 384 };
    const html = receiptHtml(buildReceipt(ticket, { ...shop, logo }), 80, format, { printLogo });
    expect(html).toContain('src="data:image/png;base64,bw" style="width:48mm"');
    expect(html).not.toContain(logo);
    expect(html).toContain('image-rendering: pixelated');

    const none = receiptHtml(buildReceipt(ticket, shop), 80, format, { printLogo });
    expect(none).not.toContain('<img');
  });

  it('escapes what the user wrote', () => {
    const html = receiptHtml(buildReceipt(ticket, shop), 80, format);
    expect(html).not.toContain('<b>fría</b>');
    expect(html).toContain('Agua &lt;b&gt;fría&lt;/b&gt; &amp; más');
  });

  it('sizes the page to the roll', () => {
    expect(receiptHtml(buildReceipt(ticket, shop), 80, format)).toContain('size: 80mm auto');
    expect(receiptHtml(buildReceipt(ticket, shop), 58, format)).toContain('size: 58mm auto');
  });

  it('draws the text with the option chosen, bold by default', () => {
    const receipt = buildReceipt(ticket, shop);
    expect(receiptHtml(receipt, 80, format)).toContain("font: bold 12px/1.35 'Courier New'");
    expect(receiptHtml(receipt, 80, format, { text: 'consolas' })).toContain(
      'font: 12px/1.35 Consolas',
    );
    expect(receiptHtml(receipt, 80, format, { text: 'large' })).toContain(
      "font: 13px/1.35 'Courier New'",
    );
  });

  it('says "artículo" for a single unit', () => {
    const one = { ...ticket, lines: [ticket.lines[1]!], totalCents: 250 };
    expect(receiptHtml(buildReceipt(one, shop), 80, format)).toContain('1 artículo');
  });

  describe('exchange', () => {
    const exchange: Ticket = {
      ...ticket,
      lines: [ticket.lines[1]!],
      returns: [
        {
          productId: 'b'.repeat(24),
          name: 'Disco',
          quantity: 1,
          unitPriceCents: 100,
          restock: true,
        },
      ],
      exchangeOf: { ticketId: 'e'.repeat(24), number: 9 },
      totalCents: 150,
    };

    it('lists what was given back, with what is new and what was returned', () => {
      const html = receiptHtml(buildReceipt(exchange, shop), 80, format);
      expect(html).toContain('Cambio');
      expect(html).toContain('Devolución del ticket n.º 000009');
      expect(html).toContain('Disco');
      expect(html).toContain('−1,00 €');
      expect(html).toContain('Artículos nuevos');
      expect(html).toContain('2,50 €');
      expect(html).toContain('1,50 €');
    });

    it('does not print the returns on the gift copy', () => {
      const html = receiptHtml(
        buildReceipt({ ...exchange, giftCode: 'RG-AAAAAA' }, shop),
        80,
        format,
        {
          copies: ['gift'],
        },
      );
      expect(html).not.toContain('Devolución');
      expect(html).not.toContain('Disco');
    });

    it('prints nothing of the sort on a plain ticket', () => {
      expect(receiptHtml(buildReceipt(ticket, shop), 80, format)).not.toContain('Devolución');
    });
  });

  describe('rectifying invoice', () => {
    const withDay = { ...format, day: () => '6 dic 2026' };
    const refund: Ticket = {
      ...ticket,
      number: 1,
      series: 'R',
      lines: [],
      returns: [
        {
          productId: 'b'.repeat(24),
          name: 'Disco',
          quantity: 1,
          unitPriceCents: 1210,
          restock: true,
        },
      ],
      rectifies: { ticketId: 'e'.repeat(24), number: 123, createdAt: '2026-12-06T10:00:00.000Z' },
      totalCents: -1210,
      payment: 'cash',
    };

    it('names itself, the ticket it corrects and the date of that ticket', () => {
      const html = receiptHtml(buildReceipt(refund, shop), 80, withDay);
      expect(html).toContain('<p class="kind">Factura rectificativa</p>');
      expect(html).not.toContain('Factura simplificada');
      expect(html).toContain('N.º R-000001');
      expect(html).toContain('Rectifica al ticket n.º 000123 del 6 dic 2026');
      expect(html).toContain('<title>Factura rectificativa n.º R-000001</title>');
    });

    it('takes the removed lines off and says what goes back, and how', () => {
      const html = receiptHtml(buildReceipt(refund, shop), 80, withDay);
      expect(html).toContain('<p class="sub">Se quita</p>');
      expect(html).toContain('−12,10 €');
      expect(html).not.toContain('<p class="sub">Se añade</p>');
      expect(html).toContain('<span>A devolver</span><span>12,10 €</span>');
      expect(html).toContain('<span>Devuelto en efectivo</span><span>12,10 €</span>');
      expect(html).not.toContain('artículos');

      const card = receiptHtml(buildReceipt({ ...refund, payment: 'card' }, shop), 80, withDay);
      expect(card).toContain('Devuelto a la tarjeta');
    });

    it('lists what is added and charges the difference', () => {
      const charge: Ticket = {
        ...refund,
        lines: [{ productId: 'd'.repeat(24), name: 'Vinilo', quantity: 1, unitPriceCents: 1610 }],
        totalCents: 400,
      };
      const html = receiptHtml(buildReceipt(charge, shop), 80, withDay);
      expect(html).toContain('<p class="sub">Se añade</p>');
      expect(html).toContain('<span>A pagar</span><span>4,00 €</span>');
      expect(html).toContain('<span>Pagado en efectivo</span><span>4,00 €</span>');
    });
  });

  describe('voucher', () => {
    const day = { ...format, day: () => '2 jun 2027' };
    const issued: Ticket = {
      ...ticket,
      totalCents: -2500,
      voucherIssued: {
        code: 'VL-4M8T2Q',
        amountCents: 2500,
        expiresAt: '2027-06-02T10:00:00.000Z',
      },
    };
    const voucherShop = { ...shop, voucherNote: 'No canjeable por dinero' };

    it('prints the voucher with its code, amount, expiry and note, and no lines', () => {
      const html = receiptHtml(buildReceipt(issued, voucherShop), 80, day, { copies: ['voucher'] });
      expect(html).toContain('<title>Vale');
      expect(html).toContain('VL-4M8T2Q');
      expect(html).toContain('IMPORTE');
      expect(html).toContain('25,00 €');
      expect(html).toContain('Válido hasta el 2 jun 2027');
      expect(html).toContain('No canjeable por dinero');
      expect(html).toContain('Emitido con el ticket n.º 000012');
      expect(html).not.toContain('Café');
    });

    it('says when it does not expire', () => {
      const forever = { ...issued, voucherIssued: { ...issued.voucherIssued!, expiresAt: null } };
      const html = receiptHtml(buildReceipt(forever, shop), 80, day, { copies: ['voucher'] });
      expect(html).toContain('Sin caducidad');
    });

    it('tells on the customer copy what was left in a voucher and that nothing is paid', () => {
      const html = receiptHtml(buildReceipt(issued, shop), 80, format);
      expect(html).toContain('A favor del cliente, en vale VL-4M8T2Q');
      expect(html).toContain('A pagar');
      expect(html).toContain('0,00 €');
    });

    it('tells what a voucher paid, what it kept and what the till took', () => {
      const paid: Ticket = {
        ...ticket,
        voucherPaid: { code: 'VL-AAAAAA', amountCents: 400, balanceCents: 100 },
      };
      const html = receiptHtml(buildReceipt(paid, shop), 80, format);
      expect(html).toContain('Pagado con vale VL-AAAAAA');
      expect(html).toContain('−4,00 €');
      expect(html).toContain('Saldo que queda en el vale');
      expect(html).toContain('1,00 €');
      expect(html).toContain('2,10 €');
    });

    it('lists the copies a ticket prints', () => {
      expect(copiesOf(buildReceipt(ticket, shop))).toEqual(['customer']);
      expect(copiesOf(buildReceipt({ ...issued, giftCode: 'RG-AAAAAA' }, shop))).toEqual([
        'customer',
        'gift',
        'voucher',
      ]);
    });
  });

  describe('gift copy', () => {
    const giftTicket: Ticket = { ...ticket, giftCode: 'RG-7K3Q9X' };
    const giftShop = { ...shop, giftDays: 15, giftNote: 'Cambios con este ticket' };
    const day = { ...format, day: () => '19 nov 2026' };
    const copies = (html: string) => html.split('<section class="copy').length - 1;

    it('prints the customer copy alone by default', () => {
      const html = receiptHtml(buildReceipt(giftTicket, giftShop), 80, format);
      expect(copies(html)).toBe(1);
      expect(html).toContain('Factura simplificada');
      expect(html).toContain('Ticket regalo: RG-7K3Q9X');
    });

    it('draws the gift copy with the items and the code but no prices', () => {
      const html = receiptHtml(buildReceipt(giftTicket, giftShop), 80, day, { copies: ['gift'] });
      expect(html).toContain('Ticket regalo');
      expect(html).toContain('RG-7K3Q9X');
      expect(html).toContain('Fecha de compra: 19 nov 2026');
      expect(html).toContain('Cambios hasta el 19 nov 2026');
      expect(html).toContain('Cambios con este ticket');
      expect(html).toContain('× 3');
      expect(html).toContain('Café');
      expect(html).not.toContain('Factura simplificada');
      for (const price of ['1,20', '3,60', '6,10', 'TOTAL', 'IVA']) {
        expect(html).not.toContain(price);
      }
    });

    it('leaves out the invoice customer and the limit when there is none', () => {
      const customer = { name: 'Ana', taxId: 'X1', address: 'Calle 2' };
      const receipt = buildReceipt({ ...giftTicket, customer }, { ...giftShop, giftDays: 0 });
      const html = receiptHtml(receipt, 80, day, { copies: ['gift'] });
      expect(html).not.toContain('Ana');
      expect(html).not.toContain('Cambios hasta');
    });

    it('puts a page break between the two copies', () => {
      const html = receiptHtml(buildReceipt(giftTicket, giftShop), 80, format, {
        copies: ['customer', 'gift'],
      });
      expect(copies(html)).toBe(2);
      expect(html).toContain('.copy + .copy { break-before: page;');
      expect(html.indexOf('Factura simplificada')).toBeLessThan(html.indexOf('Fecha de compra'));
    });
  });
});
