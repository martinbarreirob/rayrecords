import { csvAmount, csvDate, type Ticket } from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import {
  filterTickets,
  invoiceParam,
  ticketLinesToCsv,
  ticketsFileName,
  ticketsToCsv,
  formatTicketDate,
  isRangeActive,
  orderedRange,
  presetOf,
  presetRange,
  ticketsTotal,
  toTicketRows,
  unitsLabel,
  canExchange,
  countedTickets,
  exchangeDeadline,
  vatBreakdown,
  vatSummary,
  listEntries,
  ticketStateBadge,
  voidSummary,
  canReopenVoided,
  rectificationBadge,
  canRectify,
  ticketTitle,
  type TicketRow,
  type VoucherRow,
} from './tickets-logic';

function ticket(number: number, lines: [string, number, number][], createdAt: string): Ticket {
  return {
    id: String(number).padStart(24, '0'),
    number,
    lines: lines.map(([name, quantity, unitPriceCents], index) => ({
      productId: String(index).padStart(24, 'a'),
      name,
      quantity,
      unitPriceCents,
    })),
    totalCents: lines.reduce((sum, [, quantity, price]) => sum + quantity * price, 0),
    createdAt,
  };
}

const tickets = [
  ticket(112, [['Café molido', 2, 350]], '2026-11-18T09:32:00.000Z'),
  ticket(12, [['Agua', 6, 60]], '2026-11-17T16:05:00.000Z'),
  ticket(
    3,
    [
      ['Patatas', 1, 150],
      ['Agua', 2, 60],
    ],
    '2026-07-01T22:30:00.000Z',
  ),
];

describe('formatTicketDate', () => {
  it('shows day, month, year and time in the app time zone', () => {
    expect(formatTicketDate('2026-11-18T09:32:00.000Z')).toBe('18 nov 2026, 10:32');
  });

  it('uses the local day, not the UTC one', () => {
    expect(formatTicketDate('2026-07-01T22:30:00.000Z')).toBe('2 jul 2026, 00:30');
    expect(formatTicketDate('2026-07-01T22:30:00.000Z', 'UTC')).toBe('1 jul 2026, 22:30');
  });
});

describe('toTicketRows', () => {
  it('adds up the units and formats the date', () => {
    const rows = toTicketRows(tickets);
    expect(rows.map((row) => row.units)).toEqual([2, 6, 3]);
    expect(rows[0]?.when).toBe('18 nov 2026, 10:32');
  });
});

describe('filterTickets', () => {
  const numbers = (query: string) => filterTickets(tickets, query).map((t) => t.number);

  it('returns everything for an empty search', () => {
    expect(numbers('  ')).toEqual([112, 12, 3]);
  });

  it('finds by number, with or without the hash or the leading zeros', () => {
    expect(numbers('12')).toEqual([112, 12]);
    expect(numbers('#3')).toEqual([3]);
    expect(numbers('000012')).toEqual([12]);
    expect(numbers('0112')).toEqual([112]);
  });

  it('tells apart the same number of two years, and never finds the year by a number', () => {
    const years = [
      { ...tickets[0]!, number: 2027000012 },
      { ...tickets[0]!, number: 2027000003, series: 'R' as const },
      { ...tickets[0]!, number: 12 },
    ];
    const found = (query: string) => filterTickets(years, query).map((t) => t.number);
    expect(found('12')).toEqual([2027000012, 12]);
    expect(found('2027-12')).toEqual([2027000012]);
    expect(found('2027/000012')).toEqual([2027000012]);
    expect(found('2026-12')).toEqual([12]);
    expect(found('2027-')).toEqual([2027000012, 2027000003]);
    expect(found('R-2027-')).toEqual([2027000003]);
    expect(found('2027')).toEqual([]);
  });

  it('finds a gift ticket by its code, with or without the dash and in any case', () => {
    const gifts = [{ ...tickets[1]!, giftCode: 'RG-7K3Q9X' }, tickets[0]!, tickets[2]!];
    const found = (query: string) => filterTickets(gifts, query).map((t) => t.number);
    expect(found('RG-7K3Q9X')).toEqual([12]);
    expect(found('rg7k3')).toEqual([12]);
    expect(found('rg')).toEqual([]);
  });

  it('finds by a product on the ticket, ignoring accents and case', () => {
    expect(numbers('CAFE')).toEqual([112]);
    expect(numbers('agua')).toEqual([12, 3]);
  });

  it('finds nothing when nothing matches', () => {
    expect(numbers('zumo')).toEqual([]);
  });
});

