import { HttpErrorResponse } from '@angular/common/http';
import { DeferBlockState, TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import {
  DEFAULT_TIME_ZONE,
  todayIn,
  type CreatePurchase,
  type Manufacturer,
  type Purchase,
  type VatRate,
} from '@rayrecords/shared';
import { purchaseTotals } from '@rayrecords/shared';
import { NEVER, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient, type PurchasesQuery } from '../../../core/api/api-client';
import { providePrimeNgTheme } from '../../../core/theme/provide-primeng';
import { PurchasesPage } from './purchases-page';

function manufacturer(id: number, name: string): Manufacturer {
  return {
    id: String(id).repeat(24),
    name,
    purchaseCount: 0,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };
}

const ACME = manufacturer(1, 'Acme');
const BETA = manufacturer(2, 'Beta');

type LineSpec = [name: string, quantity: number, unitCostCents: number, vatRate?: VatRate];

function purchase(number: number, lines: LineSpec[], overrides: Partial<Purchase> = {}): Purchase {
  const purchaseLines = lines.map(([name, quantity, unitCostCents, vatRate = 21], index) => ({
    productId: String(index).padStart(24, 'a'),
    name,
    quantity,
    unitCostCents,
    vatRate,
  }));
  const { baseCents, vatCents, totalCents } = purchaseTotals(purchaseLines);
  return {
    id: String(number).padStart(24, '0'),
    number,
    manufacturerId: ACME.id,
    manufacturerName: 'Acme',
    date: '2026-11-18',
    status: 'closed',
    lines: purchaseLines,
    baseCents,
    vatCents,
    totalCents,
    createdAt: '2026-11-18T09:32:00.000Z',
    ...overrides,
  };
}

const purchases = [
  purchase(3, [['Café molido', 4, 250, 10]], {
    manufacturerId: BETA.id,
    manufacturerName: 'Beta',
    reference: 'ALB-77',
    notes: 'Llegó una caja abierta',
  }),
  purchase(2, [
    ['Agua', 24, 30],
    ['Pilas', 2, 199],
  ]),
  purchase(1, [['Pan', 10, 50, 4]], { manufacturerId: null, manufacturerName: '' }),
];

describe('PurchasesPage', () => {
  interface Options {
    load?: () => unknown;
    proveedor?: string;
    nueva?: string;
    api?: Partial<Record<keyof ApiClient, unknown>>;
  }

  async function setup({
    load = () => of(purchases),
    proveedor,
    nueva,
    api: overrides,
  }: Options = {}) {
    const api = {
      purchases: vi.fn((_query?: PurchasesQuery) => load()),
      manufacturers: vi.fn(() => of([ACME, BETA])),
      createPurchase: vi.fn((_input: CreatePurchase) => of(purchase(4, [['Agua', 6, 30]]))),
      deletePurchase: vi.fn((_id: string) => of(undefined)),
      createManufacturer: vi.fn(),
      ...overrides,
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), providePrimeNgTheme(), { provide: ApiClient, useValue: api }],
    });
    const fixture = TestBed.createComponent(PurchasesPage);
    if (proveedor) fixture.componentRef.setInput('proveedor', proveedor);
    if (nueva) fixture.componentRef.setInput('nueva', nueva);
    fixture.detectChanges();
    // What the page leaves for later: its dialogs and the fields of its filters.
    for (const later of await fixture.getDeferBlocks())
      await later.render(DeferBlockState.Complete);
    return { fixture, api };
  }

  type Fixture = ComponentFixture<PurchasesPage>;
  const el = (fixture: Fixture) => fixture.nativeElement as HTMLElement;
  const numbers = (fixture: Fixture) =>
    [...el(fixture).querySelectorAll('.row-key')].map((node) => node.textContent?.trim());
  const openFilters = (fixture: ComponentFixture<PurchasesPage>) => {
    el(fixture).querySelector<HTMLButtonElement>('app-filter-menu button')!.click();
    fixture.detectChanges();
  };

  const detailTitle = (fixture: Fixture) =>
    el(fixture).querySelector('.detail h2')?.textContent?.trim();
  const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim();
  const picker = () => document.querySelector<HTMLElement>('.supplier-picker');
  const byId = <T extends HTMLElement = HTMLInputElement>(id: string) =>
    document.getElementById(id) as T;

  function type(fixture: Fixture, value: string): void {
    const input = el(fixture).querySelector<HTMLInputElement>('.search input')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  async function settle(fixture: Fixture): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function openPicker(fixture: Fixture): Promise<void> {
    el(fixture).querySelector<HTMLButtonElement>('app-add-button button')!.click();
    await settle(fixture);
  }

  /** The names the picker offers, in order. */
  const choices = () =>
    [...(picker()?.querySelectorAll('.choice .name') ?? [])].map((node) => text(node));

  async function choose(fixture: Fixture, name: string): Promise<void> {
    const button = [...picker()!.querySelectorAll<HTMLButtonElement>('.choice')].find((node) =>
      node.textContent?.includes(name),
    )!;
    button.click();
    await settle(fixture);
  }

  async function confirm(fixture: Fixture): Promise<void> {
    document
      .querySelector<HTMLButtonElement>('.supplier-picker .dialog-foot .btn.primary')!
      .click();
    await settle(fixture);
  }

  function spyNavigation() {
    return vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  }

  function accept(fixture: Fixture): void {
    fixture.detectChanges();
    document.querySelector<HTMLButtonElement>('.p-confirmdialog-accept-button')!.click();
    fixture.detectChanges();
  }

  describe('list', () => {
    it('announces the loading until the purchases arrive', async () => {
      const { fixture, api } = await setup({ load: () => NEVER });
      expect(api.purchases).toHaveBeenCalledTimes(1);
      expect(api.purchases).toHaveBeenCalledWith({ limit: 200 });
      expect(el(fixture).querySelector('[role="status"]')?.textContent).toContain('Cargando');
      expect(el(fixture).querySelector('.detail-empty')).toBeNull();
    });

    it('lists the purchases and opens the newest one', async () => {
      const { fixture } = await setup();
      expect(numbers(fixture)).toEqual(['#3', '#2', '#1']);
      const cells = [...el(fixture).querySelectorAll('tbody tr')[1]!.querySelectorAll('td')].map(
        (cell) => text(cell),
      );
      expect(cells.slice(0, 4)).toEqual(['#2', '18 nov 2026', 'Acme', '26']);
      expect(cells[4]).toContain('13,53');
      expect(text(el(fixture).querySelectorAll('tbody tr')[2]!.querySelector('.c-provider'))).toBe(
        'Sin proveedor',
      );
      expect(detailTitle(fixture)).toBe('Compra n.º 3');
      expect(text(el(fixture).querySelector('.shown'))).toContain('3 compras');
      expect(text(el(fixture).querySelector('.list .note.phone-only'))).toContain('3 compras');
    });

    it('shows the provider, the delivery note, the lines and the totals of a purchase', async () => {
      const { fixture } = await setup();
      const meta = text(el(fixture).querySelector('.detail .facts'));
      expect(meta).toContain('ProveedorBeta');
      expect(meta).toContain('Albarán / factura n.ºALB-77');
      expect(meta).toContain('NotasLlegó una caja abierta');

      el(fixture).querySelectorAll<HTMLButtonElement>('.row-key')[1]!.click();
      fixture.detectChanges();
      expect(detailTitle(fixture)).toBe('Compra n.º 2');
      expect(text(el(fixture).querySelector('.detail .facts'))).not.toContain('Albarán');
      const lines = [...el(fixture).querySelectorAll('.detail .lines li')].map((li) => text(li));
      expect(lines).toHaveLength(2);
      expect(lines[0]).toContain('24 × Agua');
      expect(lines[0]).toContain('IVA 21 %');
      expect(lines[0]).toContain('7,20');
      const foot = text(el(fixture).querySelector('.detail-foot'))!;
      expect(foot).toContain('26 unidades');
      expect(foot).toMatch(/Base ?11,18/);
      expect(foot).toMatch(/IVA ?2,35/);
      expect(foot).toMatch(/Total ?13,53/);
      expect(text(el(fixture).querySelector('tr[aria-selected="true"] .row-key'))).toBe('#2');
    });

    it('searches by provider, delivery note or product', async () => {
      const { fixture } = await setup();
      type(fixture, 'beta');
      expect(numbers(fixture)).toEqual(['#3']);
      type(fixture, 'pilas');
      expect(numbers(fixture)).toEqual(['#2']);
      expect(detailTitle(fixture)).toBe('Compra n.º 2');
      type(fixture, 'zumo');
      expect(el(fixture).querySelector('.list .none')?.textContent).toContain('Ninguna compra');
      expect(el(fixture).querySelector('.detail-empty')).not.toBeNull();
    });

    it('asks only for the purchases of the provider named in the address', async () => {
      const { fixture, api } = await setup({ proveedor: ACME.id });
      expect(api.purchases).toHaveBeenCalledTimes(1);
      expect(api.purchases).toHaveBeenCalledWith({ limit: 200, manufacturer: ACME.id });
      expect(text(el(fixture).querySelector('app-filter-menu .count'))).toBe('1');

      openFilters(fixture);
      const clear = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => text(button) === 'Quitar filtros',
      )!;
      clear.click();
      fixture.detectChanges();
      expect(api.purchases).toHaveBeenLastCalledWith({ limit: 200 });
      expect(el(fixture).querySelector('app-filter-menu .count')).toBeNull();
    });

    it('has the filters in a menu and asks the server again when a range is picked', async () => {
      const { fixture, api } = await setup();
      expect(document.querySelector('.filter-fields')).toBeNull();
      openFilters(fixture);
      const panel = document.querySelector<HTMLElement>('.filter-fields')!;

      const preset = (label: string) =>
        [...panel.querySelectorAll<HTMLButtonElement>('.presets button')].find(
          (button) => text(button) === label,
        )!;
      expect(preset('Todo').getAttribute('aria-pressed')).toBe('true');
      preset('Hoy').click();
      fixture.detectChanges();
      const today = todayIn(DEFAULT_TIME_ZONE);
      expect(api.purchases).toHaveBeenLastCalledWith({ limit: 200, from: today, to: today });
      expect(preset('Hoy').getAttribute('aria-pressed')).toBe('true');
      expect(text(el(fixture).querySelector('app-filter-menu .count'))).toBe('1');
    });

    it('says so when the filters leave no purchases', async () => {
      const { fixture } = await setup({ load: () => of([]), proveedor: BETA.id });
      expect(el(fixture).querySelector('.list .none')?.textContent).toContain('esos filtros');
    });

    it('says what purchases are for when there are none', async () => {
      const { fixture } = await setup({ load: () => of([]) });
      expect(el(fixture).querySelector('.list .none')?.textContent).toContain('Nueva compra');
    });

    it('shows the error when the purchases cannot be loaded', async () => {
      const { fixture } = await setup({ load: () => throwError(() => new Error('sin conexión')) });
      expect(el(fixture).querySelector('.alert[role="alert"]')).not.toBeNull();
    });

    it('opens the purchase as a bottom sheet on a phone and closes it with Escape', async () => {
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
        expect(text(sheet.querySelector('.sheet-name'))).toBe('Compra n.º 2');
        expect(text(sheet.querySelector('.sheet-actions'))).toContain('Anular compra');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        fixture.detectChanges();
        expect(sheet.classList.contains('is-closed')).toBe(true);
      } finally {
        window.matchMedia = original;
      }
    });
  });

  describe('annulling', () => {
    it('annuls a purchase after confirming that its units leave the stock', async () => {
      const { fixture, api } = await setup();
      el(fixture).querySelector<HTMLButtonElement>('.detail .annul')!.click();
      fixture.detectChanges();
      expect(document.querySelector('.p-confirmdialog')?.textContent).toContain(
        'Sus 4 unidades saldrán otra vez del stock',
      );
      expect(api.deletePurchase).not.toHaveBeenCalled();

      accept(fixture);
      expect(api.deletePurchase).toHaveBeenCalledWith(purchases[0]!.id);
      expect(numbers(fixture)).toEqual(['#2', '#1']);
      expect(detailTitle(fixture)).toBe('Compra n.º 2');
    });

    it('shows what the server says when some units were already sold', async () => {
      const conflict = new HttpErrorResponse({
        status: 409,
        error: { error: { message: 'No se puede anular: ya se vendieron unidades de «Café»' } },
      });
      const { fixture } = await setup({
        api: { deletePurchase: () => throwError(() => conflict) },
      });
      el(fixture).querySelector<HTMLButtonElement>('.detail .annul')!.click();
      accept(fixture);
      expect(el(fixture).querySelector('.alert[role="alert"]')?.textContent).toContain(
        'ya se vendieron unidades',
      );
      expect(numbers(fixture)).toEqual(['#3', '#2', '#1']);
    });
  });

  describe('open purchases', () => {
    it('does not list one started and left untouched', async () => {
      const untouched = purchase(6, [], { status: 'open' });
      const { fixture } = await setup({ load: () => of([untouched, ...purchases]) });
      expect(numbers(fixture)).toEqual(['#3', '#2', '#1']);
    });

    it('marks the open ones and links the one shown to its own screen', async () => {
      const open = purchase(5, [['Agua', 2, 30]], { status: 'open' });
      const { fixture } = await setup({ load: () => of([open, ...purchases]) });
      const badges = [...el(fixture).querySelectorAll('tbody .badge')].map((node) => text(node));
      expect(badges).toEqual(['Abierta']);
      const link = el(fixture).querySelector<HTMLAnchorElement>('.detail .open-link')!;
      expect(text(link)).toBe('Editar');
      expect(link.title).toBe('Seguir con la compra');
      expect(link.getAttribute('href')).toBe('/gestion/compras/' + open.id);
      // Annulling is an icon alone, on the same top row.
      const annul = el(fixture).querySelector<HTMLButtonElement>(
        '.detail-head .head-actions .annul',
      )!;
      expect(text(annul)).toBe('');
      expect(annul.getAttribute('aria-label')).toBe('Anular compra');

      el(fixture).querySelectorAll<HTMLButtonElement>('.row-key')[1]!.click();
      fixture.detectChanges();
      expect(el(fixture).querySelector<HTMLAnchorElement>('.detail .open-link')!.title).toBe(
        'Editar la compra',
      );
    });
  });

  describe('new purchase', () => {
    it('asks first who it is bought from, with how many purchases each one has', async () => {
      const { fixture } = await setup({
        api: {
          manufacturers: vi.fn(() => of([{ ...ACME, purchaseCount: 12 }, BETA])),
        },
      });
      expect(picker()).toBeNull();
      await openPicker(fixture);
      expect(picker()?.textContent).toContain('Nueva compra: ¿a qué proveedor?');
      expect(choices()).toEqual(['Nuevo proveedor', 'Acme', 'Beta', 'Sin proveedor']);
      expect(picker()?.textContent).toContain('12 compras hechas');
      expect(picker()?.textContent).toContain('Sin compras todavía');
    });

    it('opens the picker when the address asks for a new purchase', async () => {
      const { fixture } = await setup({ nueva: '1' });
      await settle(fixture);
      expect(picker()?.textContent).toContain('Empezar la compra');
    });

    it('creates the purchase open, dated today, and goes to it', async () => {
      const { fixture, api } = await setup();
      const navigate = spyNavigation();
      await openPicker(fixture);
      await choose(fixture, 'Beta');
      await confirm(fixture);
      expect(api.createPurchase).toHaveBeenCalledWith({
        manufacturerId: BETA.id,
        date: todayIn(DEFAULT_TIME_ZONE),
      });
      expect(navigate).toHaveBeenCalledWith(['/gestion/compras', purchase(4, []).id]);
    });

    it('starts from the provider of the list, or from none', async () => {
      const { fixture, api } = await setup({ proveedor: ACME.id });
      spyNavigation();
      await openPicker(fixture);
      expect(picker()!.querySelector('.chosen .name')?.textContent).toContain('Acme');
      await choose(fixture, 'Sin proveedor');
      await confirm(fixture);
      expect(api.createPurchase).toHaveBeenCalledWith(
        expect.objectContaining({ manufacturerId: null }),
      );
    });

    it('creates a provider from the picker and chooses it', async () => {
      const gamma = manufacturer(3, 'Gamma');
      const { fixture, api } = await setup({ api: { createManufacturer: vi.fn(() => of(gamma)) } });
      spyNavigation();
      await openPicker(fixture);
      await choose(fixture, 'Nuevo proveedor');
      expect(document.querySelector('.manufacturer-dialog')?.textContent).toContain(
        'Nuevo proveedor',
      );
      const name = byId('manufacturer-name');
      name.value = 'Gamma';
      name.dispatchEvent(new Event('input'));
      await settle(fixture);
      byId('manufacturer-form').dispatchEvent(new Event('submit', { cancelable: true }));
      await settle(fixture);
      expect(api.createManufacturer).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Gamma' }),
      );
      expect(choices()).toContain('Gamma');
      expect(picker()!.querySelector('.chosen .name')?.textContent).toContain('Gamma');

      await confirm(fixture);
      expect(api.createPurchase).toHaveBeenCalledWith(
        expect.objectContaining({ manufacturerId: gamma.id }),
      );
    });

    it('shows the error when the purchase cannot be started', async () => {
      const failure = new HttpErrorResponse({
        status: 500,
        error: { error: { message: 'No se pudo crear la compra' } },
      });
      const { fixture } = await setup({ api: { createPurchase: () => throwError(() => failure) } });
      const navigate = spyNavigation();
      await openPicker(fixture);
      await confirm(fixture);
      expect(navigate).not.toHaveBeenCalled();
      expect(el(fixture).querySelector('.alert[role="alert"]')?.textContent).toContain(
        'No se pudo crear',
      );
    });
  });
});
