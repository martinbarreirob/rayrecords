import { describe, expect, it } from 'vitest';
import { ticketDueCents } from './cash';
import {
  EMPTY_SHOP,
  buildReceipt,
  ticketNumberLabel,
  ticketRefs,
  deferredRefs,
  exactTicketNumber,
  normalizeCode,
  unitsLeft,
  voucherState,
  voidBlock,
  rectifyBlock,
  documentNumberLabel,
  exactRectificationNumber,
  expiryAfter,
  voidedLaterRefs,
} from './receipt';
import type { Ticket } from './schemas/sales';

const ticket: Ticket = {
  id: 'a'.repeat(24),
  number: 12,
  lines: [
    { productId: 'b'.repeat(24), name: ' Agua 50 cl ', quantity: 3, unitPriceCents: 120 },
    { productId: 'c'.repeat(24), name: 'Café', quantity: 1, unitPriceCents: 250 },
  ],
  totalCents: 610,
  createdAt: '2026-11-19T10:30:00.000Z',
};

describe('buildReceipt', () => {
  it('keeps an inline image as the logo and drops anything else', () => {
    const logo = 'data:image/png;base64,iVBORw0KGgo=';
    expect(buildReceipt(ticket, { ...EMPTY_SHOP, logo }).shop.logo).toBe(logo);
    for (const bad of [
      'https://example.com/a.png',
      'javascript:alert(1)',
      'data:text/html;base64,AAAA',
    ]) {
      expect(buildReceipt(ticket, { ...EMPTY_SHOP, logo: bad }).shop.logo).toBe('');
    }
  });

  it('gives each line its own total and counts the units', () => {
    const receipt = buildReceipt(ticket, EMPTY_SHOP);
    expect(receipt.lines.map((line) => line.totalCents)).toEqual([360, 250]);
    expect(receipt.units).toBe(4);
    expect(receipt.number).toBe(12);
    expect(receipt.totalCents).toBe(610);
    expect(receipt.createdAt).toBe(ticket.createdAt);
  });

  it('trims the names and the texts of the shop', () => {
    const receipt = buildReceipt(ticket, {
      logo: '',
      name: '  Tienda  ',
      address: ' Calle Mayor 1 ',
      taxId: ' B12345678 ',
      footer: ' Gracias ',
      giftDays: 15,
      giftNote: ' Cambios con este ticket ',
      voucherDays: 180,
      voucherNote: ' No canjeable por dinero ',
    });
    expect(receipt.lines[0]?.name).toBe('Agua 50 cl');
    expect(receipt.shop).toEqual({
      logo: '',
      name: 'Tienda',
      address: 'Calle Mayor 1',
      taxId: 'B12345678',
      footer: 'Gracias',
      giftDays: 15,
      giftNote: 'Cambios con este ticket',
      voucherDays: 180,
      voucherNote: 'No canjeable por dinero',
    });
  });
});

describe('buildReceipt: gift', () => {
  it('has no gift on a plain ticket', () => {
    expect(buildReceipt(ticket, EMPTY_SHOP).gift).toBeNull();
  });

  it('carries the code and the last day of the exchange period', () => {
    const gift = { ...ticket, giftCode: 'RG-7K3Q9X' };
    expect(buildReceipt(gift, { ...EMPTY_SHOP, giftDays: 15 }).gift).toEqual({
      code: 'RG-7K3Q9X',
      until: '2026-12-04T10:30:00.000Z',
    });
  });

  it('has no limit with 0 days', () => {
    const gift = { ...ticket, giftCode: 'RG-7K3Q9X' };
    expect(buildReceipt(gift, { ...EMPTY_SHOP, giftDays: 0 }).gift?.until).toBeNull();
  });
});

