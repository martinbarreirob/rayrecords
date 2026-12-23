import { Router, provideRouter } from '@angular/router';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Product, StockCategory } from '@rayrecords/shared';
import { NEVER, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../../../core/api/api-client';
import { providePrimeNgTheme } from '../../../core/theme/provide-primeng';
import { NoticeService } from '../../../core/ui/notice.service';
import { StockPage } from './stock-page';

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

const products = [
  product(1, { name: 'Agua', categoryId: DRINKS, quantity: 2, minQuantity: 6 }),
  product(2, { name: 'Café molido', categoryId: DRINKS, quantity: 12 }),
  product(3, { name: 'Pilas', quantity: 0 }),
];

describe('StockPage', () => {
  function setup(api: Partial<Record<keyof ApiClient, unknown>>): ComponentFixture<StockPage> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        providePrimeNgTheme(),
        {
          provide: ApiClient,
          // No manufacturers and no sales unless a test says otherwise.
          useValue: { manufacturers: () => of([]), topProducts: () => of([]), ...api },
        },
      ],
    });
    const fixture = TestBed.createComponent(StockPage);
    fixture.detectChanges();
    return fixture;
  }

  const loaded = () =>
    setup({ products: () => of(products), stockCategories: () => of(categories) });

  const el = (fixture: ComponentFixture<StockPage>) => fixture.nativeElement as HTMLElement;
  const names = (fixture: ComponentFixture<StockPage>) =>
    [...el(fixture).querySelectorAll('tr.st-row .c-name .name')].map((node) =>
      node.textContent?.trim(),
    );

  function type(fixture: ComponentFixture<StockPage>, text: string): void {
    const input = el(fixture).querySelector<HTMLInputElement>('.search input')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  it('announces the loading until the stock arrives', () => {
    const fixture = setup({ products: () => NEVER, stockCategories: () => NEVER });
    expect(el(fixture).querySelector('[role="status"]')?.textContent).toContain('Cargando');
    expect(el(fixture).querySelector('.empty-cell')).toBeNull();
  });

  it('lists the whole stock with its category and level', () => {
    const fixture = loaded();
    expect(names(fixture)).toEqual(['Agua', 'Café molido', 'Pilas']);
    const rows = [...el(fixture).querySelectorAll('tr.st-row')];
    expect(rows[0]?.querySelector('.cat')?.textContent?.trim()).toBe('Bebidas');
    expect(rows[0]?.querySelector('.badge')?.textContent?.trim()).toBe('Bajo');
    expect(rows[2]?.querySelector('.cat')?.textContent?.trim()).toBe('Sin categoría');
    expect(rows[2]?.querySelector('.badge')?.textContent?.trim()).toBe('Agotado');
    expect(el(fixture).querySelector('.shown span')?.textContent?.trim()).toBe('3 productos');
  });

  it('says so when there are no products yet', () => {
    const fixture = setup({ products: () => of([]), stockCategories: () => of([]) });
    expect(el(fixture).querySelector('.empty-cell')?.textContent).toContain(
      'Todavía no hay productos',
    );
  });

  it('fills the table with the empty message, whose link opens the new product form', async () => {
    const fixture = setup({ products: () => of([]), stockCategories: () => of([]) });
    expect(el(fixture).querySelector('.table-card')?.classList.contains('is-empty')).toBe(true);
    const link = el(fixture).querySelector<HTMLButtonElement>('.empty-cell .link')!;
    expect(link.textContent?.trim()).toBe('Nuevo producto');
    link.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.querySelector('.product-dialog .p-dialog-title')?.textContent?.trim()).toBe(
      'Nuevo producto',
    );
  });

  it('opens the editor of a product when its row is clicked (desktop)', async () => {
    const fixture = loaded();
    el(fixture)
      .querySelectorAll<HTMLElement>('tr.st-row')[1]!
      .querySelector<HTMLElement>('.c-qty')!
      .click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.querySelector('.product-dialog .p-dialog-title')?.textContent?.trim()).toBe(
      'Editar producto',
    );
    expect(document.querySelector<HTMLInputElement>('#product-name')?.value).toBe('Café molido');
  });

  it('keeps the info icons of the product form out of the tab order', async () => {
    const fixture = loaded();
    (fixture.componentInstance as unknown as { openCreate(): void }).openCreate();
    fixture.detectChanges();
    await fixture.whenStable();
    const tips = [
      ...document.querySelectorAll<HTMLElement>('.product-dialog app-info-tip [role=button]'),
    ];
    expect(tips.length).toBeGreaterThan(0);
    expect(tips.every((tip) => tip.tabIndex === -1)).toBe(true);
    expect(document.querySelector('.product-dialog form')?.textContent).toContain('Precio unidad');
    // No native select is left in the form: every dropdown is the app's own.
    expect(document.querySelector('.product-dialog form select')).toBeNull();
  });

  it('starts a new product with the category, manufacturer and VAT of the last one created', async () => {
    const supplier = {
      id: 'b'.repeat(24),
      name: 'Tecidos Lisboa',
      purchaseCount: 0,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    };
    const createProduct = vi.fn((input: Partial<Product>) => of(product(9, input)));
    localStorage.setItem('rayrecords.stock.categoryId', DRINKS);
    localStorage.setItem('rayrecords.stock.manufacturerId', supplier.id);
    localStorage.setItem('rayrecords.stock.vatRate', '23');
    try {
      const fixture = setup({
        products: () => of(products),
        stockCategories: () => of(categories),
        manufacturers: () => of([supplier]),
        createProduct,
      });
      (fixture.componentInstance as unknown as { openCreate(): void }).openCreate();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const labels = [...document.querySelectorAll('.product-dialog .p-select-label')].map(
        (label) => label.textContent?.trim(),
      );
      expect(labels).toEqual(['Bebidas', 'TL Tecidos Lisboa', '23 %']);
      // The manufacturer wears its small initials square, as the category its small badge.
      expect(document.querySelector('.product-dialog app-supplier-avatar')?.classList).toContain(
        'size-xs',
      );

      const name = document.querySelector<HTMLInputElement>('#product-name')!;
      name.value = 'Camisa';
      name.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      document
        .querySelector<HTMLFormElement>('.product-dialog form')!
        .dispatchEvent(new Event('submit', { cancelable: true }));
      expect(createProduct).toHaveBeenCalledWith(
        expect.objectContaining({ categoryId: DRINKS, manufacturerId: supplier.id, vatRate: 23 }),
      );
      expect(localStorage.getItem('rayrecords.stock.manufacturerId')).toBe(supplier.id);
      expect(TestBed.inject(NoticeService).current()).toEqual({
        text: 'Producto «Camisa» añadido al stock.',
        icon: 'check',
      });
    } finally {
      for (const key of ['categoryId', 'manufacturerId', 'vatRate'])
        localStorage.removeItem(`rayrecords.stock.${key}`);
    }
  });

  it('ignores a remembered category or manufacturer that no longer exists', async () => {
    localStorage.setItem('rayrecords.stock.categoryId', 'gone');
    localStorage.setItem('rayrecords.stock.manufacturerId', 'gone');
    try {
      const fixture = loaded();
      (fixture.componentInstance as unknown as { openCreate(): void }).openCreate();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const labels = [...document.querySelectorAll('.product-dialog .p-select-label')].map(
        (label) => label.textContent?.trim(),
      );
      expect(labels.slice(0, 2)).toEqual(['Sin categoría', 'Sin proveedor']);
    } finally {
      localStorage.removeItem('rayrecords.stock.categoryId');
      localStorage.removeItem('rayrecords.stock.manufacturerId');
    }
  });

  it('searches ignoring accents', () => {
    const fixture = loaded();
    type(fixture, 'cafe');
    expect(names(fixture)).toEqual(['Café molido']);
    expect(el(fixture).querySelector('.shown span')?.textContent?.trim()).toBe('1 de 3 productos');
  });

  it('applies ?buscar from the palette to the search box and clears the param', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        providePrimeNgTheme(),
        {
          provide: ApiClient,
          useValue: {
            products: () => of(products),
            stockCategories: () => of(categories),
            manufacturers: () => of([]),
            topProducts: () => of([]),
          },
        },
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?buscar=Caf%C3%A9');
    const fixture = TestBed.createComponent(StockPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el(fixture).querySelector<HTMLInputElement>('.search input')!.value).toBe('Café');
    expect(names(fixture)).toEqual(['Café molido']);
    expect(router.url).not.toContain('buscar');
  });

  it('keeps the filters folded until asked for', () => {
    const fixture = loaded();
    const panel = el(fixture).querySelector<HTMLElement>('#stock-filters')!;
    const toggle = el(fixture).querySelector<HTMLButtonElement>('.filters-toggle')!;
    expect(panel.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    toggle.click();
    fixture.detectChanges();
    expect(panel.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('opens the filters over the table, and a click elsewhere or Escape closes them', () => {
    const fixture = loaded();
    const panel = el(fixture).querySelector<HTMLElement>('#stock-filters')!;
    const toggle = el(fixture).querySelector<HTMLButtonElement>('.filters-toggle')!;
    expect(panel.closest('.filters-wrap')).not.toBeNull();

    toggle.click();
    fixture.detectChanges();
    panel.click();
    fixture.detectChanges();
    expect(panel.hidden).toBe(false);

    document.body.click();
    fixture.detectChanges();
    expect(panel.hidden).toBe(true);

    toggle.click();
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(panel.hidden).toBe(true);
  });

  it('has one navigation, centered under the card, and the totals at the top right', () => {
    const fixture = loaded();
    // The navigation is just the buttons: no "1–10 of 37" next to them.
    expect(el(fixture).querySelector('.pager .p-paginator-current')).toBeNull();
    expect(el(fixture).querySelectorAll('.pager p-paginator')).toHaveLength(1);
    expect(el(fixture).querySelector('.pager')?.closest('.table-card')).toBeNull();
    expect(el(fixture).querySelector('.toolbar .totals')?.textContent).toContain('€');
    expect(el(fixture).querySelector('.foot')?.textContent).toContain('€');
  });

  it('filters by level, counts the active filters and clears them', () => {
    const fixture = loaded();
    const out = [...el(fixture).querySelectorAll<HTMLButtonElement>('.segmented button')].find(
      (button) => button.textContent?.trim() === 'Agotado',
    )!;
    out.click();
    fixture.detectChanges();
    expect(names(fixture)).toEqual(['Pilas']);
    expect(el(fixture).querySelector('.filters-toggle .badge')?.textContent?.trim()).toBe('1');

    type(fixture, 'agua');
    expect(el(fixture).querySelector('.empty-cell')?.textContent).toContain(
      'Ningún producto coincide',
    );

    el(fixture).querySelector<HTMLButtonElement>('.empty-cell .btn')!.click();
    fixture.detectChanges();
    expect(names(fixture)).toHaveLength(3);
    expect(el(fixture).querySelector('.filters-toggle .badge')).toBeNull();
  });

  it('offers Editar and Eliminar from one options button per row (desktop)', () => {
    const fixture = loaded();
    const buttons = el(fixture).querySelectorAll<HTMLButtonElement>('tr.st-row .c-actions button');
    expect(buttons).toHaveLength(3);
    expect(buttons[0]?.getAttribute('aria-haspopup')).toBe('menu');
    expect(buttons[0]?.getAttribute('aria-label')).toBe('Opciones: Agua');
    buttons[0]!.click();
    fixture.detectChanges();
    const labels = [...document.querySelectorAll('.p-menu-item-label')].map((n) =>
      n.textContent?.trim(),
    );
    expect(labels).toEqual(['Editar', 'Eliminar']);
  });

  it('shows a phone row as name, level, quantity, price and value, with no options button', () => {
    const fixture = loaded();
    const first = el(fixture).querySelector('tr.st-row')!;
    // The fields a phone row is made of, each in its own cell for the grid areas to place.
    for (const field of ['name', 'cat', 'qty', 'price', 'value']) {
      expect(first.querySelector('.c-' + field), field).not.toBeNull();
    }
    expect(first.querySelector('.c-name')?.textContent).toContain('Agua');
    expect(first.querySelector('.c-qty')?.textContent).toContain('Bajo');
  });

  it('opens a product in the bottom sheet on a phone, and Eliminar asks to confirm', async () => {
    const fixture = loaded();
    const page = fixture.componentInstance as unknown as {
      phone: { set(value: boolean): void };
    };
    page.phone.set(true);
    fixture.detectChanges();
    const sheet = el(fixture).querySelector<HTMLElement>('app-bottom-sheet .sheet')!;
    expect(sheet.classList.contains('is-closed')).toBe(true);
    expect(sheet.hasAttribute('inert')).toBe(true);

    el(fixture).querySelectorAll<HTMLElement>('tr.st-row')[1]!.click();
    fixture.detectChanges();
    expect(sheet.classList.contains('is-closed')).toBe(false);
    expect(sheet.classList.contains('is-expanded')).toBe(false);
    expect(sheet.getAttribute('role')).toBe('dialog');
    expect(sheet.getAttribute('aria-label')).toBe('Producto: Café molido');
    expect(sheet.querySelector('.stat-strip')?.textContent).toContain('12');
    const toggle = sheet.querySelector<HTMLButtonElement>('.toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    // Editar expands it to the form.
    const [, edit, remove] = [...sheet.querySelectorAll<HTMLButtonElement>('.actions .action-row')];
    expect(edit?.textContent?.trim()).toBe('Editar producto');
    edit!.click();
    fixture.detectChanges();
    expect(sheet.classList.contains('is-expanded')).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(sheet.querySelector<HTMLInputElement>('#sheet-product-name')?.value).toBe('Café molido');

    // Escape closes it.
    sheet.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(sheet.classList.contains('is-closed')).toBe(true);

    // Eliminar goes through the confirmation.
    el(fixture).querySelectorAll<HTMLElement>('tr.st-row')[0]!.click();
    fixture.detectChanges();
    remove!.click();
    fixture.detectChanges();
    expect(document.body.textContent).toContain('¿Borrar «Agua» del stock?');
  });

  it('adds or takes out units from the product sheet with the steps or a typed amount', () => {
    const updateProduct = vi.fn((id: string, input: { quantity: number }) =>
      of({ ...products[1]!, id, quantity: input.quantity }),
    );
    const fixture = setup({
      products: () => of(products),
      stockCategories: () => of(categories),
      updateProduct,
    });
    const page = fixture.componentInstance as unknown as {
      phone: { set(value: boolean): void };
    };
    page.phone.set(true);
    fixture.detectChanges();
    el(fixture).querySelectorAll<HTMLElement>('tr.st-row')[1]!.click();
    fixture.detectChanges();

    const sheet = el(fixture).querySelector<HTMLElement>('app-bottom-sheet .sheet')!;
    // The summary has no adjust box until "Ajustar stock" swaps it for the amount picker.
    expect(sheet.querySelector('.restock')).toBeNull();
    sheet.querySelector<HTMLButtonElement>('.actions .action-row')!.click();
    fixture.detectChanges();
    expect(sheet.querySelector('.stat-strip')).toBeNull();
    expect(sheet.querySelector('.restock-now')?.textContent).toContain('12');
    // The level tag is in the head, not in this view.
    expect(sheet.querySelector('.restock .badge')).toBeNull();

    const save = sheet.querySelector<HTMLButtonElement>('.restock button[type="submit"]')!;
    expect(save.disabled).toBe(true);
    // −10 −5 −1 on the left of the field, +1 +5 +10 on the right.
    const steps = [...sheet.querySelectorAll<HTMLButtonElement>('.restock .segmented button')];
    expect(steps.map((button) => button.textContent?.trim())).toEqual([
      '−10',
      '−5',
      '−1',
      '+1',
      '+5',
      '+10',
    ]);
    const box = sheet.querySelector<HTMLInputElement>('.restock input')!;
    const click = (button: HTMLButtonElement) => {
      button.click();
      fixture.detectChanges();
    };
    click(steps[4]!);
    click(steps[4]!);
    expect(box.value).toBe('10');
    expect(sheet.querySelector('.restock-after')?.textContent).toContain('12 + 10 = 22');
    click(steps[0]!);
    expect(box.value).toBe('');
    expect(save.disabled).toBe(true);

    // Taking out more than there is cannot be saved.
    click(steps[0]!);
    click(steps[0]!);
    expect(box.value).toBe('-20');
    expect(sheet.querySelector('.restock-after')?.textContent).toContain('12 − 20 = -8');
    expect(save.disabled).toBe(true);

    // A typed amount works too, with a plain minus or a plus.
    box.value = '-2';
    box.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(sheet.querySelector('.restock-after')?.textContent).toContain('12 − 2 = 10');
    box.value = '20';
    box.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(sheet.querySelector('.restock-after')?.textContent).toContain('12 + 20 = 32');

    sheet.querySelector<HTMLFormElement>('.restock')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(updateProduct).toHaveBeenCalledWith(products[1]!.id, { quantity: 32 });
    // Back on the summary, with the new stock.
    expect(sheet.querySelector('.restock')).toBeNull();
    expect(sheet.querySelector('.stat-strip')?.textContent).toContain('32');
    expect(TestBed.inject(NoticeService).current()?.text).toContain('Añadidas 20 uds.');
  });

  it('opens a new product directly expanded and empty on a phone', () => {
    const fixture = loaded();
    const page = fixture.componentInstance as unknown as {
      phone: { set(value: boolean): void };
      openCreate(): void;
    };
    page.phone.set(true);
    fixture.detectChanges();
    page.openCreate();
    fixture.detectChanges();
    const sheet = el(fixture).querySelector<HTMLElement>('app-bottom-sheet .sheet')!;
    expect(sheet.classList.contains('is-expanded')).toBe(true);
    expect(sheet.getAttribute('aria-label')).toBe('Nuevo producto');
    expect(sheet.querySelector<HTMLInputElement>('#sheet-product-name')?.value).toBe('');
    expect(document.querySelector('.product-dialog')).toBeNull();
  });

  it('shows the error when the stock cannot be loaded', () => {
    const fixture = setup({
      products: () => throwError(() => new Error('sin conexión')),
      stockCategories: () => of(categories),
    });
    expect(el(fixture).querySelector('.alert[role="alert"]')).not.toBeNull();
    expect(el(fixture).querySelector('[role="status"]')).toBeNull();
  });
});
