import { gone, modal } from '../../../core/ui/modal.testing';
import { DeferBlockState, TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import {
  EMPTY_SHOP,
  ticketNumbersNamed,
  type CreateCompensationVoucher,
  type CreateTicket,
  type Product,
  type StockCategory,
  type Ticket,
  type Voucher,
} from '@rayrecords/shared';
import { NEVER, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../../../core/api/api-client';
import { signIn } from '../../../core/auth/sign-in.testing';
import { TicketPrinter } from '../../../core/print/ticket-printer';
import { CartStore } from './cart.store';
import { TOAST_MS } from '../../../core/ui/toast';
import { PHONE_QUERY } from '../../../core/ui/viewport';
import { SalesPage } from './sales-page';

const LOOK = { icon: 'tag', color: '#ededed', iconColor: '#2b2b2b' } as const;

const DRINKS = 'a'.repeat(24);

const categories: StockCategory[] = [
  { id: DRINKS, name: 'Bebidas', ...LOOK, createdAt: '2026-11-01T00:00:00.000Z' },
];

function product(id: number, overrides: Partial<Product>): Product {
  return {
    id: String(id).padStart(24, '0'),
    name: 'Producto',
    categoryId: null,
    manufacturerId: null,
    quantity: 5,
    minQuantity: 0,
    priceCents: 100,
    costCents: 0,
    vatRate: 21,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

const water = product(1, { name: 'Agua', categoryId: DRINKS, quantity: 2, priceCents: 60 });
const coffee = product(2, { name: 'Café', categoryId: DRINKS, quantity: 12, priceCents: 350 });
const batteries = product(3, { name: 'Pilas', quantity: 0, priceCents: 500 });
const products = [water, coffee, batteries];

const ticket: Ticket = {
  id: 'c'.repeat(24),
  number: 7,
  lines: [],
  totalCents: 470,
  createdAt: '2026-11-18T10:00:00.000Z',
};

describe('SalesPage', () => {
  async function setup(overrides: Partial<Record<keyof ApiClient, unknown>> = {}) {
    const api = {
      products: () => of(products),
      stockCategories: () => of(categories),
      topProducts: () => of([{ productId: coffee.id, units: 30 }]),
      business: () => of(EMPTY_SHOP),
      createTicket: vi.fn((_input: CreateTicket) => of(ticket)),
      ...overrides,
    };
    const printer = { print: vi.fn(), printVoucher: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiClient, useValue: api },
        { provide: TicketPrinter, useValue: printer },
      ],
    });
    signIn();
    const fixture = TestBed.createComponent(SalesPage);
    fixture.detectChanges();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    // The dialogs, which the page makes when the first of them opens.
    for (const dialogs of await fixture.getDeferBlocks())
      await dialogs.render(DeferBlockState.Complete);
    return { fixture, api, printer };
  }

  const el = (fixture: ComponentFixture<SalesPage>) => fixture.nativeElement as HTMLElement;
  const tileNames = (fixture: ComponentFixture<SalesPage>) =>
    [...el(fixture).querySelectorAll('.tile-name')].map((node) => node.textContent?.trim());
  const tile = (fixture: ComponentFixture<SalesPage>, name: string) =>
    [...el(fixture).querySelectorAll<HTMLElement>('.tile')].find(
      (node) => node.querySelector('.tile-name')?.textContent?.trim() === name,
    )!;
  const lineNames = (fixture: ComponentFixture<SalesPage>) =>
    [...el(fixture).querySelectorAll('.line-name')].map((node) => node.textContent?.trim());
  const button = (root: HTMLElement, label: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find(
      (node) =>
        node.getAttribute('aria-label') === label || node.textContent?.trim().startsWith(label),
    )!;

  /** The print button, then «Efectivo» or «Tarjeta» in «Cobrar» when there is something to pay. */
  function printTicket(
    fixture: ComponentFixture<SalesPage>,
    method: 'Efectivo' | 'Tarjeta' = 'Efectivo',
  ): void {
    button(el(fixture), 'Imprimir').click();
    fixture.detectChanges();
    // «Cobrar» opens over the page (PrimeNG puts it outside the fixture's element).
    const pay = [...document.querySelectorAll<HTMLButtonElement>('.method')].find((node) =>
      node.textContent?.includes(method),
    );
    pay?.click();
    fixture.detectChanges();
  }

  function addToCart(fixture: ComponentFixture<SalesPage>, name: string): void {
    tile(fixture, name).querySelector<HTMLButtonElement>('.add')!.click();
    fixture.detectChanges();
  }

  it('lets one or two products grow to three columns, and not more', async () => {
    const { fixture } = await setup({ products: () => of([water, coffee]) });
    const bento = el(fixture).querySelector('.bento')!;
    expect(bento.classList.contains('few')).toBe(true);
    // With room to grow, even a card that is not a best seller shows the word on its button.
    expect(tile(fixture, 'Agua').querySelector('.add')?.textContent).toContain('Añadir');
  });

  it('keeps the usual cards when there are more than two products', async () => {
    const { fixture } = await setup();
    expect(el(fixture).querySelector('.bento')!.classList.contains('few')).toBe(false);
  });

  it('draws a long catalogue as its end comes near, and starts over with each category', async () => {
    let reach = () => undefined as void;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(seen: (entries: { isIntersecting: boolean }[]) => void) {
          reach = () => seen([{ isIntersecting: true }]);
        }
        observe() {}
        disconnect() {}
      },
    );
    try {
      const many = Array.from({ length: 130 }, (_, i) =>
        product(i + 1, { name: `Producto ${i + 1}`, categoryId: DRINKS }),
      );
      const { fixture } = await setup({ products: () => of(many) });
      expect(tileNames(fixture)).toHaveLength(60);
      reach();
      fixture.detectChanges();
      expect(tileNames(fixture)).toHaveLength(120);
      reach();
      fixture.detectChanges();
      expect(tileNames(fixture)).toHaveLength(130);
      expect(el(fixture).querySelector('.more')).toBeNull();

      cat(fixture, 'Bebidas').click();
      fixture.detectChanges();
      expect(tileNames(fixture)).toHaveLength(60);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('announces the loading until the products arrive', async () => {
    const { fixture } = await setup({ products: () => NEVER });
    expect(el(fixture).querySelector('.sr-only[role="status"]')?.textContent).toContain('Cargando');
  });

  it('shows the best seller first, on a wide card', async () => {
    const { fixture } = await setup();
    expect(tileNames(fixture)).toEqual(['Café', 'Agua', 'Pilas']);
    expect(tile(fixture, 'Café').classList.contains('wide')).toBe(true);
    expect(tile(fixture, 'Agua').classList.contains('wide')).toBe(false);
  });

  it('a sold-out product can be neither added nor dragged', async () => {
    const { fixture } = await setup();
    const soldOut = tile(fixture, 'Pilas');
    expect(soldOut.querySelector<HTMLButtonElement>('.add')!.disabled).toBe(true);
    expect(soldOut.getAttribute('draggable')).toBeNull();
    expect(tile(fixture, 'Agua').getAttribute('draggable')).toBe('true');
  });

  const cat = (fixture: ComponentFixture<SalesPage>, label: string) =>
    [...el(fixture).querySelectorAll<HTMLButtonElement>('.cat')].find(
      (node) => node.textContent?.trim() === label,
    )!;

  it('does not offer what is off sale', async () => {
    const { fixture } = await setup({ products: () => of([{ ...water, inactive: true }, coffee]) });
    expect(tileNames(fixture)).toEqual(['Café']);
  });

  it('puts the categories above the products and filters by the one picked', async () => {
    const { fixture } = await setup();
    const labels = [...el(fixture).querySelectorAll('.cat')].map((n) => n.textContent?.trim());
    expect(labels).toEqual(['Todas', 'Bebidas', 'Sin categoría']);
    const bar = el(fixture).querySelector('.categories')!;
    const grid = el(fixture).querySelector('.tiles')!;
    expect(bar.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    cat(fixture, 'Bebidas').click();
    fixture.detectChanges();
    expect(tileNames(fixture)).toEqual(['Café', 'Agua']);
    expect(el(fixture).querySelector('.cat[aria-pressed="true"]')?.textContent?.trim()).toBe(
      'Bebidas',
    );
  });

  it('shows the arrows only when the categories do not fit, and they move the selection', async () => {
    const { fixture } = await setup();
    expect(button(el(fixture), 'Categoría siguiente')).toBeUndefined();

    // jsdom has no layout: say by hand where the last category ends and how wide the bar is.
    const strip = el(fixture).querySelector<HTMLElement>('.cat-strip')!;
    const measure = (needed: number) => {
      const last = strip.lastElementChild!;
      Object.defineProperty(last, 'offsetLeft', { value: needed - 100, configurable: true });
      Object.defineProperty(last, 'offsetWidth', { value: 100, configurable: true });
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
    };
    Object.defineProperty(strip.parentElement!, 'clientWidth', { value: 600, configurable: true });
    measure(900);

    // Both arrows are always on: they loop around the categories.
    button(el(fixture), 'Categoría siguiente').click();
    fixture.detectChanges();
    expect(tileNames(fixture)).toEqual(['Café', 'Agua']);

    // From the first category, back goes to the last one.
    button(el(fixture), 'Categoría anterior').click();
    button(el(fixture), 'Categoría anterior').click();
    fixture.detectChanges();
    expect(tileNames(fixture)).toEqual(['Pilas']);

    // And forwards from the last one goes back to the first.
    button(el(fixture), 'Categoría siguiente').click();
    fixture.detectChanges();
    expect(el(fixture).querySelector('.cat[aria-pressed="true"]')?.textContent?.trim()).toBe(
      'Todas',
    );

    // They fit: no arrows, however wide the strip is with its padding, and however often it is measured.
    Object.defineProperty(strip, 'scrollWidth', { value: 606, configurable: true });
    for (let time = 0; time < 2; time++) {
      measure(500);
      expect(button(el(fixture), 'Categoría anterior')).toBeUndefined();
    }
  });

  it('lays a card out as name, stock, then price and the add button', async () => {
    const { fixture } = await setup();
    // A small card with no badge starts with the name and its button is just the plus.
    const small = tile(fixture, 'Agua');
    expect(small.querySelector('.badge')).toBeNull();
    expect(small.firstElementChild?.classList.contains('tile-name')).toBe(true);
    expect(small.children[1]?.textContent?.trim()).toBe('2 en stock');
    expect(small.querySelector('.tile-foot .tile-price')?.textContent).toContain('0,60');
    const add = small.querySelector<HTMLButtonElement>('.add')!;
    expect(add.classList.contains('icon')).toBe(true);
    expect(add.textContent?.trim()).toBe('');
    expect(add.getAttribute('aria-label')).toBe('Añadir Agua al carrito');

    // The best seller keeps its badge on top and the word on its button.
    const big = tile(fixture, 'Café');
    expect(big.querySelector('.badge')?.textContent).toContain('Más vendido');
    expect(big.querySelector('.add')?.textContent?.trim()).toBe('Añadir');
    expect(tile(fixture, 'Pilas').children[1]?.textContent?.trim()).toBe('Agotado');
  });

  it('opens and closes the cart sheet from its bar, with aria-expanded and Escape', async () => {
    const { fixture } = await setup();
    const toggle = el(fixture).querySelector<HTMLButtonElement>('.sheet-toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    addToCart(fixture, 'Café');
    expect(toggle.textContent).toContain('1 artículo');

    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    el(fixture)
      .querySelector('.cart')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    // Not a phone in jsdom: Escape only acts on the sheet.
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('drags the cart sheet of a phone between its two places', async () => {
    vi.stubGlobal('matchMedia', (media: string) => ({ matches: media === PHONE_QUERY }));
    const { fixture } = await setup();
    const sheet = el(fixture).querySelector<HTMLElement>('.cart')!;
    const toggle = sheet.querySelector<HTMLButtonElement>('.sheet-toggle')!;
    vi.spyOn(sheet, 'offsetHeight', 'get').mockReturnValue(500);
    vi.spyOn(
      sheet.querySelector<HTMLElement>('.cart-head')!,
      'offsetHeight',
      'get',
    ).mockReturnValue(100);
    const pointer = (type: string, target: EventTarget, clientY: number) =>
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientY }));
    const drag = (from: number, to: number) => {
      pointer('pointerdown', toggle, from);
      pointer('pointermove', document, to);
      const translate = sheet.style.translate;
      pointer('pointerup', document, to);
      // The browser sends a click after the release: the drag has already done it.
      toggle.click();
      fixture.detectChanges();
      return { translate, open: toggle.getAttribute('aria-expanded') };
    };
    // It goes no further than its travel, and a short pull springs back.
    expect(drag(700, 100)).toEqual({ translate: '0 -400px', open: 'true' });
    expect(sheet.style.translate).toBe('');
    expect(sheet.classList).not.toContain('sheet-dragging');
    expect(drag(100, 140)).toEqual({ translate: '0 40px', open: 'true' });
    expect(drag(100, 200)).toEqual({ translate: '0 100px', open: 'false' });
    vi.unstubAllGlobals();
  });

  it('has «Canjear» in the header of the cart', async () => {
    const { fixture } = await setup();
    const head = el(fixture).querySelector<HTMLElement>('.cart-head')!;
    expect(head.querySelector('.redeem')?.textContent?.trim()).toBe('Canjear');
    head.querySelector<HTMLButtonElement>('.redeem')!.click();
    expect((fixture.componentInstance as unknown as { redeemOpen(): boolean }).redeemOpen()).toBe(
      true,
    );
  });

  it('empties the cart and parks a sale from the links at the bottom of the body', async () => {
    const { fixture } = await setup();
    const links = () =>
      [...el(fixture).querySelectorAll('.links .link:not(.redeem-link)')].map((node) =>
        node.textContent?.trim(),
      );
    expect(links()).toEqual([]);

    addToCart(fixture, 'Café');
    expect(links()).toEqual(['Vaciar carrito', 'Aparcar venta']);
    button(el(fixture), 'Aparcar venta').click();
    fixture.detectChanges();
    expect(lineNames(fixture)).toEqual([]);
    expect(links()).toEqual(['Recuperar venta aparcada']);

    // Another customer meanwhile: bringing the parked sale back parks this one in its place.
    addToCart(fixture, 'Agua');
    button(el(fixture), 'Recuperar venta aparcada').click();
    fixture.detectChanges();
    expect(lineNames(fixture)).toEqual(['Café']);
    expect(TestBed.inject(CartStore).parked()?.lines).toEqual([
      { productId: water.id, quantity: 1 },
    ]);

    button(el(fixture), 'Vaciar carrito').click();
    fixture.detectChanges();
    expect(lineNames(fixture)).toEqual([]);
  });

  it('rings up an appointment sent from the agenda, apart from the sale there was', async () => {
    const cut = product(9, { name: 'Peluquería', noStock: true, openPrice: true, priceCents: 0 });
    const createTicket = vi.fn((_input: CreateTicket) => NEVER);
    const id = 'e'.repeat(24);
    const { fixture } = await setup({
      products: () => of([water, coffee, cut]),
      appointmentCharge: () =>
        of({ id, name: 'Iria', serviceName: 'Corte', priceCents: 1500, productId: cut.id }),
      createTicket,
    });
    addToCart(fixture, 'Café');
    fixture.componentRef.setInput('cita', id);
    fixture.detectChanges();
    expect(lineNames(fixture)).toEqual(['Peluquería']);
    expect(el(fixture).querySelector('.cart-total strong')?.textContent).toContain('15,00');
    expect(el(fixture).querySelector('.inset-card')?.textContent).toContain('Cita de Iria');
    const cart = TestBed.inject(CartStore);
    expect(cart.parked()?.lines).toHaveLength(1);
    (fixture.componentInstance as unknown as { generateTicket(p: object): void }).generateTicket({
      method: 'card',
    });
    expect(createTicket.mock.calls[0]![0]).toMatchObject({
      lines: [{ productId: cut.id, quantity: 1, unitPriceCents: 1500 }],
      appointmentId: id,
    });
    // Emptying the cart lets go of the appointment.
    cart.clear();
    expect(cart.appointment()).toBeNull();
  });

  it('lays a line out as name and unit price, quantity, total and the bin', async () => {
    const { fixture } = await setup();
    addToCart(fixture, 'Café');
    const line = el(fixture).querySelector<HTMLElement>('.line')!;
    expect([...line.children].map((node) => node.className.split(' ')[0])).toEqual([
      'line-text',
      'stepper',
      'line-total',
      'btn',
    ]);
    expect(line.querySelector('.line-unit')?.textContent).toContain('3,50');
  });

  it('adds with the button, up to the stock, and totals the cart', async () => {
    const { fixture } = await setup();
    expect(el(fixture).querySelector('.cart-empty')).not.toBeNull();

    addToCart(fixture, 'Agua');
    addToCart(fixture, 'Agua');
    addToCart(fixture, 'Café');
    expect(lineNames(fixture)).toEqual(['Agua', 'Café']);
    expect(tile(fixture, 'Agua').querySelector<HTMLButtonElement>('.add')!.disabled).toBe(true);
    expect(el(fixture).querySelector('.cart-total strong')?.textContent).toContain('4,70');
  });

  it('adds a card dropped on the cart', async () => {
    const { fixture } = await setup();
    const cartBox = el(fixture).querySelector<HTMLElement>('.cart')!;
    tile(fixture, 'Café').dispatchEvent(new Event('dragstart'));
    fixture.detectChanges();
    expect(cartBox.classList.contains('drop-ready')).toBe(true);

    cartBox.dispatchEvent(new Event('drop'));
    fixture.detectChanges();
    expect(lineNames(fixture)).toEqual(['Café']);
    expect(cartBox.classList.contains('drop-ready')).toBe(false);
  });

  it('changes the quantity, corrects what is typed and removes a line', async () => {
    const { fixture } = await setup();
    addToCart(fixture, 'Café');
    const line = () => el(fixture).querySelector<HTMLElement>('.line')!;
    const input = () => line().querySelector<HTMLInputElement>('input')!;

    button(line(), 'Una unidad más').click();
    fixture.detectChanges();
    expect(input().value).toBe('2');

    input().value = '99';
    input().dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(input().value).toBe('12');
    expect(button(line(), 'Una unidad más').disabled).toBe(true);

    button(line(), 'Quitar Café del carrito').click();
    fixture.detectChanges();
    expect(lineNames(fixture)).toEqual([]);
  });

  describe('the foot', () => {
    const opt = (fixture: ComponentFixture<SalesPage>, label: string) =>
      button(el(fixture).querySelector<HTMLElement>('.opts')!, label);
    const page = (fixture: ComponentFixture<SalesPage>) =>
      fixture.componentInstance as unknown as {
        giftOpen(): boolean;
        customerOpen(): boolean;
        setGift(on: boolean): void;
        setCustomer(customer: unknown): void;
      };

    it('shows the total, then the print button, then Factura and Regalo, always', async () => {
      const { fixture } = await setup();
      const foot = el(fixture).querySelector<HTMLElement>('.cart-foot')!;
      expect([...foot.children].map((node) => node.className)).toEqual([
        'cart-total',
        'btn primary ticket',
        'opts',
      ]);
      expect(foot.querySelector('.cart-total')?.textContent).toContain('Total · IVA incluido');
      // No price on the button: the total is right above it.
      expect(foot.querySelector('.ticket')?.textContent?.trim()).toBe('Imprimir ticket');
      expect(opt(fixture, 'Factura')).toBeTruthy();
      expect(opt(fixture, 'Regalo')).toBeTruthy();
    });

    it('sells as a gift once it is added from its window, and forgets it afterwards', async () => {
      const { fixture, api } = await setup();
      addToCart(fixture, 'Agua');
      opt(fixture, 'Regalo').click();
      expect(page(fixture).giftOpen()).toBe(true);
      page(fixture).setGift(true);
      fixture.detectChanges();
      expect(opt(fixture, 'Regalo añadido').getAttribute('aria-pressed')).toBe('true');

      printTicket(fixture);
      fixture.detectChanges();
      expect(api.createTicket).toHaveBeenCalledWith({
        payment: 'cash',
        lines: [{ productId: water.id, quantity: 1 }],
        gift: true,
      });
      expect(opt(fixture, 'Regalo').getAttribute('aria-pressed')).toBe('false');
    });

    it('makes the ticket out to the customer saved from «Factura»', async () => {
      const { fixture, api } = await setup();
      const customer = { name: 'Ana Ruiz', taxId: '12345678Z', address: 'Rua Augusta 120' };
      addToCart(fixture, 'Agua');
      opt(fixture, 'Factura').click();
      expect(page(fixture).customerOpen()).toBe(true);
      page(fixture).setCustomer(customer);
      fixture.detectChanges();
      expect(opt(fixture, 'Factura').textContent).toContain('Factura · Ana');
      expect(opt(fixture, 'Factura').classList.contains('filled')).toBe(true);
      expect(opt(fixture, 'Factura').querySelector('.edit-mark')).not.toBeNull();

      printTicket(fixture);
      expect(api.createTicket).toHaveBeenCalledWith({
        payment: 'cash',
        lines: [{ productId: water.id, quantity: 1 }],
        customer,
      });
    });
  });

  describe('exchange', () => {
    const sold = (unitPriceCents: number, quantity = 1): Ticket => ({
      id: 'd'.repeat(24),
      number: 4,
      lines: [{ productId: water.id, name: 'Agua', quantity, unitPriceCents }],
      totalCents: unitPriceCents * quantity,
      createdAt: new Date().toISOString(),
    });
    const load = (fixture: ComponentFixture<SalesPage>, value: Ticket) => {
      (fixture.componentInstance as unknown as { loadTicket(t: Ticket): void }).loadTicket(value);
      fixture.detectChanges();
    };
    const tick = (fixture: ComponentFixture<SalesPage>) => {
      el(fixture).querySelector<HTMLInputElement>('.return input[type="checkbox"]')!.click();
      fixture.detectChanges();
    };

    it('opens «Canjear» with the ticket sent from Tickets and drops it from the address', async () => {
      const lookUpTickets = vi.fn(() => of([]));
      const { fixture } = await setup({ lookUpTickets, business: () => of(EMPTY_SHOP) });
      fixture.componentRef.setInput('cambio', '000051');
      fixture.detectChanges();
      const page = fixture.componentInstance as unknown as {
        redeemOpen(): boolean;
        redeemLookup(): string;
      };
      expect(page.redeemOpen()).toBe(true);
      expect(page.redeemLookup()).toBe('000051');
      expect(lookUpTickets).toHaveBeenCalledWith({ number: ticketNumbersNamed('51') });
      expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith([], {
        queryParams: { cambio: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    });

    it('shows the ticket as a card with every line unticked', async () => {
      const { fixture } = await setup();
      load(fixture, sold(200));
      const card = el(fixture).querySelector<HTMLElement>('.inset-card')!;
      expect(card.querySelector('.inset-card-head strong')?.textContent).toContain(
        'Ticket n.º 000004',
      );
      expect(card.querySelector('.inset-card-head .inset-card-close')).not.toBeNull();
      expect(card.textContent).toContain('Marca lo que devuelve el cliente.');
      expect(card.querySelector<HTMLInputElement>('.return input[type="checkbox"]')!.checked).toBe(
        false,
      );
      // Nothing ticked: nothing to print yet.
      expect(button(el(fixture), 'Imprimir ticket').disabled).toBe(true);
    });

    it('takes the ticked returns off the total and sends them with the sale', async () => {
      const { fixture, api } = await setup();
      addToCart(fixture, 'Café');
      load(fixture, sold(200));
      tick(fixture);
      button(el(fixture), 'Defectuoso').click();
      fixture.detectChanges();
      expect(el(fixture).querySelector('.cart-total')?.textContent).toContain('A pagar');
      expect(el(fixture).querySelector('.cart-total strong')?.textContent).toContain('1,50');
      expect(el(fixture).querySelector('.sum-list')?.textContent).toContain('−2,00');

      printTicket(fixture);
      expect(api.createTicket).toHaveBeenCalledWith({
        payment: 'cash',
        lines: [{ productId: coffee.id, quantity: 1 }],
        exchange: {
          ticketId: 'd'.repeat(24),
          returns: [{ productId: water.id, quantity: 1, restock: false }],
        },
      });
      // Once printed the ticket is gone with the cart.
      expect(el(fixture).querySelector('.inset-card')).toBeNull();
    });

    it('returns more than one unit with the stepper of the line', async () => {
      const { fixture } = await setup();
      load(fixture, sold(200, 3));
      tick(fixture);
      button(el(fixture).querySelector<HTMLElement>('.return')!, 'Una unidad más').click();
      fixture.detectChanges();
      expect(el(fixture).querySelector('.return-price')?.textContent).toContain('−4,00');
    });

    it('leaves what is over in a voucher and prints with nothing to pay', async () => {
      const { fixture, api } = await setup();
      addToCart(fixture, 'Agua');
      load(fixture, sold(500));
      tick(fixture);
      expect(el(fixture).querySelector('.tail .alert')?.textContent).toContain('4,40');
      expect(el(fixture).querySelector('.cart-total strong')?.textContent).toContain('0,00');
      button(el(fixture), 'Imprimir cambio y vale').click();
      expect(api.createTicket).toHaveBeenCalledTimes(1);
    });

    it('closes a return with nothing new: all of it goes to a voucher', async () => {
      const { fixture, api } = await setup();
      load(fixture, sold(500));
      tick(fixture);
      button(el(fixture), 'Imprimir cambio y vale').click();
      expect(api.createTicket).toHaveBeenCalledWith({
        lines: [],
        exchange: {
          ticketId: 'd'.repeat(24),
          returns: [{ productId: water.id, quantity: 1, restock: true }],
        },
      });
    });

    it('adds another of the same product with «Otro igual»', async () => {
      const { fixture } = await setup();
      load(fixture, sold(60));
      tick(fixture);
      button(el(fixture), 'Otro igual').click();
      fixture.detectChanges();
      expect(lineNames(fixture)).toEqual(['Agua']);
    });

    it('keeps the loaded ticket and its returns when leaving Ventas and coming back', async () => {
      const { fixture } = await setup();
      load(fixture, sold(200));
      tick(fixture);
      fixture.destroy();
      const again = TestBed.createComponent(SalesPage);
      again.detectChanges();
      const card = (again.nativeElement as HTMLElement).querySelector('.inset-card');
      expect(card?.textContent).toContain('Ticket n.º 000004');
      expect(card?.querySelector<HTMLInputElement>('.return input[type="checkbox"]')?.checked).toBe(
        true,
      );
    });

    it('drops the ticket with the close button of its card', async () => {
      const { fixture } = await setup();
      addToCart(fixture, 'Café');
      load(fixture, sold(200));
      tick(fixture);
      button(el(fixture), 'Quitar el ticket').click();
      fixture.detectChanges();
      expect(el(fixture).querySelector('.inset-card')).toBeNull();
      expect(el(fixture).querySelector('.cart-total')?.textContent).toContain('Total');
    });
  });

  describe('voucher', () => {
    const apply = (
      fixture: ComponentFixture<SalesPage>,
      balanceCents: number,
      acceptExpired = false,
    ) => {
      (fixture.componentInstance as unknown as { loadVoucher(v: unknown): void }).loadVoucher({
        code: 'VL-AAAAAA',
        balanceCents,
        expiresAt: null,
        acceptExpired,
      });
      fixture.detectChanges();
    };

    it('pays part of the sale and leaves the rest to the till', async () => {
      const { fixture, api } = await setup();
      addToCart(fixture, 'Café');
      apply(fixture, 200);
      expect(el(fixture).querySelector('.inset-card')?.textContent).toContain('Vale VL-AAAAAA');
      expect(el(fixture).querySelector('.sum-list')?.textContent).toContain('−2,00');
      expect(el(fixture).querySelector('.cart-total strong')?.textContent).toContain('1,50');
      printTicket(fixture);
      expect(api.createTicket).toHaveBeenCalledWith({
        payment: 'cash',
        lines: [{ productId: coffee.id, quantity: 1 }],
        voucher: { code: 'VL-AAAAAA' },
      });
    });

    it('says what it pays only in the breakdown, not on its card', async () => {
      const { fixture } = await setup();
      apply(fixture, 1000);
      const card = () => el(fixture).querySelector<HTMLElement>('.inset-card')!;
      expect(card().textContent).toContain('Se aplicará cuando haya algo que pagar.');
      addToCart(fixture, 'Café');
      expect(card().textContent).not.toContain('Se aplicará');
      expect(card().textContent).not.toContain('Paga');
      expect(el(fixture).querySelector('.cart-total strong')?.textContent).toContain('0,00');
    });

    it('sends that the cashier accepted an expired one', async () => {
      const { fixture, api } = await setup();
      addToCart(fixture, 'Café');
      apply(fixture, 100, true);
      expect(el(fixture).querySelector('.inset-card .alert.warning')).not.toBeNull();
      printTicket(fixture);
      expect(api.createTicket).toHaveBeenCalledWith(
        expect.objectContaining({ voucher: { code: 'VL-AAAAAA', acceptExpired: true } }),
      );
    });

    it('can be taken off with the close button of its card', async () => {
      const { fixture } = await setup();
      addToCart(fixture, 'Café');
      apply(fixture, 100);
      button(el(fixture), 'Quitar el vale').click();
      fixture.detectChanges();
      expect(el(fixture).querySelector('.inset-card')).toBeNull();
    });
  });

  describe('rectifying a ticket', () => {
    const original: Ticket = {
      id: 'e'.repeat(24),
      number: 5,
      lines: [{ productId: water.id, name: 'Agua', quantity: 2, unitPriceCents: 50 }],
      totalCents: 100,
      customer: { name: 'Ana Pérez', taxId: '12345678Z', address: 'Calle Mayor 1' },
      payment: 'cash',
      createdAt: '2026-11-18T10:00:00.000Z',
    };
    const rectifying: Ticket = {
      ...ticket,
      id: 'f'.repeat(24),
      number: 1,
      series: 'R',
      totalCents: -50,
      payment: 'card',
      rectifies: { ticketId: original.id, number: 5, createdAt: original.createdAt },
    };

    function start(fixture: ComponentFixture<SalesPage>, number = '000005'): void {
      fixture.componentRef.setInput('rectificar', number);
      fixture.detectChanges();
    }
    const tick = (fixture: ComponentFixture<SalesPage>) => {
      el(fixture).querySelector<HTMLInputElement>('.return input[type="checkbox"]')!.click();
      fixture.detectChanges();
    };
    const method = (name: 'Efectivo' | 'Tarjeta') =>
      [...document.querySelectorAll<HTMLButtonElement>('.method')].find((node) =>
        node.textContent?.includes(name),
      )!;

    it('loads the ticket sent from Tickets as a rectification and drops it from the address', async () => {
      const lookUpTickets = vi.fn(() => of([original]));
      const { fixture } = await setup({ lookUpTickets });
      start(fixture);
      expect(lookUpTickets).toHaveBeenCalledWith({ number: ticketNumbersNamed('5') });
      expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith([], {
        queryParams: { rectificar: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      const card = el(fixture).querySelector('.inset-card.rectify')!;
      expect(card.querySelector('.inset-card-head strong')?.textContent).toContain(
        'Rectificar ticket n.º 000005',
      );
      expect(card.textContent).toContain('factura rectificativa (serie R)');
      expect(card.textContent).toContain('Marca lo que se quita del ticket.');
      expect(el(fixture).querySelector('#cart-title')?.textContent).toContain('Rectificativa');
      // The invoice data of the ticket stays with the rectification.
      expect(el(fixture).querySelector('.opts .opt')?.textContent).toContain('Factura · Ana');
      expect(el(fixture).querySelector('.cart-total')?.textContent).toContain('Diferencia');
      // Nothing taken off or added yet: nothing to print.
      expect(button(el(fixture), 'Imprimir rectificativa').disabled).toBe(true);
    });

    it('does not choose between the tickets of two years with the same number', async () => {
      const newer = { ...original, id: 'd'.repeat(24), number: 2_027_000_005 };
      const { fixture } = await setup({ lookUpTickets: () => of([newer, original]) });
      start(fixture, '5');
      expect(el(fixture).querySelector('.alert')?.textContent).toContain('en varios años');
      expect(TestBed.inject(CartStore).rectifying()).toBe(false);
    });

    it('says why a ticket cannot be rectified and leaves the cart alone', async () => {
      const voided = { ...original, voidedAt: '2026-11-19T10:00:00.000Z' };
      const { fixture } = await setup({ lookUpTickets: () => of([voided]) });
      start(fixture, '5');
      expect(el(fixture).querySelector('.alert')?.textContent).toContain('no se puede rectificar');
      expect(TestBed.inject(CartStore).rectifying()).toBe(false);
      expect(el(fixture).querySelector('.inset-card')).toBeNull();
    });

    it('refunds what is taken off, by the way the cashier picks, and says so', async () => {
      const createTicket = vi.fn((_input: CreateTicket) => of(rectifying));
      const { fixture, printer } = await setup({
        lookUpTickets: () => of([original]),
        createTicket,
      });
      start(fixture);
      tick(fixture);
      expect(el(fixture).querySelector('.sum-list')?.textContent).toContain('Se quita');
      expect(el(fixture).querySelector('.cart-total strong')?.textContent).toContain('−0,50');

      button(el(fixture), 'Devolver 0,50').click();
      fixture.detectChanges();
      expect(modal()?.textContent).toContain('A devolver');
      // A refund has no change to work out.
      expect(document.querySelector('.change-switch')).toBeNull();
      method('Tarjeta').click();
      fixture.detectChanges();

      expect(createTicket).toHaveBeenCalledWith({
        lines: [],
        customer: original.customer,
        rectify: {
          ticketId: original.id,
          returns: [{ productId: water.id, quantity: 1, restock: true }],
        },
        payment: 'card',
      });
      expect(printer.print).toHaveBeenCalledWith(rectifying);
      expect(el(fixture).querySelector('.toast')?.textContent?.replace(/\s+/g, ' ')).toContain(
        'Rectificativa R-000001 de n.º 000005 · −0,50 €',
      );
      expect(TestBed.inject(CartStore).rectifying()).toBe(false);
      expect(el(fixture).querySelector('#cart-title')?.textContent).toContain('Carrito');
    });

    it('corrects the price of a line: taken off and added again at the price typed', async () => {
      const { fixture, api } = await setup({ lookUpTickets: () => of([original]) });
      start(fixture);
      tick(fixture);
      button(el(fixture), 'Otro igual').click();
      fixture.detectChanges();
      const price = el(fixture).querySelector<HTMLInputElement>('.line-price input')!;
      expect(price.value).toBe('0,60');
      price.value = '0,40';
      price.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(el(fixture).querySelector('.line-total')?.textContent).toContain('0,40');

      button(el(fixture), 'Devolver 0,10').click();
      fixture.detectChanges();
      method('Efectivo').click();
      fixture.detectChanges();
      expect(api.createTicket).toHaveBeenCalledWith({
        lines: [{ productId: water.id, quantity: 1, unitPriceCents: 40 }],
        customer: original.customer,
        rectify: {
          ticketId: original.id,
          returns: [{ productId: water.id, quantity: 1, restock: true }],
        },
        payment: 'cash',
      });
    });

    it('charges what is added, with nothing taken off', async () => {
      const { fixture, api } = await setup({ lookUpTickets: () => of([original]) });
      start(fixture);
      addToCart(fixture, 'Café');
      expect(el(fixture).querySelector('.cart-total strong')?.textContent).toContain('+3,50');
      // Only a rectification lets the price be typed.
      expect(el(fixture).querySelector('.line-price input')).not.toBeNull();
      button(el(fixture), 'Cobrar 3,50').click();
      fixture.detectChanges();
      expect(modal()?.textContent).toContain('A cobrar');
      method('Efectivo').click();
      fixture.detectChanges();
      expect(api.createTicket).toHaveBeenCalledWith({
        lines: [{ productId: coffee.id, quantity: 1 }],
        customer: original.customer,
        rectify: { ticketId: original.id, returns: [] },
        payment: 'cash',
      });
    });

    it('drops the rectification with the close button of its card', async () => {
      const { fixture } = await setup({ lookUpTickets: () => of([original]) });
      start(fixture);
      addToCart(fixture, 'Café');
      button(el(fixture), 'Cancelar la rectificación').click();
      fixture.detectChanges();
      expect(el(fixture).querySelector('.inset-card')).toBeNull();
      expect(TestBed.inject(CartStore).rectifying()).toBe(false);
      // Back to a sale: the price is no longer typed.
      expect(el(fixture).querySelector('.line-price')).toBeNull();
      expect(button(el(fixture), 'Imprimir ticket')).toBeDefined();
    });

    it('does not take a ticket from «Canjear» in the middle of a rectification', async () => {
      const { fixture } = await setup({ lookUpTickets: () => of([original]) });
      start(fixture);
      (fixture.componentInstance as unknown as { loadTicket(t: Ticket): void }).loadTicket({
        ...original,
        id: 'a'.repeat(24),
        number: 9,
      });
      fixture.detectChanges();
      expect(el(fixture).querySelector('.alert')?.textContent).toContain(
        'cancela la rectificación',
      );
      expect(el(fixture).querySelector('.inset-card-head strong')?.textContent).toContain('000005');
    });
  });

  it('prints the ticket, empties the cart and stays on the sale', async () => {
    const { fixture, api, printer } = await setup();
    addToCart(fixture, 'Agua');
    addToCart(fixture, 'Café');
    printTicket(fixture);
    fixture.detectChanges();

    expect(api.createTicket).toHaveBeenCalledWith({
      payment: 'cash',
      lines: [
        { productId: water.id, quantity: 1 },
        { productId: coffee.id, quantity: 1 },
      ],
    });
    expect(printer.print).toHaveBeenCalledTimes(1);
    expect(printer.print).toHaveBeenCalledWith(ticket);
    expect(TestBed.inject(CartStore).lines()).toEqual([]);
    expect(TestBed.inject(Router).navigate).not.toHaveBeenCalled();

    // It says what was printed and links to it, until something else is sold.
    const notice = el(fixture).querySelector('.toast')!;
    expect(notice.textContent).toContain('Ticket n.º 000007 impreso');
    expect(notice.querySelector('a')?.getAttribute('href')).toBe(
      `/gestion/tickets?ticket=${ticket.id}`,
    );
    addToCart(fixture, 'Agua');
    expect(el(fixture).querySelector('.toast')).toBeNull();
  });

  it('asks how it is paid before printing, and sends the card', async () => {
    const { fixture, api } = await setup();
    addToCart(fixture, 'Agua');
    button(el(fixture), 'Imprimir ticket').click();
    fixture.detectChanges();
    expect(api.createTicket).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('A cobrar');
    printTicket(fixture, 'Tarjeta');
    expect(api.createTicket).toHaveBeenCalledWith(expect.objectContaining({ payment: 'card' }));
  });

  it('works the change out in cash and sends what was handed over', async () => {
    localStorage.setItem('rayrecords.cashChange', 'on');
    try {
      const { fixture, api } = await setup();
      addToCart(fixture, 'Agua');
      button(el(fixture), 'Imprimir ticket').click();
      fixture.detectChanges();
      const cash = [...document.querySelectorAll<HTMLButtonElement>('.method')].find((node) =>
        node.textContent?.includes('Efectivo'),
      )!;
      // Nothing handed over yet: cash waits.
      expect(cash.disabled).toBe(true);
      const chip = [...document.querySelectorAll<HTMLButtonElement>('.chips .btn')].at(-1)!;
      chip.click();
      fixture.detectChanges();
      expect(cash.disabled).toBe(false);
      expect(document.querySelector('.change')?.textContent).toContain('Cambio');
      cash.click();
      expect(api.createTicket).toHaveBeenCalledWith(
        expect.objectContaining({ payment: 'cash', cashGivenCents: expect.any(Number) }),
      );
    } finally {
      localStorage.removeItem('rayrecords.cashChange');
    }
  });

  it('closes the notice of the printed ticket with its X', async () => {
    const { fixture } = await setup();
    addToCart(fixture, 'Agua');
    printTicket(fixture);
    fixture.detectChanges();
    el(fixture).querySelector<HTMLButtonElement>('[aria-label="Cerrar aviso"]')!.click();
    fixture.detectChanges();
    expect(el(fixture).querySelector('.toast')).toBeNull();
    // The live region stays, ready for the next notice; the focus goes back to the categories.
    expect(el(fixture).querySelector('.toast-region[role="status"]')).not.toBeNull();
    expect(document.activeElement?.classList.contains('cat')).toBe(true);
  });

  it('takes the notice of the printed ticket away after a while', async () => {
    vi.useFakeTimers();
    try {
      const { fixture } = await setup();
      addToCart(fixture, 'Agua');
      printTicket(fixture);
      fixture.detectChanges();
      vi.advanceTimersByTime(TOAST_MS - 1);
      fixture.detectChanges();
      expect(el(fixture).querySelector('.toast')).not.toBeNull();
      vi.advanceTimersByTime(1);
      fixture.detectChanges();
      expect(el(fixture).querySelector('.toast')).toBeNull();
      // Gone by itself, it leaves the focus where the cashier had it.
      expect(document.activeElement?.classList.contains('cat')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the notice while the pointer or the focus is on it', async () => {
    vi.useFakeTimers();
    try {
      const { fixture } = await setup();
      addToCart(fixture, 'Agua');
      printTicket(fixture);
      fixture.detectChanges();
      const region = el(fixture).querySelector<HTMLElement>('.toast-region')!;
      region.dispatchEvent(new FocusEvent('focusin'));
      fixture.detectChanges();
      vi.advanceTimersByTime(TOAST_MS * 2);
      fixture.detectChanges();
      expect(el(fixture).querySelector('.toast')).not.toBeNull();
      // Once it leaves, the count starts again.
      region.dispatchEvent(new FocusEvent('focusout'));
      fixture.detectChanges();
      vi.advanceTimersByTime(TOAST_MS);
      fixture.detectChanges();
      expect(el(fixture).querySelector('.toast')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('prints nothing when the ticket fails', async () => {
    const { fixture, printer } = await setup({
      createTicket: () => throwError(() => new Error('sin stock')),
    });
    addToCart(fixture, 'Agua');
    printTicket(fixture);
    fixture.detectChanges();
    expect(printer.print).not.toHaveBeenCalled();
    expect(el(fixture).querySelector('.toast')).toBeNull();
  });

  describe('compensation voucher', () => {
    const voucher: Voucher = {
      id: 'd'.repeat(24),
      code: 'VL-7K3Q9X',
      amountCents: 1250,
      balanceCents: 1250,
      expiresAt: null,
      issuedBy: null,
      compensation: { reason: '' },
      redemptions: [],
      createdAt: '2026-12-05T10:00:00.000Z',
    };

    /** Opens the dialog from the header, types the amount and confirms. */
    async function create(fixture: ComponentFixture<SalesPage>, amount: string): Promise<void> {
      button(el(fixture), 'Generar vale').click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
      const input = document.querySelector<HTMLInputElement>('#compensation-voucher-amount')!;
      input.value = amount;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      document.querySelector('#compensation-voucher-form')!.dispatchEvent(new Event('submit'));
      fixture.detectChanges();
    }

    it('heads the page with «Buscar producto» and the voucher button', async () => {
      const { fixture } = await setup();
      const header = el(fixture).querySelector('app-page-header')!;
      expect(header.textContent).toContain('Buscar producto');
      expect(header.textContent).not.toContain('Nueva venta');
      expect(button(el(fixture), 'Generar vale')).toBeDefined();
    });

    it('marks «Buscar producto» with a magnifier, not the plus sign', async () => {
      const { fixture } = await setup();
      const paths = [
        ...el(fixture).querySelectorAll('app-page-header app-add-button app-icon path'),
      ].map((path) => path.getAttribute('d'));
      expect(paths).toContain('M21 21l-6 -6');
      expect(paths).not.toContain('M12 5l0 14');
    });

    it('creates the voucher, prints it and says so', async () => {
      const createCompensationVoucher = vi.fn((_input: CreateCompensationVoucher) => of(voucher));
      const { fixture, printer } = await setup({ createCompensationVoucher });
      await create(fixture, '12,50');

      expect(createCompensationVoucher).toHaveBeenCalledWith({ amountCents: 1250 });
      expect(printer.printVoucher).toHaveBeenCalledWith(voucher);
      expect(printer.print).not.toHaveBeenCalled();
      await gone(fixture);
      expect(document.querySelector('#compensation-voucher-form')).toBeNull();
      const notice = el(fixture).querySelector('.toast')!;
      expect(notice.textContent?.replace(/\s+/g, ' ')).toContain(
        'Vale VL-7K3Q9X de 12,50 € creado',
      );
      expect(notice.querySelector('a')).toBeNull();
    });

    it('keeps the dialog open with the error when it fails', async () => {
      const { fixture, printer } = await setup({
        createCompensationVoucher: () => throwError(() => new Error('sin conexión')),
      });
      await create(fixture, '5');

      expect(printer.printVoucher).not.toHaveBeenCalled();
      expect(document.querySelector('#compensation-voucher-form')).not.toBeNull();
      expect(modal()!.querySelector('[role="alert"]')).not.toBeNull();
      expect(el(fixture).querySelector('.toast')).toBeNull();
    });
  });

  it('keeps the cart and shows the error when the ticket fails', async () => {
    const { fixture } = await setup({
      createTicket: () => throwError(() => new Error('sin stock')),
    });
    addToCart(fixture, 'Café');
    printTicket(fixture);
    fixture.detectChanges();
    expect(el(fixture).querySelector('.alert[role="alert"]')).not.toBeNull();
    expect(lineNames(fixture)).toEqual(['Café']);
  });

  /** Types an amount in the dialog that asks for one and adds it to the cart. */
  async function typeAmount(fixture: ComponentFixture<SalesPage>, text: string): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    const input = document.querySelector<HTMLInputElement>('#amount-value')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    document.querySelector('#amount-form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  it('asks for the price of a product that has none, never runs out of it and sends it', async () => {
    const engraving = product(4, {
      name: 'Grabado',
      quantity: 0,
      priceCents: 0,
      noStock: true,
      openPrice: true,
    });
    const { fixture, api } = await setup({ products: () => of([engraving, coffee]) });
    expect(tile(fixture, 'Grabado').textContent).not.toContain('Agotado');
    expect(tile(fixture, 'Grabado').textContent).toContain('Libre');

    addToCart(fixture, 'Grabado');
    expect(lineNames(fixture)).toEqual([]);
    await typeAmount(fixture, '0');
    expect(lineNames(fixture)).toEqual([]);
    await typeAmount(fixture, '12,50');
    expect(lineNames(fixture)).toEqual(['Grabado']);
    // Another unit goes at the price already typed.
    addToCart(fixture, 'Grabado');
    expect(el(fixture).querySelector('.line-total')?.textContent).toContain('25,00');

    const price = el(fixture).querySelector<HTMLInputElement>('.line-price .input')!;
    price.value = '15';
    price.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    printTicket(fixture);
    expect(api.createTicket).toHaveBeenCalledWith(
      expect.objectContaining({
        lines: [{ productId: engraving.id, quantity: 2, unitPriceCents: 1500 }],
      }),
    );
  });

  it('sells gift vouchers of several amounts with the goods, outside what a voucher pays', async () => {
    const { fixture, api } = await setup();
    addToCart(fixture, 'Café');
    button(el(fixture), 'Cheque regalo').click();
    await typeAmount(fixture, '50');
    button(el(fixture), 'Cheque regalo').click();
    await typeAmount(fixture, '20');
    expect(lineNames(fixture)).toEqual(['Café', 'Cheque regalo', 'Cheque regalo']);

    TestBed.inject(CartStore).voucher.set({
      code: 'VL-ABC123',
      balanceCents: 10000,
      expiresAt: null,
      acceptExpired: false,
    });
    fixture.detectChanges();
    expect(el(fixture).querySelector('.cart-total strong')?.textContent).toContain('70,00');

    printTicket(fixture, 'Tarjeta');
    expect(api.createTicket).toHaveBeenCalledWith(
      expect.objectContaining({
        lines: [{ productId: coffee.id, quantity: 1 }],
        giftVouchers: [{ amountCents: 5000 }, { amountCents: 2000 }],
        payment: 'card',
      }),
    );
    expect(TestBed.inject(CartStore).giftVouchers()).toEqual([]);
  });
});