describe('buildReceipt: VAT and customer', () => {
  const mixed: Ticket = {
    ...ticket,
    lines: [
      {
        productId: 'b'.repeat(24),
        name: 'Bolso',
        sku: ' BOL-1 ',
        quantity: 2,
        unitPriceCents: 605,
      },
      { productId: 'c'.repeat(24), name: 'Libro', quantity: 1, unitPriceCents: 1040, vatRate: 4 },
    ],
    totalCents: 2250,
  };

  it('reads a line with no rate as the default one and works out its VAT', () => {
    const [bag, book] = buildReceipt(mixed, EMPTY_SHOP).lines;
    expect(bag).toMatchObject({ sku: 'BOL-1', vatRate: 21, vatCents: 210, totalCents: 1210 });
    expect(book).toMatchObject({ sku: '', vatRate: 4, vatCents: 40, totalCents: 1040 });
  });

  it('breaks the total down by rate, adding up to it', () => {
    const receipt = buildReceipt(mixed, EMPTY_SHOP);
    expect(receipt.vat).toEqual([
      { rate: 21, baseCents: 1000, vatCents: 210, totalCents: 1210 },
      { rate: 4, baseCents: 1000, vatCents: 40, totalCents: 1040 },
    ]);
    expect(receipt.baseCents).toBe(2000);
    expect(receipt.vatCents).toBe(250);
    expect(receipt.baseCents + receipt.vatCents).toBe(receipt.totalCents);
  });

  it('carries the customer only when the ticket has one', () => {
    expect(buildReceipt(mixed, EMPTY_SHOP).customer).toBeNull();
    const customer = { name: ' Ana Ruiz ', taxId: ' 00000000T ', address: ' Calle Mayor 1 ' };
    expect(buildReceipt({ ...mixed, customer }, EMPTY_SHOP).customer).toEqual({
      name: 'Ana Ruiz',
      taxId: '00000000T',
      address: 'Calle Mayor 1',
    });
  });

  it('pads the ticket number', () => {
    expect(ticketNumberLabel(42)).toBe('000042');
    expect(ticketNumberLabel(1234567)).toBe('1234567');
  });

  it('names several tickets in a sentence', () => {
    expect(ticketRefs([12, 15])).toBe('n.º 000012, n.º 000015');
    expect(ticketRefs([])).toBe('');
  });

  it('names what a close left for the next one, rectifying invoices by their series', () => {
    expect(deferredRefs({ deferredTickets: [12], deferredRectifications: [3] })).toBe(
      'n.º 000012, R-000003',
    );
    expect(deferredRefs({ deferredTickets: [], deferredRectifications: [3] })).toBe('R-000003');
    expect(deferredRefs({})).toBe('');
  });
});

describe('buildReceipt: exchange', () => {
  const exchange: Ticket = {
    ...ticket,
    lines: [{ productId: 'c'.repeat(24), name: 'Café', quantity: 1, unitPriceCents: 250 }],
    returns: [
      {
        productId: 'b'.repeat(24),
        name: ' Agua 50 cl ',
        quantity: 2,
        unitPriceCents: 120,
        restock: true,
      },
    ],
    exchangeOf: { ticketId: 'a'.repeat(24), number: 5 },
    totalCents: 10,
  };

  it('is not an exchange on a plain ticket', () => {
    const receipt = buildReceipt(ticket, EMPTY_SHOP);
    expect(receipt.exchangeOf).toBeNull();
    expect(receipt.returns).toEqual([]);
    expect(receipt.returnedCents).toBe(0);
  });

  it('values the returns at the price paid and keeps the total', () => {
    const receipt = buildReceipt(exchange, EMPTY_SHOP);
    expect(receipt.exchangeOf).toEqual({ number: 5 });
    expect(receipt.returns.map((line) => [line.name, line.quantity, line.totalCents])).toEqual([
      ['Agua 50 cl', 2, 240],
    ]);
    expect(receipt.newCents).toBe(250);
    expect(receipt.returnedCents).toBe(240);
    expect(receipt.totalCents).toBe(10);
    // Only what is sold counts as units; the VAT is the new sales minus the returns.
    expect(receipt.units).toBe(1);
    expect(receipt.vat.reduce((sum, row) => sum + row.totalCents, 0)).toBe(10);
  });
});

describe('expiryAfter', () => {
  const at = (iso: string) => new Date(iso);

  it('is the days set later, at the same hour', () => {
    expect(expiryAfter(at('2026-12-02T10:00:00.000Z'), 180)?.toISOString()).toBe(
      '2027-05-31T10:00:00.000Z',
    );
    expect(expiryAfter(at('2028-02-28T10:00:00.000Z'), 1)?.toISOString()).toBe(
      '2028-02-29T10:00:00.000Z',
    );
  });

  it('never ends with 0 days', () => {
    expect(expiryAfter(at('2026-12-02T10:00:00.000Z'), 0)).toBeNull();
  });
});