describe('date ranges', () => {
  const TODAY = '2026-11-19';

  it('turns each shortcut into its days, today included', () => {
    expect(presetRange('all', TODAY)).toEqual({ from: '', to: '' });
    expect(presetRange('today', TODAY)).toEqual({ from: TODAY, to: TODAY });
    expect(presetRange('7d', TODAY)).toEqual({ from: '2026-11-13', to: TODAY });
    expect(presetRange('30d', TODAY)).toEqual({ from: '2026-10-21', to: TODAY });
    expect(presetRange('month', TODAY)).toEqual({ from: '2026-11-01', to: TODAY });
    expect(presetRange('year', TODAY)).toEqual({ from: '2026-01-01', to: TODAY });
    expect(presetRange('last-year', TODAY)).toEqual({ from: '2025-01-01', to: '2025-12-31' });
  });

  it('recognises the shortcut a range matches', () => {
    expect(presetOf({ from: '', to: '' }, TODAY)).toBe('all');
    expect(presetOf({ from: '2026-11-13', to: TODAY }, TODAY)).toBe('7d');
    expect(presetOf({ from: '2026-11-10', to: '2026-11-12' }, TODAY)).toBeNull();
  });

  it('reads a range typed backwards the right way round', () => {
    expect(orderedRange({ from: '2026-11-12', to: '2026-11-10' })).toEqual({
      from: '2026-11-10',
      to: '2026-11-12',
    });
    expect(orderedRange({ from: '2026-11-12', to: '' })).toEqual({ from: '2026-11-12', to: '' });
  });

  it('knows whether any date is set', () => {
    expect(isRangeActive({ from: '', to: '' })).toBe(false);
    expect(isRangeActive({ from: '', to: TODAY })).toBe(true);
  });
});

describe('totals and labels', () => {
  it('adds up the tickets', () => {
    expect(ticketsTotal(tickets)).toBe(700 + 360 + 270);
    expect(ticketsTotal([])).toBe(0);
  });

  it('counts nothing of a voided ticket, and the exports leave it out', () => {
    const voidedAt = '2026-11-18T12:00:00.000Z';
    const [first, ...rest] = tickets;
    const mixed = [{ ...first!, voidedAt }, ...rest];
    expect(ticketsTotal(mixed)).toBe(ticketsTotal(tickets) - first!.totalCents);
    expect(countedTickets(mixed)).toEqual(rest);
  });

  it('adds what the till counts as sold, so nothing for what a compensation paid', () => {
    const [first, ...rest] = tickets;
    const amountCents = first!.totalCents;
    const voucherPaid = { code: 'VL-AAAAAA', amountCents, balanceCents: 0 };
    const mixed = [{ ...first!, voucherPaid: { ...voucherPaid, compensation: true as const } }];
    expect(ticketsTotal([...mixed, ...rest])).toBe(ticketsTotal(rest));
    expect(ticketsTotal([{ ...first!, voucherPaid }])).toBe(amountCents);
  });

  it('says unit or units', () => {
    expect(unitsLabel(1)).toBe('1 unidad');
    expect(unitsLabel(4)).toBe('4 unidades');
  });
});

