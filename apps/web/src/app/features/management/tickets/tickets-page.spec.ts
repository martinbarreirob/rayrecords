import { DeferBlockState, TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import {
  DEFAULT_TIME_ZONE,
  ticketNumbersNamed,
  todayIn,
  type Ticket,
  type Voucher,
  type VouchersQuery,
} from '@rayrecords/shared';
import { NEVER, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { modal } from '../../../core/ui/modal.testing';
import { ApiClient, type TicketsQuery } from '../../../core/api/api-client';
import { signIn } from '../../../core/auth/sign-in.testing';
import { providePrimeNgTheme } from '../../../core/theme/provide-primeng';
import { TicketPrinter } from '../../../core/print/ticket-printer';
import { NoticeService } from '../../../core/ui/notice.service';
import { TicketsPage } from './tickets-page';

function ticket(number: number, lines: [string, number, number][]): Ticket {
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
    createdAt: '2026-11-18T09:32:00.000Z',
  };
}

const tickets = [
  ticket(3, [['Café molido', 2, 350]]),
  ticket(2, [
    ['Agua', 6, 60],
    ['Patatas', 1, 150],
  ]),
  ticket(1, [['Pilas', 1, 500]]),
];

describe('TicketsPage', () => {
  async function setup(
    load: () => unknown = () => of(tickets),
    address: { ticket?: string; cierre?: string } = {},
    vouchers: Voucher[] = [],
    more: Record<string, unknown> = {},
  ) {
    const api = {
      voucher: vi.fn((_code: string) => NEVER),
      tickets: vi.fn((_query?: TicketsQuery) => load()),
      vouchers: vi.fn((_query?: VouchersQuery) => of(vouchers)),
      business: () =>
        of({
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
      ...more,
    };
    const printer = { print: vi.fn(), printVoucher: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        providePrimeNgTheme(),
        { provide: ApiClient, useValue: api },
        { provide: TicketPrinter, useValue: printer },
      ],
    });
    signIn();
    const fixture = TestBed.createComponent(TicketsPage);
    for (const [name, value] of Object.entries(address)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    // What the page leaves for later: its dialogs and the fields of its filters.
    for (const later of await fixture.getDeferBlocks())
      await later.render(DeferBlockState.Complete);
    return { fixture, api, printer };
  }

  const el = (fixture: ComponentFixture<TicketsPage>) => fixture.nativeElement as HTMLElement;
  const numbers = (fixture: ComponentFixture<TicketsPage>) =>
    [...el(fixture).querySelectorAll('.row-key')].map((node) => node.textContent?.trim());
  const receiptTitle = (fixture: ComponentFixture<TicketsPage>) =>
    el(fixture).querySelector('.detail h2')?.textContent?.trim();

  function type(fixture: ComponentFixture<TicketsPage>, text: string): void {
    const input = el(fixture).querySelector<HTMLInputElement>('.search input')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  const openFilters = (fixture: ComponentFixture<TicketsPage>) => {
    el(fixture).querySelector<HTMLButtonElement>('app-filter-menu button')!.click();
    fixture.detectChanges();
  };

  /** The row whose amount is struck through, as it counts for nothing. */
  const voidedRow = (fixture: ComponentFixture<TicketsPage>) =>
    el(fixture).querySelector('.amount.struck')?.closest('tr') ?? undefined;

  /** What is always in sight beside the print button: «Cambio» and «Anular». */
  const action = (fixture: ComponentFixture<TicketsPage>, text: string) =>
    [...el(fixture).querySelectorAll<HTMLElement>('.fix-actions .btn')].find(
      (node) => node.textContent?.trim() === text,
    );

  /** An option of the menu beside the print button, which it opens; a press closes it. */
  const option = (fixture: ComponentFixture<TicketsPage>, text: string) => {
    const trigger = el(fixture).querySelector<HTMLButtonElement>(
      '.print-actions app-dropdown button',
    );
    if (trigger?.getAttribute('aria-expanded') === 'false') {
      trigger.click();
      fixture.detectChanges();
    }
    return [
      ...document.querySelectorAll<HTMLButtonElement>(
        '[aria-label="Más acciones del ticket"] .dd-opt',
      ),
    ].find((node) => node.textContent?.trim() === text);
  };

  it('prints only the ticket with prices from the main button', async () => {
    const { fixture, printer } = await setup();
    const button = [...el(fixture).querySelectorAll<HTMLButtonElement>('.detail button')].find(
      (node) => node.textContent?.trim() === 'Imprimir ticket',
    )!;
    button.click();
    expect(printer.print).toHaveBeenCalledWith(
      expect.objectContaining({ id: tickets[0]!.id, number: 3 }),
      { reprint: true, only: 'customer' },
    );
  });

  it('switches the payment of a ticket that is not in a cash close yet', async () => {
    const paid = { ...tickets[0]!, payment: 'card' as const };
    const { fixture, api } = await setup(() => of([paid, ...tickets.slice(1)]));
    const updateTicket = vi.fn(() => of({ ...paid, payment: 'cash' as const }));
    (api as unknown as Record<string, unknown>)['updateTicket'] = updateTicket;
    const row = () => el(fixture).querySelector('.pay-row');
    expect(row()?.textContent).toContain('Tarjeta');
    option(fixture, 'Cambiar a efectivo')!.click();
    fixture.detectChanges();

    expect(updateTicket).toHaveBeenCalledWith(paid.id, { payment: 'cash' });
    expect(row()?.textContent).toContain('Efectivo');
    expect(option(fixture, 'Cambiar a tarjeta')).toBeTruthy();
  });

  it('locks the payment of a ticket already in a cash close', async () => {
    const closed = { ...tickets[0]!, payment: 'cash' as const, cashClose: 4 };
    const { fixture, api } = await setup(() => of([closed, ...tickets.slice(1)]));
    const row = el(fixture).querySelector('.pay-row');
    expect(row?.textContent).toContain('Cierre n.º 4');
    expect(option(fixture, 'Cambiar a tarjeta')).toBeUndefined();
    // The lock leads to the tickets of that close.
    row!.querySelector<HTMLButtonElement>('.badge.closed')!.click();
    fixture.detectChanges();
    expect(api.tickets).toHaveBeenLastCalledWith({ limit: 200, close: 4 });
  });

  /** The red «Anular» button under the print button. */
  const voidOption = (fixture: ComponentFixture<TicketsPage>) =>
    action(fixture, 'Anular') as HTMLButtonElement;

  it('voids a ticket from «Anular» and keeps it listed, marked and out of the total', async () => {
    const voided = {
      ...tickets[0]!,
      voidedAt: '2026-12-08T12:00:00.000Z',
      voidReason: 'test' as const,
    };
    const { fixture, api } = await setup();
    const voidTicket = vi.fn(() => of(voided));
    (api as unknown as Record<string, unknown>)['voidTicket'] = voidTicket;
    const option = voidOption(fixture);
    expect(option.disabled).toBe(false);
    option.click();
    fixture.detectChanges();
    expect(document.body.textContent).toContain('Escribe el número del ticket');

    const body = { number: 3, reason: 'test' as const };
    (fixture.componentInstance as unknown as { voidTicket(b: unknown): void }).voidTicket(body);
    fixture.detectChanges();
    expect(voidTicket).toHaveBeenCalledWith(tickets[0]!.id, body);
    expect(voidedRow(fixture)?.textContent).toContain('Anulado');
    expect(voidedRow(fixture)?.querySelector('.c-state .badge')?.getAttribute('title')).toBe(
      'Anulado el 8 dic 2026 · Prueba',
    );
    const note = el(fixture).querySelector('.voided-note')?.textContent ?? '';
    expect(note).toContain('Anulado el 8 dic 2026 · Prueba.');
    expect(note).toContain('No cuenta');
    expect(el(fixture).querySelector('.ticket-actions')).toBeNull();
    // 510 + 500 left: the voided 700 no longer counts.
    expect(el(fixture).querySelector('.note.phone-only')?.textContent).toContain('10,10');
  });

  it('reopens a voided ticket, which counts again', async () => {
    const voided = { ...tickets[0]!, voidedAt: '2026-11-18T12:00:00.000Z' };
    const { fixture, api } = await setup(() => of([voided, ...tickets.slice(1)]));
    const reopenTicket = vi.fn(() => of(tickets[0]!));
    (api as unknown as Record<string, unknown>)['reopenTicket'] = reopenTicket;
    const button = el(fixture).querySelector<HTMLButtonElement>('.voided-note button')!;
    expect(button.textContent).toContain('Reabrir');
    expect(el(fixture).querySelector('.note.phone-only')?.textContent).toContain('10,10');

    (fixture.componentInstance as unknown as { reopen(t: unknown): void }).reopen(voided);
    fixture.detectChanges();
    expect(reopenTicket).toHaveBeenCalledWith(voided.id);
    expect(voidedRow(fixture)).toBeUndefined();
    expect(el(fixture).querySelector('.ticket-actions')).not.toBeNull();
    expect(el(fixture).querySelector('.note.phone-only')?.textContent).toContain('17,10');
  });

  it('voids a ticket already in a cash close, which keeps it and cannot be reopened', async () => {
    const closed = { ...tickets[0]!, cashClose: 4 };
    const voided = {
      ...closed,
      voidedAt: '2026-12-08T12:00:00.000Z',
      voidReason: 'other' as const,
      voidNote: 'Cobrado dos veces',
    };
    const { fixture, api } = await setup(() => of([closed, ...tickets.slice(1)]));
    const voidTicket = vi.fn(() => of(voided));
    (api as unknown as Record<string, unknown>)['voidTicket'] = voidTicket;
    expect(voidOption(fixture).disabled).toBe(false);
    voidOption(fixture).click();
    fixture.detectChanges();
    expect(document.body.textContent).toContain('Está en el cierre n.º 4: el cierre no cambia');

    (fixture.componentInstance as unknown as { voidTicket(b: unknown): void }).voidTicket({
      number: closed.number,
      reason: 'other',
      note: 'Cobrado dos veces',
    });
    fixture.detectChanges();
    const note = el(fixture).querySelector('.voided-note')?.textContent ?? '';
    expect(note).toContain('Anulado el 8 dic 2026 · Otro motivo: Cobrado dos veces.');
    expect(note).toContain('Sigue en el cierre n.º 4');
    expect(el(fixture).querySelector('.voided-note button')).toBeNull();
    expect(voidedRow(fixture)?.querySelector('.c-state .badge')?.getAttribute('title')).toContain(
      'en el cierre de caja n.º 4',
    );
  });

  it('makes the gift receipt once and prints it again with the same code afterwards', async () => {
    const gift = { ...tickets[0]!, giftCode: 'RG-7K3Q9X' };
    const { fixture, api, printer } = await setup();
    const updateTicket = vi.fn(() => of(gift));
    (api as unknown as Record<string, unknown>)['updateTicket'] = updateTicket;
    expect(option(fixture, 'Ticket regalo')?.title).toContain('Crea el código');
    option(fixture, 'Ticket regalo')!.click();
    fixture.detectChanges();

    expect(updateTicket).toHaveBeenCalledWith(tickets[0]!.id, { gift: true });
    expect(printer.print).toHaveBeenCalledWith(gift, { reprint: true, only: 'gift' });
    expect(el(fixture).querySelector('.list')?.textContent).toContain('Regalo');

    // A gift already: the same option prints the copy again, with no new code.
    fixture.detectChanges();
    expect(option(fixture, 'Ticket regalo')?.title).toContain('RG-7K3Q9X');
    option(fixture, 'Ticket regalo')!.click();
    expect(updateTicket).toHaveBeenCalledTimes(1);
    expect(printer.print).toHaveBeenCalledTimes(2);
    expect(printer.print).toHaveBeenLastCalledWith(
      expect.objectContaining({ giftCode: 'RG-7K3Q9X' }),
      { reprint: true, only: 'gift' },
    );
  });

  it('prints the ticket with the customer once the invoice data are saved', async () => {
    const customer = { name: 'Ana Ruiz', taxId: '12345678Z', address: 'Rua Augusta 120' };
    const saved = { ...tickets[0]!, customer };
    const { fixture, api, printer } = await setup();
    (api as unknown as Record<string, unknown>)['updateTicket'] = vi.fn(() => of(saved));
    (fixture.componentInstance as unknown as { saveCustomer(c: unknown): void }).saveCustomer(
      customer,
    );
    fixture.detectChanges();
    expect(printer.print).toHaveBeenCalledWith(saved, { reprint: true, only: 'customer' });

    // Saved: the option says that it edits them, and the data take no room in the body.
    expect(option(fixture, 'Factura')).toBeUndefined();
    expect(option(fixture, 'Editar factura')?.title).toContain('ver o editar los datos');
    expect(el(fixture).querySelector('.detail')?.textContent).not.toContain('NIF 12345678Z');
  });

  it('sends the exchange to Ventas with the ticket, while something is left to return', async () => {
    const { fixture } = await setup(() =>
      of([
        tickets[0]!,
        {
          ...tickets[1]!,
          lines: tickets[1]!.lines.map((l) => ({ ...l, returnedQuantity: l.quantity })),
        },
      ]),
    );
    expect(action(fixture, 'Cambio')?.getAttribute('href')).toBe(
      '/gestion/ventas?cambio=2026-000003',
    );

    el(fixture).querySelectorAll<HTMLButtonElement>('.row-key')[1]!.click();
    fixture.detectChanges();
    expect(option(fixture, 'Ticket regalo')).toBeTruthy();
    expect(action(fixture, 'Cambio')).toBeUndefined();
  });

  it('offers nothing done in Ventas to who does not have it', async () => {
    const { fixture } = await setup();
    expect(option(fixture, 'Rectificar')).toBeTruthy();
    signIn({ sections: ['management.tickets'] });
    fixture.detectChanges();
    expect(option(fixture, 'Rectificar')).toBeUndefined();
    expect(action(fixture, 'Cambio')).toBeUndefined();
    expect(option(fixture, 'Ticket regalo')).toBeTruthy();
    expect(el(fixture).querySelector('app-add-button')).toBeNull();
  });

  it('links the ticket format screen with a settings icon and a label the phone hides', async () => {
    const { fixture } = await setup();
    const link = el(fixture).querySelector<HTMLAnchorElement>(
      'a[href="/gestion/tickets/formato"]',
    )!;
    expect(link.classList).toContain('icon-phone');
    expect(link.querySelector('app-icon')).not.toBeNull();
    expect(link.querySelector('.label')?.textContent?.trim()).toBe('Formato de ticket');
  });

  it('names the export button so it still reads when a phone shows only its icon', async () => {
    const { fixture } = await setup();
    const trigger = el(fixture).querySelector<HTMLButtonElement>(
      'app-page-header app-dropdown button',
    )!;
    expect(trigger.getAttribute('aria-label')).toBe('Exportar los tickets');
    expect(trigger.classList).toContain('icon-phone');
    expect(trigger.classList).toContain('btn');
    expect(trigger.querySelector('app-icon')).not.toBeNull();
    expect(trigger.querySelector('.label')?.textContent?.trim()).toBe('Exportar');
  });

  it('announces the loading until the tickets arrive', async () => {
    const { fixture, api } = await setup(() => NEVER);
    expect(api.tickets).toHaveBeenCalledWith({ limit: 200 });
    expect(el(fixture).querySelector('[role="status"]')?.textContent).toContain('Cargando');
    expect(el(fixture).querySelector('.detail-empty')).toBeNull();
  });

  it('lists the tickets and opens the newest one', async () => {
    const { fixture } = await setup();
    expect(numbers(fixture)).toEqual(['000003', '000002', '000001']);
    expect(receiptTitle(fixture)).toBe('Ticket n.º 000003');
    expect(el(fixture).querySelector('.shown')?.textContent?.trim()).toContain('3 tickets');
    expect(el(fixture).querySelector('.shown')?.textContent).toContain('17,10');
    // The same count and total also close the list (shown there on a phone).
    expect(el(fixture).querySelector('.list .note.phone-only')?.textContent).toContain('3 tickets');
  });

  it('opens the receipt as a bottom sheet on a phone and closes it with Escape', async () => {
    // jsdom has no matchMedia: a phone is one that says every query matches.
    const original = window.matchMedia;
    window.matchMedia = (() => ({ matches: true })) as unknown as typeof window.matchMedia;
    try {
      const { fixture } = await setup();
      const sheet = el(fixture).querySelector('.layout .sheet')!;
      expect(sheet.classList.contains('is-closed')).toBe(true);
      el(fixture).querySelectorAll<HTMLElement>('.phone-row')[1]!.click();
      fixture.detectChanges();
      expect(sheet.classList.contains('is-expanded')).toBe(true);
      expect(el(fixture).querySelector('.backdrop.dim')).not.toBeNull();
      // There is no close arrow: the sheet closes with a tap outside, a drag or Escape.
      expect(el(fixture).querySelector('[aria-label="Cerrar el ticket"]')).toBeNull();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(sheet.classList.contains('is-closed')).toBe(true);
    } finally {
      window.matchMedia = original;
    }
  });

  it('closes the ticket sheet when it is dragged down', async () => {
    const original = window.matchMedia;
    window.matchMedia = (() => ({ matches: true })) as unknown as typeof window.matchMedia;
    try {
      const { fixture } = await setup();
      el(fixture).querySelectorAll<HTMLElement>('.phone-row')[1]!.click();
      fixture.detectChanges();
      const sheet = el(fixture).querySelector<HTMLElement>('.layout .sheet')!;
      expect(sheet.classList.contains('is-expanded')).toBe(true);
      // jsdom has no layout: give the sheet a height so it has somewhere to travel to.
      Object.defineProperty(sheet, 'offsetHeight', { value: 600, configurable: true });
      const press = (target: EventTarget, type: string, y: number) =>
        target.dispatchEvent(
          new PointerEvent(type, { bubbles: true, isPrimary: true, clientY: y, button: 0 }),
        );
      press(el(fixture).querySelector('.layout .toggle')!, 'pointerdown', 0);
      press(window, 'pointermove', 200);
      press(window, 'pointerup', 200);
      fixture.detectChanges();
      expect(sheet.classList.contains('is-closed')).toBe(true);
    } finally {
      window.matchMedia = original;
    }
  });

  it('opens the ticket named in the address', async () => {
    const { fixture } = await setup(undefined, { ticket: tickets[2]!.id });
    expect(receiptTitle(fixture)).toBe('Ticket n.º 000001');
  });

  it('shows the lines and the total of the chosen ticket', async () => {
    const { fixture } = await setup();
    el(fixture).querySelectorAll<HTMLButtonElement>('.row-key')[1]!.click();
    fixture.detectChanges();

    expect(receiptTitle(fixture)).toBe('Ticket n.º 000002');
    const lines = [...el(fixture).querySelectorAll('.detail .lines li')].map((li) =>
      li.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('6 × Agua');
    expect(lines[0]).toContain('3,60');
    expect(el(fixture).querySelector('.detail-foot')?.textContent).toContain('7 unidades');
    expect(el(fixture).querySelector('.foot-total .muted')?.textContent).toContain('incluido:');
    expect(el(fixture).querySelector('.detail-foot strong')?.textContent).toContain('5,10');
    expect(
      el(fixture).querySelector('tr[aria-selected="true"] .row-key')?.textContent?.trim(),
    ).toBe('000002');
  });

  it('shows an exchange as a card over the lines, in the same scroll', async () => {
    const exchange: Ticket = {
      ...tickets[0]!,
      returns: [
        { productId: 'b'.repeat(24), name: 'Agua', quantity: 2, unitPriceCents: 60, restock: true },
      ],
      exchangeOf: { ticketId: tickets[1]!.id, number: 2 },
      voucherIssued: { code: 'VL-BBBBBB', amountCents: 500, expiresAt: null },
    };
    const { fixture } = await setup(() => of([exchange]));
    const body = el(fixture).querySelector('.detail .detail-body')!;
    const card = body.querySelector<HTMLElement>('.inset-card[aria-label="Devolución"]')!;
    expect(card.textContent).toContain('Devolución del ticket n.º 000002');
    expect(card.querySelector('.lines li')?.textContent?.replace(/\s+/g, ' ')).toContain(
      '2 × Agua',
    );
    // The voucher it left is its own card, right after it: drawn once, never inside the exchange.
    const voucher = body.querySelector<HTMLElement>('.inset-card[aria-label="Vale emitido"]')!;
    expect(card.textContent).not.toContain('VL-BBBBBB');
    expect(voucher.textContent).toContain('Vale VL-BBBBBB');
    // The cards come before the lines sold, inside the one box that scrolls.
    expect(body.firstElementChild).toBe(card);
    expect(card.nextElementSibling).toBe(voucher);
    expect(body.querySelector(':scope > .lines')?.textContent).toContain('Café molido');
    expect(el(fixture).querySelector('.detail-foot')?.textContent).not.toContain('VL-BBBBBB');
  });

  it('shows the voucher used to pay as a card, with what went to the till', async () => {
    const paid: Ticket = {
      ...tickets[0]!,
      voucherPaid: { code: 'VL-AAAAAA', amountCents: 400, balanceCents: 100 },
    };
    const { fixture } = await setup(() => of([paid]));
    const card = el(fixture).querySelector<HTMLElement>(
      '.detail-body .inset-card[aria-label="Vale usado"]',
    )!;
    const text = card.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Vale VL-AAAAAA');
    expect(text).toContain('le quedan 1,00');
    expect(text).toMatch(/Pagado con el vale ?−4,00/);
    expect(text).toContain('En caja3,00');
  });

  it('shows the date and the exchange period under the number, and the gift code across', async () => {
    const { fixture } = await setup(() => of([{ ...tickets[0]!, giftCode: 'RG-7K3Q9X' }]));
    const head = el(fixture).querySelector<HTMLElement>('.detail-head')!;
    expect(head.querySelector('.head-title h2')?.textContent).toContain('000003');
    expect(head.querySelector('.head-title .muted')?.textContent?.trim()).not.toContain(
      'Fecha de expedición',
    );
    expect(head.querySelector('.gift-code .muted')?.textContent?.trim()).toBe('Código regalo');
    // 15 days from 18 November, the period of the business.
    expect(head.querySelector('.deadline')?.textContent).toMatch(
      /^(Cambios hasta el|Plazo de cambio vencido el) 3 dic/,
    );
    expect(head.querySelector('.gift-code strong')?.textContent?.trim()).toBe('RG-7K3Q9X');
  });

  it('finds a ticket by its full number, and asks the server for one not loaded', async () => {
    const old = { ...tickets[2]!, id: 'f'.repeat(24), number: 51 };
    const { fixture, api } = await setup();
    api.tickets.mockImplementation((query?: TicketsQuery) =>
      of(query?.number?.includes(51) ? [old] : tickets),
    );
    type(fixture, '000002');
    expect(numbers(fixture)).toEqual(['000002']);
    expect(api.tickets).toHaveBeenCalledTimes(1);

    type(fixture, '000051');
    await vi.waitFor(() =>
      expect(api.tickets).toHaveBeenCalledWith({ number: ticketNumbersNamed('51'), limit: 100 }),
    );
    fixture.detectChanges();
    expect(numbers(fixture)).toEqual(['000051']);

    type(fixture, '');
    expect(numbers(fixture)).toEqual(['000003', '000002', '000001']);
  });

  it('shows a change made to a ticket found by its number', async () => {
    const old = { ...tickets[2]!, id: 'f'.repeat(24), number: 51 };
    const { fixture, api } = await setup();
    api.tickets.mockImplementation((query?: TicketsQuery) =>
      of(query?.number?.includes(51) ? [old] : tickets),
    );
    (api as unknown as Record<string, unknown>)['updateTicket'] = vi.fn(() =>
      of({ ...old, giftCode: 'RG-7K3Q9X' }),
    );
    type(fixture, '000051');
    await vi.waitFor(() =>
      expect(api.tickets).toHaveBeenCalledWith({ number: ticketNumbersNamed('51'), limit: 100 }),
    );
    fixture.detectChanges();
    option(fixture, 'Ticket regalo')!.click();
    fixture.detectChanges();
    expect(el(fixture).querySelector('.gift-code')?.textContent).toContain('RG-7K3Q9X');
  });

  it('searches by product and keeps a visible ticket open', async () => {
    const { fixture } = await setup();
    type(fixture, 'pilas');
    expect(numbers(fixture)).toEqual(['000001']);
    expect(receiptTitle(fixture)).toBe('Ticket n.º 000001');

    type(fixture, 'zumo');
    expect(el(fixture).querySelector('.list .none')?.textContent).toContain('Ningún ticket');
    expect(el(fixture).querySelector('.detail-empty')).not.toBeNull();
  });

  it('sorts by a column and offers the ones it leaves out', async () => {
    const { fixture } = await setup();
    const header = (label: string) =>
      [...el(fixture).querySelectorAll<HTMLButtonElement>('th .sort')].find((button) =>
        button.textContent?.includes(label),
      );
    expect(numbers(fixture)).toEqual(['000003', '000002', '000001']);
    header('N.º')!.click();
    header('N.º')!.click();
    fixture.detectChanges();
    expect(numbers(fixture)).toEqual(['000001', '000002', '000003']);
    localStorage.removeItem('rayrecords.table.tickets');

    expect(header('Cobro')).toBeUndefined();
    expect(header('Cliente')).toBeUndefined();
    el(fixture).querySelector<HTMLButtonElement>('app-table-columns button')!.click();
    fixture.detectChanges();
    const menu = document.querySelector('[role="menu"][aria-label="Columnas"]')!.textContent ?? '';
    expect(menu).toContain('Cobro');
    expect(menu).toContain('Cliente');
    expect(menu).not.toContain('N.º');
  });

  it('has the date filters in a menu and asks the server again when a range is picked', async () => {
    const { fixture, api } = await setup();
    expect(document.querySelector('.filter-fields')).toBeNull();
    openFilters(fixture);
    const panel = document.querySelector<HTMLElement>('.filter-fields')!;

    const preset = (label: string) =>
      [...panel.querySelectorAll<HTMLButtonElement>('.presets button')].find(
        (button) => button.textContent?.trim() === label,
      )!;
    expect(preset('Todo').getAttribute('aria-pressed')).toBe('true');

    preset('Hoy').click();
    fixture.detectChanges();
    const today = todayIn(DEFAULT_TIME_ZONE);
    expect(api.tickets).toHaveBeenLastCalledWith({ limit: 200, from: today, to: today });
    expect(preset('Hoy').getAttribute('aria-pressed')).toBe('true');
    expect(el(fixture).querySelector('app-filter-menu .count')?.textContent?.trim()).toBe('1');

    const clear = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === 'Quitar filtros',
    )!;
    clear.click();
    fixture.detectChanges();
    expect(api.tickets).toHaveBeenLastCalledWith({ limit: 200 });
    expect(el(fixture).querySelector('app-filter-menu .count')).toBeNull();
  });

  it('says so when the chosen days have no tickets', async () => {
    const { fixture } = await setup(() => of([]));
    openFilters(fixture);
    document
      .querySelector<HTMLButtonElement>('.filter-fields .segmented button:nth-child(2)')!
      .click();
    fixture.detectChanges();
    expect(el(fixture).querySelector('.list .none')?.textContent).toContain('esos filtros');
  });

  it('says where tickets come from when there are none', async () => {
    const { fixture } = await setup(() => of([]));
    expect(el(fixture).querySelector('.list .none')?.textContent).toContain('Imprimir ticket');
  });

  it('shows the error when the tickets cannot be loaded', async () => {
    const { fixture } = await setup(() => throwError(() => new Error('sin conexión')));
    expect(el(fixture).querySelector('.alert[role="alert"]')).not.toBeNull();
  });

  const compensation: Voucher = {
    id: 'c'.repeat(24),
    code: 'VL-ABC123',
    amountCents: 1500,
    balanceCents: 500,
    expiresAt: null,
    issuedBy: null,
    compensation: { reason: 'Disco rayado' },
    redemptions: [
      {
        ticketId: tickets[0]!.id,
        number: 3,
        amountCents: 1000,
        createdAt: '2026-11-18T09:32:00.000Z',
      },
    ],
    createdAt: '2026-11-19T10:00:00.000Z',
  };

  it('lists the compensation vouchers with the tickets, apart from their total', async () => {
    const { fixture, api, printer } = await setup(undefined, undefined, [compensation]);
    expect(api.vouchers).toHaveBeenCalledWith({ kind: 'listed' });
    // The newest first: the voucher was given after the tickets.
    expect(numbers(fixture)).toEqual(['VL-ABC123', '000003', '000002', '000001']);
    expect(el(fixture).querySelector('.shown')?.textContent).toContain('3 tickets');
    expect(el(fixture).querySelector('.shown')?.textContent).toContain('1 vale');
    expect(el(fixture).querySelector('.shown')?.textContent).not.toContain('15,00');

    const detail = el(fixture).querySelector('.detail')!;
    expect(detail.querySelector('h2')?.textContent).toContain('VL-ABC123');
    expect(detail.textContent).toContain('no cuenta en el cierre de caja');
    expect(detail.textContent).toContain('Disco rayado');
    expect(detail.textContent).toContain('Ticket n.º 000003');
    [...detail.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.includes('Imprimir vale'))!
      .click();
    expect(printer.printVoucher).toHaveBeenCalled();
  });

  it('shows a gift voucher with its balance and the ticket that sold it, out of the total', async () => {
    const seller: Ticket = {
      ...tickets[0]!,
      id: '9'.repeat(24),
      number: 9,
      lines: [],
      totalCents: 0,
      payment: 'cash',
      giftVouchers: [{ code: 'VL-GFT234', amountCents: 5000, expiresAt: null }],
      createdAt: '2026-11-19T10:00:00.000Z',
    };
    const gift: Voucher = {
      ...compensation,
      code: 'VL-GFT234',
      amountCents: 5000,
      balanceCents: 5000,
      issuedBy: { ticketId: seller.id, number: 9 },
      gift: true,
      redemptions: [],
      createdAt: '2026-11-19T10:00:01.000Z',
    };
    delete gift.compensation;
    const { fixture } = await setup(() => of([seller]), undefined, [gift]);
    expect(numbers(fixture)).toEqual(['VL-GFT234', '000009']);
    const shown = el(fixture).querySelector('.shown')?.textContent ?? '';
    expect(shown).toContain('0,00');
    expect(shown).toContain('en cheques regalo');
    const row = el(fixture).querySelector('tbody tr')!;
    expect(row.textContent).toContain('Cheque');
    const detail = () => el(fixture).querySelector('.detail')!;
    expect(detail().textContent).toContain('ticket n.º 000009');

    [...detail().querySelectorAll<HTMLButtonElement>('button.link')][0]!.click();
    fixture.detectChanges();
    expect(detail().textContent).toContain('VL-GFT234');
    expect(detail().querySelector('.total')?.textContent).toContain('50,00');
    // No voucher can pay for it, and there is nothing to exchange, to rectify or to give.
    expect(option(fixture, 'Ticket regalo')?.disabled).toBe(true);
    expect(option(fixture, 'Aplicar vale')).toBeUndefined();
    expect(detail().textContent).not.toContain('Cambio');
  });

  /** Types the code in the void dialog and gives back its confirm button. */
  async function typeVoidCode(
    fixture: ComponentFixture<TicketsPage>,
    code: string,
  ): Promise<HTMLButtonElement> {
    // The ngModel of the box registers before it is typed in.
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    const field = document.querySelector<HTMLInputElement>('#voucher-void-code')!;
    field.value = code;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    return document.querySelector<HTMLButtonElement>('button[form="voucher-void-form"]')!;
  }
  const voidVoucherButton = (fixture: ComponentFixture<TicketsPage>) =>
    [...el(fixture).querySelectorAll<HTMLButtonElement>('.detail button')].find(
      (b) => b.textContent?.trim() === 'Anular vale',
    );

  it('voids a voucher once its code is typed again, however it is written', async () => {
    const { fixture, api } = await setup(undefined, undefined, [compensation]);
    const voidVoucher = vi.fn(() => of({ ...compensation, voidedAt: '2026-12-08T12:00:00.000Z' }));
    Object.assign(api, { voidVoucher });
    voidVoucherButton(fixture)!.click();
    fixture.detectChanges();

    expect((await typeVoidCode(fixture, 'VL-ABC124')).disabled).toBe(true);
    const confirm = await typeVoidCode(fixture, 'vlabc123');
    expect(confirm.disabled).toBe(false);
    confirm.click();
    fixture.detectChanges();

    expect(voidVoucher).toHaveBeenCalledWith(compensation.id, 'vlabc123');
    const detail = el(fixture).querySelector('.detail')!;
    expect(detail.textContent).toContain('Anulado');
    expect(detail.textContent).not.toContain('Imprimir vale');
    expect(voidVoucherButton(fixture)).toBeUndefined();
    expect(TestBed.inject(NoticeService).current()?.text).toBe(
      `Vale ${compensation.code} anulado.`,
    );
  });

  it('voids the voucher an exchange left from its ticket, which shows how it is now', async () => {
    const issued: Voucher = {
      ...compensation,
      id: 'e'.repeat(24),
      code: 'VL-XYZ789',
      issuedBy: { ticketId: tickets[0]!.id, number: 3 },
    };
    delete issued.compensation;
    const exchange: Ticket = {
      ...tickets[0]!,
      voucherIssued: { code: issued.code, amountCents: issued.amountCents, expiresAt: null },
    };
    const voided = { ...issued, voidedAt: '2026-12-08T12:00:00.000Z' };
    const voidVoucher = vi.fn(() => of(voided));
    const { fixture } = await setup(() => of([exchange]), undefined, [], {
      voucher: vi.fn(() => of(issued)),
      voidVoucher,
    });
    const card = () => el(fixture).querySelector('[aria-label="Vale emitido"]')!;
    expect(card().textContent).toContain('Con saldo');
    voidVoucherButton(fixture)!.click();
    fixture.detectChanges();
    (await typeVoidCode(fixture, issued.code)).click();
    fixture.detectChanges();
    expect(voidVoucher).toHaveBeenCalledWith(issued.id, issued.code);
    expect(card().textContent).toContain('Anulado');
  });

  it('filters by what is shown, by state for the till and by close', async () => {
    const { fixture, api } = await setup(undefined, undefined, [compensation]);
    openFilters(fixture);
    const pick = (label: string) => {
      [...document.querySelectorAll<HTMLButtonElement>('.filter-fields button')]
        .find((b) => b.textContent?.trim() === label)!
        .click();
      fixture.detectChanges();
    };

    pick('Vales');
    expect(numbers(fixture)).toEqual(['VL-ABC123']);
    // What is shown only filters what is loaded: the server is not asked again.
    expect(api.tickets).toHaveBeenCalledTimes(1);
    expect(api.vouchers).toHaveBeenCalledTimes(1);
    pick('Gastados');
    expect(numbers(fixture)).toEqual([]);
    pick('Con saldo');
    expect(numbers(fixture)).toEqual(['VL-ABC123']);

    pick('Tickets');
    expect(numbers(fixture)).toEqual(['000003', '000002', '000001']);
    pick('Abiertos');
    expect(api.tickets).toHaveBeenLastCalledWith({ limit: 200, state: 'open' });

    const close = document.querySelector<HTMLInputElement>('#tickets-close')!;
    close.value = '7';
    close.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(api.tickets).toHaveBeenLastCalledWith({ limit: 200, close: 7, state: 'open' });
  });

  it('says in its own column whether each ticket is open, in a close or voided', async () => {
    const { fixture } = await setup(() =>
      of([
        { ...tickets[0]! },
        { ...tickets[1]!, cashClose: 4 },
        { ...tickets[2]!, voidedAt: '2026-11-18T10:00:00.000Z' },
      ]),
    );
    const states = [...el(fixture).querySelectorAll('tbody td.c-state')].map((td) =>
      td.textContent?.trim(),
    );
    expect(states).toEqual(['Abierto', 'Cierre n.º 4', 'Anulado']);
  });

  it('shows the tickets of the close named in the address, asked for once', async () => {
    const { fixture, api } = await setup(undefined, { cierre: '4' });
    expect(api.tickets).toHaveBeenCalledTimes(1);
    expect(api.tickets).toHaveBeenLastCalledWith({ limit: 200, close: 4 });
    expect(el(fixture).querySelector('app-filter-menu .count')?.textContent?.trim()).toBe('1');
    openFilters(fixture);
    expect(document.querySelector<HTMLInputElement>('#tickets-close')?.value).toBe('4');
  });

  it('sends a ticket to Ventas to rectify it, and not a voided one', async () => {
    const voided = { ...tickets[1]!, voidedAt: '2026-11-18T10:00:00.000Z' };
    const { fixture } = await setup(() => of([tickets[0]!, voided]));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    option(fixture, 'Rectificar')!.click();
    expect(navigate).toHaveBeenCalledWith(['/gestion/ventas'], {
      queryParams: { rectificar: '2026-000003' },
    });

    el(fixture).querySelectorAll<HTMLButtonElement>('.row-key')[1]!.click();
    fixture.detectChanges();
    // A voided ticket offers no copies or corrections, «Rectificar» included.
    expect(option(fixture, 'Rectificar')).toBeUndefined();
  });

  describe('rectifying invoices', () => {
    const original: Ticket = {
      ...tickets[1]!,
      payment: 'cash',
      rectifiedBy: [{ ticketId: 'f'.repeat(24), number: 1, series: 'R' }],
    };
    const rectifying: Ticket = {
      id: 'f'.repeat(24),
      number: 1,
      series: 'R',
      lines: [],
      returns: [
        {
          productId: original.lines[0]!.productId,
          name: 'Agua',
          quantity: 2,
          unitPriceCents: 60,
          restock: true,
        },
      ],
      totalCents: -120,
      payment: 'card',
      rectifies: { ticketId: original.id, number: 2, createdAt: original.createdAt },
      createdAt: '2026-11-19T09:00:00.000Z',
    };

    it('lists one as «R-…», tagged, and links it both ways with its original', async () => {
      const { fixture } = await setup(() => of([rectifying, tickets[0]!, original]));
      const list = el(fixture).querySelector('.list')!;
      expect(numbers(fixture)[0]).toContain('R-000001');
      expect(list.textContent).toContain('Rectificativa');
      expect(list.textContent).toContain('Rectificado');

      // It opens first: its title, the ticket it corrects, what it takes off and the refund.
      expect(receiptTitle(fixture)).toContain('Rectificativa R-000001');
      const receipt = el(fixture).querySelector('.detail')!;
      expect(receipt.textContent?.replace(/\s+/g, ' ')).toContain('Rectifica al n.º 000002');
      expect(receipt.textContent).toContain('Se quita del ticket n.º 000002');
      expect(el(fixture).querySelector('.pay-row')?.textContent).toContain('Devuelto a la tarjeta');
      // A rectifying invoice is corrected through its original, and is no exchange.
      expect(option(fixture, 'Rectificar')).toBeUndefined();
      expect(action(fixture, 'Cambio')).toBeUndefined();

      el(fixture).querySelectorAll<HTMLButtonElement>('.row-key')[2]!.click();
      fixture.detectChanges();
      expect(el(fixture).querySelector('.detail')?.textContent?.replace(/\s+/g, ' ')).toContain(
        'Rectificado por R-000001',
      );
      // The original cannot be voided while it has rectifications.
      const voiding = action(fixture, 'Anular') as HTMLButtonElement;
      expect(voiding.disabled).toBe(true);
      expect(voiding.title).toContain('rectificativas');
    });

    it('finds one by «R-1» and not the ticket n.º 1', async () => {
      const { fixture } = await setup(() => of([rectifying, ...tickets]));
      type(fixture, 'R-1');
      expect(numbers(fixture)).toHaveLength(1);
      expect(numbers(fixture)[0]).toContain('R-000001');
    });
  });

  it('applies a voucher forgotten at the till: it says what goes back and saves it', async () => {
    const paid = { ...tickets[0]!, payment: 'cash' as const };
    const voucher: Voucher = {
      id: '9'.repeat(24),
      code: 'VL-7Q3K2M',
      amountCents: 300,
      balanceCents: 300,
      expiresAt: null,
      issuedBy: null,
      redemptions: [],
      createdAt: '2026-11-01T10:00:00.000Z',
    };
    const saved: Ticket = {
      ...paid,
      voucherPaid: { code: voucher.code, amountCents: 300, balanceCents: 0 },
    };
    const { fixture, api } = await setup(() => of([paid, ...tickets.slice(1)]));
    const lookUp = vi.fn(() => of(voucher));
    const updateTicket = vi.fn(() => of(saved));
    Object.assign(api, { voucher: lookUp, updateTicket });

    option(fixture, 'Aplicar vale')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const code = document.querySelector<HTMLInputElement>('#ticket-voucher-code')!;
    code.value = 'vl-7q3k2m';
    code.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    code.form!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(lookUp).toHaveBeenCalledWith('VL-7Q3K2M');
    const dialog = modal()!;
    expect(dialog.textContent).toMatch(/Devuelve 3,00\s€ en efectivo al cliente/);

    [...dialog.querySelectorAll<HTMLButtonElement>('.btn.primary')]
      .find((node) => node.textContent?.includes('Aplicar vale'))!
      .click();
    fixture.detectChanges();
    expect(updateTicket).toHaveBeenCalledWith(paid.id, { voucher: { code: 'VL-7Q3K2M' } });
    // With the voucher on it, the ticket shows it and cannot take another.
    expect(option(fixture, 'Aplicar vale')).toBeUndefined();
  });
});