describe('buildReceipt: vouchers', () => {
  it('says what a voucher paid and what the till took', () => {
    const paid: Ticket = {
      ...ticket,
      voucherPaid: { code: 'VL-AAAAAA', amountCents: 400, balanceCents: 0 },
    };
    const receipt = buildReceipt(paid, EMPTY_SHOP);
    expect(receipt.voucherPaid).toEqual({ code: 'VL-AAAAAA', amountCents: 400, balanceCents: 0 });
    // The voucher is a means of payment: the total and its VAT stay whole.
    expect(receipt.totalCents).toBe(610);
    expect(receipt.dueCents).toBe(210);
    expect(ticketDueCents(paid)).toBe(210);
  });

  it('carries the voucher an exchange issued, with nothing to pay', () => {
    const issued: Ticket = {
      ...ticket,
      totalCents: -500,
      voucherIssued: { code: 'VL-BBBBBB', amountCents: 500, expiresAt: null },
    };
    const receipt = buildReceipt(issued, EMPTY_SHOP);
    expect(receipt.voucherIssued).toEqual({ code: 'VL-BBBBBB', amountCents: 500, expiresAt: null });
    expect(receipt.dueCents).toBe(0);
    expect(buildReceipt(ticket, EMPTY_SHOP).voucherIssued).toBeNull();
  });
});

describe('exactTicketNumber', () => {
  it('reads a number typed alone, as shown or with a hash', () => {
    expect(exactTicketNumber('51')).toBe(51);
    expect(exactTicketNumber(' #000051 ')).toBe(51);
    expect(exactTicketNumber('# 7')).toBe(7);
  });

  it('is null for anything else', () => {
    expect(exactTicketNumber('')).toBeNull();
    expect(exactTicketNumber('0')).toBeNull();
    expect(exactTicketNumber('51 cafe')).toBeNull();
    expect(exactTicketNumber('RG-7K3Q9X')).toBeNull();
  });
});

describe('normalizeCode', () => {
  it('upper-cases the code and puts the dash back', () => {
    for (const text of ['VL-7K3Q9X', 'vl7k3q9x', ' vl 7k3q9x ', '7k3q9x']) {
      expect(normalizeCode(text, 'VL')).toBe('VL-7K3Q9X');
    }
  });
});

describe('unitsLeft', () => {
  it('takes what was already returned off the quantity, never below zero', () => {
    expect(unitsLeft({ quantity: 3 })).toBe(3);
    expect(unitsLeft({ quantity: 3, returnedQuantity: 1 })).toBe(2);
    expect(unitsLeft({ quantity: 3, returnedQuantity: 5 })).toBe(0);
  });
});

describe('voucherState', () => {
  const now = Date.parse('2026-12-02T12:00:00.000Z');

  it('is voided whatever its balance and its date', () => {
    const voidedAt = '2026-12-01T00:00:00.000Z';
    expect(voucherState({ balanceCents: 100, expiresAt: null, voidedAt }, now)).toBe('voided');
    expect(voucherState({ balanceCents: 0, expiresAt: voidedAt, voidedAt }, now)).toBe('voided');
  });

  it('is spent without balance, expired past its date and ok otherwise', () => {
    expect(voucherState({ balanceCents: 0, expiresAt: null }, now)).toBe('spent');
    expect(voucherState({ balanceCents: 100, expiresAt: '2026-12-01T00:00:00.000Z' }, now)).toBe(
      'expired',
    );
    expect(voucherState({ balanceCents: 100, expiresAt: new Date(now + 1) }, now)).toBe('ok');
    expect(voucherState({ balanceCents: 100, expiresAt: null }, now)).toBe('ok');
  });
});

describe('voidBlock', () => {
  it('lets an open sale with nothing given back be voided', () => {
    expect(voidBlock(ticket)).toBeNull();
  });

  it('lets a ticket a cash close took in be voided, and a closed rectifying invoice too', () => {
    const closed: Ticket = { ...ticket, cashClose: 4 };
    const closedRectification: Ticket = { ...closed, series: 'R' };
    expect(voidBlock(closed)).toBeNull();
    expect(voidBlock(closedRectification)).toBeNull();
  });

  it('refuses one already voided, an exchange or one with units given back', () => {
    expect(voidBlock({ ...ticket, voidedAt: '2026-11-18T10:00:00.000Z' })).toMatch(
      /ya está anulado/,
    );
    const voidedInClose: Ticket = { ...ticket, cashClose: 4, voidedAt: '2026-11-18T10:00:00.000Z' };
    expect(voidBlock(voidedInClose)).toMatch(/ya está anulado/);
    expect(voidBlock({ ...ticket, exchangeOf: { ticketId: 'd'.repeat(24), number: 3 } })).toMatch(
      /cambio/,
    );
    const returned = ticket.lines.map((line, i) => ({
      ...line,
      returnedQuantity: i === 0 ? 1 : 0,
    }));
    expect(voidBlock({ ...ticket, lines: returned })).toMatch(/devolvió/);
  });
});