describe('export', () => {
  const sold: Ticket = {
    id: 'a'.repeat(24),
    number: 7,
    lines: [
      {
        productId: 'b'.repeat(24),
        name: 'Bolso "tote"; lona',
        sku: 'BOL-2',
        quantity: 2,
        unitPriceCents: 605,
      },
      { productId: 'c'.repeat(24), name: 'Libro', quantity: 1, unitPriceCents: 1040, vatRate: 4 },
    ],
    totalCents: 2250,
    customer: { name: 'Ana Ruiz', taxId: '00000000T', address: 'Calle Mayor 1' },
    createdAt: '2026-11-18T09:32:00.000Z',
  };

  it('writes amounts and dates the way a Spanish spreadsheet reads them', () => {
    expect(csvAmount(123456)).toBe('1234,56');
    expect(csvAmount(5)).toBe('0,05');
    expect(csvDate('2026-11-18T23:30:00.000Z', 'Europe/Madrid')).toEqual(['19/11/2026', '00:30']);
  });

  it('gives a row per ticket with the base and the VAT of each rate and the customer', () => {
    const [header, row] = ticketsToCsv([sold], 'Europe/Madrid').split('\r\n');
    expect(header).toBe(
      'N.º;Fecha de expedición;Hora;Artículos;Base imponible;IVA;Total;Base 21 %;IVA 21 %;Base 4 %;IVA 4 %;Cliente;NIF cliente;Domicilio cliente',
    );
    expect(row).toBe(
      '000007;18/11/2026;10:32;3;20,00;2,50;22,50;10,00;2,10;10,00;0,40;Ana Ruiz;00000000T;Calle Mayor 1',
    );
  });

  it('tells the gift vouchers sold from what they paid, so no euro is added twice', () => {
    const seller = {
      ...sold,
      giftVouchers: [{ code: 'VL-AAAAAA', amountCents: 3000, expiresAt: null }],
    };
    const paid = {
      ...sold,
      voucherPaid: {
        code: 'VL-AAAAAA',
        amountCents: 1980,
        balanceCents: 1020,
        gift: true as const,
      },
    };
    const [header, first, second] = ticketsToCsv([seller, paid], 'Europe/Madrid').split('\r\n');
    expect(header).toContain(';Total;Cheques regalo vendidos;Pagado con cheque regalo;');
    expect(first).toContain(';22,50;30,00;0,00;');
    expect(second).toContain(';22,50;0,00;19,80;');
  });

  it('gives a row per line with its reference, unit price, VAT and total, quoting what needs it', () => {
    const rows = ticketLinesToCsv([sold], 'Europe/Madrid').split('\r\n');
    expect(rows[0]).toBe(
      'N.º ticket;Fecha de expedición;Elemento;Referencia;Precio unidad;% IVA;Cantidad de IVA;Cantidad;Total;Base imponible',
    );
    expect(rows[1]).toBe(
      '000007;18/11/2026;"Bolso ""tote""; lona";BOL-2;6,05;21;2,10;2;12,10;10,00',
    );
    expect(rows[2]).toBe('000007;18/11/2026;Libro;;10,40;4;0,40;1;10,40;10,00');
  });

  it('names the file after what it holds and the days it covers', () => {
    const today = '2026-11-30';
    expect(ticketsFileName('tickets', { from: '2026-11-01', to: '2026-11-30' }, today)).toBe(
      'tickets-2026-11-01_2026-11-30.csv',
    );
    expect(ticketsFileName('lineas', { from: '', to: '' }, today)).toBe(
      'tickets-lineas-2026-11-30.csv',
    );
    expect(ticketsFileName('tickets', { from: '2026-11-01', to: '' }, today)).toBe(
      'tickets-desde-2026-11-01.csv',
    );
  });

  it('turns the invoice filter into the request parameter', () => {
    expect(invoiceParam('all')).toEqual({});
    expect(invoiceParam('with')).toEqual({ invoice: true });
    expect(invoiceParam('without')).toEqual({ invoice: false });
  });

  describe('vatSummary', () => {
    it('names the rate when there is one and adds them up when there are several', () => {
      // The amounts keep their non-breaking space before the euro sign.
      const spaced = (text: string) => text.replace(/ /g, ' ');
      expect(vatSummary([])).toBe('');
      expect(spaced(vatSummary([{ rate: 21, baseCents: 6595, vatCents: 1385 }]))).toBe(
        'IVA 21 % incluido: 13,85 €',
      );
      const two = [
        { rate: 21, baseCents: 6595, vatCents: 1385 },
        { rate: 10, baseCents: 2000, vatCents: 200 },
      ];
      expect(spaced(vatSummary(two))).toBe('IVA incluido: 15,85 €');
      expect(spaced(vatBreakdown(two))).toBe(
        '21 %: base 65,95 €, cuota 13,85 € · 10 %: base 20,00 €, cuota 2,00 €',
      );
    });
  });

  describe('exchangeDeadline', () => {
    const sold = { createdAt: '2026-12-02T13:48:00.000Z' };
    const at = (iso: string) => Date.parse(iso);

    it('gives the last day while it runs and says so once it is over', () => {
      expect(exchangeDeadline(sold, 15, at('2026-12-03T10:00:00Z'))).toEqual({
        text: 'Cambios hasta el 17 dic',
        late: false,
      });
      expect(exchangeDeadline(sold, 15, at('2026-12-17T20:00:00Z'))?.late).toBe(false);
      expect(exchangeDeadline(sold, 15, at('2026-12-18T10:00:00Z'))).toEqual({
        text: 'Plazo de cambio vencido el 17 dic',
        late: true,
      });
    });

    it('adds the year when it is not this one, and gives nothing with no period', () => {
      expect(exchangeDeadline(sold, 40, at('2026-12-03T10:00:00Z'))?.text).toBe(
        'Cambios hasta el 11 ene 2027',
      );
      expect(exchangeDeadline(sold, 0, at('2026-12-03T10:00:00Z'))).toBeNull();
    });
  });

  it('allows an exchange while some unit is left to give back', () => {
    const line = { productId: 'a', name: 'Disco', quantity: 2, unitPriceCents: 100 };
    expect(canExchange({ lines: [line] })).toBe(true);
    expect(canExchange({ lines: [{ ...line, returnedQuantity: 1 }] })).toBe(true);
    expect(canExchange({ lines: [{ ...line, returnedQuantity: 2 }] })).toBe(false);
    expect(canExchange({ lines: [line], voidedAt: '2026-11-18T12:00:00.000Z' })).toBe(false);
  });

  describe('ticketStateBadge', () => {
    const voidedAt = '2026-11-18T12:00:00.000Z';

    it('marks a voided ticket with when and why, even one in a close', () => {
      expect(ticketStateBadge({ voidedAt, voidReason: 'test' })).toEqual({
        label: 'Anulado',
        tone: 'danger',
        title: 'Anulado el 18 nov 2026 · Prueba',
      });
      expect(ticketStateBadge({ voidedAt, cashClose: 3 })).toEqual({
        label: 'Anulado',
        tone: 'danger',
        title: 'Anulado el 18 nov 2026 · en el cierre de caja n.º 3',
      });
    });
  });

  describe('voided tickets', () => {
    const voidedAt = '2026-12-08T12:00:00.000Z';

    it('says when a ticket was voided and why, with its note', () => {
      expect(voidSummary({ voidedAt, voidReason: 'test' })).toBe('Anulado el 8 dic 2026 · Prueba');
      expect(voidSummary({ voidedAt, voidReason: 'not_bought' })).toBe(
        'Anulado el 8 dic 2026 · El cliente no compró',
      );
      expect(voidSummary({ voidedAt, voidReason: 'other', voidNote: 'Cobrado dos veces' })).toBe(
        'Anulado el 8 dic 2026 · Otro motivo: Cobrado dos veces',
      );
      // Voided before a reason was asked.
      expect(voidSummary({ voidedAt })).toBe('Anulado el 8 dic 2026');
      expect(voidSummary({})).toBe('');
    });

    it('reopens only a plain ticket voided outside a cash close', () => {
      expect(canReopenVoided({ voidedAt })).toBe(true);
      expect(canReopenVoided({ voidedAt, cashClose: 4 })).toBe(false);
      expect(canReopenVoided({ voidedAt, series: 'R' })).toBe(false);
      expect(canReopenVoided({})).toBe(false);
    });

    it('names the close a ticket went into, and an open one goes into the next', () => {
      expect(ticketStateBadge({ cashClose: 4 })).toEqual({
        label: 'Cierre n.º 4',
        tone: null,
        title: 'Cerrado en el cierre de caja n.º 4',
      });
      expect(ticketStateBadge({})).toEqual({
        label: 'Abierto',
        tone: 'success',
        title: 'Entra en el siguiente cierre de caja',
      });
    });
  });

  it('lists tickets and vouchers together, newest first', () => {
    const row = (id: string, createdAt: string) => ({ id, createdAt });
    const tickets = [row('t2', '2026-11-18T10:00:00Z'), row('t1', '2026-11-16T10:00:00Z')];
    const vouchers = [row('v1', '2026-11-17T10:00:00Z')];
    expect(listEntries(tickets as TicketRow[], []).map((entry) => [entry.kind, entry.id])).toEqual([
      ['ticket', 't2'],
      ['ticket', 't1'],
    ]);
    expect(
      listEntries(tickets as TicketRow[], vouchers as VoucherRow[]).map((entry) => [
        entry.kind,
        entry.id,
      ]),
    ).toEqual([
      ['ticket', 't2'],
      ['voucher', 'v1'],
      ['ticket', 't1'],
    ]);
  });

  describe('rectifications', () => {
    const r = (number: number, extra: Partial<Ticket> = {}): Ticket => ({
      ...ticket(number, [['Disco', 1, 1000]], '2026-12-06T10:00:00Z'),
      id: String(number).padStart(24, 'f'),
      series: 'R',
      rectifies: { ticketId: 'a'.repeat(24), number: 123, createdAt: '2026-12-05T10:00:00Z' },
      ...extra,
    });

    it('tags a rectifying invoice and a ticket that has some, apart from the till state', () => {
      expect(rectificationBadge(r(3))).toEqual({
        label: 'Rectificativa',
        title: 'Factura rectificativa del ticket n.º 000123',
      });
      expect(
        rectificationBadge({
          rectifiedBy: [
            { ticketId: 'b', number: 3, series: 'R' },
            { ticketId: 'c', number: 4, series: 'R' },
          ],
        }),
      ).toEqual({ label: 'Rectificado', title: 'Rectificado por R-000003, R-000004' });
      expect(rectificationBadge({})).toBeNull();
      expect(ticketStateBadge(r(3)).label).toBe('Abierto');
    });

    it('names a rectifying invoice by its series', () => {
      expect(ticketTitle(r(3))).toBe('Rectificativa R-000003');
      expect(ticketTitle({ number: 51 })).toBe('Ticket n.º 000051');
    });

    it('rectifies any ticket but a voided one or a rectifying invoice', () => {
      expect(canRectify({})).toBe(true);
      expect(canRectify({ voidedAt: '2026-11-18T12:00:00.000Z' })).toBe(false);
      expect(canRectify({ series: 'R' })).toBe(false);
    });

    it('finds a rectifying invoice by «R-3» or «R-000003», and not the ticket n.º 3', () => {
      const plain = ticket(3, [['Disco', 1, 1000]], '2026-12-06T10:00:00Z');
      const tickets = [plain, r(3), r(13)];
      for (const query of ['R-3', 'r3', 'R-000003']) {
        expect(filterTickets(tickets, query).map((t) => t.id)).toEqual([r(3).id]);
      }
      expect(filterTickets(tickets, '000003').map((t) => t.series ?? '')).toEqual(['', 'R']);
    });

    it('exports a rectifying invoice with its series and its sign', () => {
      const refund = r(2, {
        lines: [],
        returns: [
          {
            productId: 'p',
            name: 'Disco',
            quantity: 1,
            unitPriceCents: 1210,
            restock: true,
            vatRate: 21,
          },
        ],
        totalCents: -1210,
        payment: 'cash',
      });
      const [, row] = ticketsToCsv([refund], 'Europe/Madrid').split('\r\n');
      expect(row?.split(';').slice(0, 1)).toEqual(['R-000002']);
      expect(row).toContain(csvAmount(-1210));
    });
  });
});