describe('voidedLaterRefs', () => {
  const money = (cents: number) => `${(cents / 100).toFixed(2).replace('.', ',')} €`;

  it('names each ticket with what it takes off the sales and why it was voided', () => {
    expect(
      voidedLaterRefs(
        {
          voidedLater: [
            { number: 124, salesCents: 1890, voidReason: 'test' },
            { number: 3, series: 'R', salesCents: -200, voidReason: 'other', voidNote: 'Repetida' },
            { number: 130, salesCents: 0 },
          ],
        },
        money,
      ),
    ).toBe(
      'n.º 000124 (−18,90 €, Prueba), R-000003 (+2,00 €, Otro motivo: Repetida), n.º 000130 (0,00 €)',
    );
  });

  it('is empty with none', () => {
    expect(voidedLaterRefs({}, money)).toBe('');
    expect(voidedLaterRefs({ voidedLater: [] }, money)).toBe('');
  });
});

describe('rectifications', () => {
  it('blocks voiding a ticket with rectifying invoices, naming them', () => {
    const rectified = {
      ...ticket,
      rectifiedBy: [{ ticketId: 'e'.repeat(24), number: 3, series: 'R' as const }],
    };
    expect(voidBlock(rectified)).toMatch(/rectificativas \(R-000003\)/);
  });

  it('lets any ticket but a voided one or a rectifying invoice be rectified, closed or not', () => {
    expect(rectifyBlock(ticket)).toBeNull();
    const closed = { ...ticket, cashClose: 4 };
    expect(rectifyBlock(closed)).toBeNull();
    expect(rectifyBlock({ ...ticket, voidedAt: '2026-11-18T10:00:00.000Z' })).toMatch(/anulado/);
    expect(rectifyBlock({ ...ticket, series: 'R' })).toMatch(/ticket original/);
  });

  it('labels a rectifying invoice with its series and a plain ticket without one', () => {
    expect(documentNumberLabel({ number: 3, series: 'R' })).toBe('R-000003');
    expect(documentNumberLabel({ number: 42 })).toBe('000042');
    expect(documentNumberLabel({ number: 42, series: null })).toBe('000042');
  });

  it('reads a rectifying invoice number from a search however it is typed', () => {
    expect(exactRectificationNumber('R-3')).toBe(3);
    expect(exactRectificationNumber(' r000003 ')).toBe(3);
    expect(exactRectificationNumber('R - 12')).toBe(12);
    expect(exactRectificationNumber('R-0')).toBeNull();
    expect(exactRectificationNumber('3')).toBeNull();
    expect(exactRectificationNumber('Rojo')).toBeNull();
  });

  it('prints a rectification: its series, the ticket it corrects and the refund', () => {
    const rectification: Ticket = {
      ...ticket,
      number: 1,
      series: 'R',
      lines: [],
      returns: [{ ...ticket.lines[1]!, restock: true }],
      totalCents: -250,
      payment: 'cash',
      rectifies: {
        ticketId: ticket.id,
        number: 12,
        createdAt: '2026-12-06T10:00:00.000Z',
      },
    };
    const receipt = buildReceipt(rectification, EMPTY_SHOP);
    expect(receipt.numberLabel).toBe('R-000001');
    expect(receipt.series).toBe('R');
    expect(receipt.rectifies).toEqual({ number: 12, createdAt: '2026-12-06T10:00:00.000Z' });
    expect(receipt.returnedCents).toBe(250);
    expect(receipt.dueCents).toBe(-250);
    expect(receipt.payment).toEqual({ method: 'cash', givenCents: null, changeCents: null });
    expect(receipt.vat.reduce((sum, row) => sum + row.totalCents, 0)).toBe(-250);
  });
});
