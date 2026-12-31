import { Router, provideRouter } from '@angular/router';
import { DeferBlockState, TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Product, StockCategory } from '@rayrecords/shared';
import { NEVER, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { modal } from '../../../core/ui/modal.testing';
import { ApiClient } from '../../../core/api/api-client';
import { providePrimeNgTheme } from '../../../core/theme/provide-primeng';
import { NoticeService } from '../../../core/ui/notice.service';
import { PHONE_QUERY } from '../../../core/ui/viewport';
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
  async function setup(
    api: Partial<Record<keyof ApiClient, unknown>>,
  ): Promise<ComponentFixture<StockPage>> {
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
    // What the page leaves for later: its dialogs and the fields of its filters.
    for (const later of await fixture.getDeferBlocks())
      await later.render(DeferBlockState.Complete);
    return fixture;
  }

  const loaded = () =>
    setup({ products: () => of(products), stockCategories: () => of(categories) });

  const el = (fixture: ComponentFixture<StockPage>) => fixture.nativeElement as HTMLElement;
  const names = (fixture: ComponentFixture<StockPage>) =>
    [...el(fixture).querySelectorAll('tbody .c-name .name')].map((node) =>
      node.textContent?.trim(),
    );

  function type(fixture: ComponentFixture<StockPage>, text: string): void {
    const input = el(fixture).querySelector<HTMLInputElement>('.search input')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  it('announces the loading until the stock arrives', async () => {
    const fixture = await setup({ products: () => NEVER, stockCategories: () => NEVER });
    expect(el(fixture).querySelector('[role="status"]')?.textContent).toContain('Cargando');
    expect(el(fixture).querySelector('.none')).toBeNull();
  });

  it('lists the whole stock with its category and level', async () => {
    const fixture = await loaded();
    expect(names(fixture)).toEqual(['Agua', 'Café molido', 'Pilas']);
    const rows = [...el(fixture).querySelectorAll('tbody tr')];
    expect(rows[0]?.querySelector('.c-cat')?.textContent?.trim()).toBe('Bebidas');
    expect(rows[0]?.querySelector('.badge')?.textContent?.trim()).toBe('Bajo');
    expect(rows[2]?.querySelector('.c-cat')?.textContent?.trim()).toBe('Sin categoría');
    expect(rows[2]?.querySelector('.badge')?.textContent?.trim()).toBe('Agotado');
    expect(el(fixture).querySelector('.shown span')?.textContent?.trim()).toBe('3 productos');
  });

  it('says so when there are no products yet', async () => {
    const fixture = await setup({ products: () => of([]), stockCategories: () => of([]) });
    expect(el(fixture).querySelector('.none')?.textContent).toContain('Todavía no hay productos');
  });

  it('fills the table with the empty message, whose link opens the new product form', async () => {
    const fixture = await setup({ products: () => of([]), stockCategories: () => of([]) });
    expect(el(fixture).querySelector('tbody')).toBeNull();
    const link = el(fixture).querySelector<HTMLButtonElement>('.none .link')!;
    expect(link.textContent?.trim()).toBe('Nuevo producto');
    link.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(modal()?.querySelector('h2')?.textContent?.trim()).toBe('Nuevo producto');
  });

  it('opens the editor of a product when its row is clicked (desktop)', async () => {
    const fixture = await loaded();
    el(fixture)
      .querySelectorAll<HTMLElement>('tbody tr')[1]!
      .querySelector<HTMLElement>('.c-qty')!
      .click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(modal()?.querySelector('h2')?.textContent?.trim()).toBe('Editar producto');
    expect(document.querySelector<HTMLInputElement>('#product-name')?.value).toBe('Café molido');
  });

  it('keeps the info icons of the product form out of the tab order', async () => {
    const fixture = await loaded();
    (fixture.componentInstance as unknown as { openCreate(): void }).openCreate();
    fixture.detectChanges();
    await fixture.whenStable();
    const tips = [
      ...document.querySelectorAll<HTMLElement>(
        'app-product-dialog app-card-modal .panel app-info-tip [role=button]',
      ),
    ];
    expect(tips.length).toBeGreaterThan(0);
    expect(tips.every((tip) => tip.tabIndex === -1)).toBe(true);
    expect(
      document.querySelector('app-product-dialog app-card-modal .panel form')?.textContent,
    ).toContain('Precio unidad');
    // No native select is left in the form: every dropdown is the app's own.
    expect(
      document.querySelector('app-product-dialog app-card-modal .panel form select'),
    ).toBeNull();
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
      const fixture = await setup({
        products: () => of(products),
        stockCategories: () => of(categories),
        manufacturers: () => of([supplier]),
        createProduct,
      });
      (fixture.componentInstance as unknown as { openCreate(): void }).openCreate();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const labels = [
        ...document.querySelectorAll('app-product-dialog app-card-modal .panel .p-select-label'),
      ].map((label) => label.textContent?.trim());
      expect(labels).toEqual(['Bebidas', 'TL Tecidos Lisboa', '23 %']);
      // The manufacturer wears its small initials square, as the category its small badge.
      expect(
        document.querySelector('app-product-dialog app-card-modal .panel app-supplier-avatar')
          ?.classList,
      ).toContain('size-xs');

      const name = document.querySelector<HTMLInputElement>('#product-name')!;
      name.value = 'Camisa';
      name.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      document
        .querySelector<HTMLFormElement>('app-product-dialog app-card-modal .panel form')!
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
      const fixture = await loaded();
      (fixture.componentInstance as unknown as { openCreate(): void }).openCreate();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const labels = [
        ...document.querySelectorAll('app-product-dialog app-card-modal .panel .p-select-label'),
      ].map((label) => label.textContent?.trim());
      expect(labels.slice(0, 2)).toEqual(['Sin categoría', 'Sin proveedor']);
    } finally {
      localStorage.removeItem('rayrecords.stock.categoryId');
      localStorage.removeItem('rayrecords.stock.manufacturerId');
    }
  });

  it('searches ignoring accents', async () => {
    const fixture = await loaded();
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

  const filterButton = (fixture: ComponentFixture<StockPage>) =>
    el(fixture).querySelector<HTMLButtonElement>('app-filter-menu button')!;

  it('has the filters in a menu, which a press elsewhere or Escape closes', async () => {
    const fixture = await loaded();
    const fields = () => document.querySelector<HTMLElement>('.filter-fields');
    expect(fields()).toBeNull();
    for (const leave of [
      () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })),
      () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })),
    ]) {
      filterButton(fixture).click();
      fixture.detectChanges();
      expect(filterButton(fixture).getAttribute('aria-expanded')).toBe('true');
      fields()!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      fixture.detectChanges();
      expect(fields()).not.toBeNull();
      leave();
      fixture.detectChanges();
      expect(fields()).toBeNull();
    }
  });

  it('has one navigation, centered under the card, and the totals at the top right', async () => {
    const fixture = await loaded();
    // The navigation is just the buttons: no "1–10 of 37" next to them.
    const pagers = el(fixture).querySelectorAll('app-pager');
    expect(pagers).toHaveLength(1);
    expect(pagers[0]!.textContent?.trim()).toBe('1');
    expect(pagers[0]!.closest('.box')).toBeNull();
    expect(el(fixture).querySelector('.list-toolbar .totals')?.textContent).toContain('€');
    expect(el(fixture).querySelector('.foot')?.textContent).toContain('€');
  });

  it('filters by level, counts the active filters and clears them', async () => {
    const fixture = await loaded();
    filterButton(fixture).click();
    fixture.detectChanges();
    const out = [
      ...document.querySelectorAll<HTMLButtonElement>('.filter-fields .segmented button'),
    ].find((button) => button.textContent?.trim() === 'Agotado')!;
    out.click();
    fixture.detectChanges();
    expect(names(fixture)).toEqual(['Pilas']);
    expect(filterButton(fixture).querySelector('.count')?.textContent).toBe('1');

    type(fixture, 'agua');
    expect(el(fixture).querySelector('.none')?.textContent).toContain('Ningún producto coincide');

    el(fixture).querySelector<HTMLButtonElement>('.none .btn')!.click();
    fixture.detectChanges();
    expect(names(fixture)).toHaveLength(3);
    expect(filterButton(fixture).querySelector('.count')).toBeNull();
  });

  it('takes a product off sale from its menu, and puts it back', async () => {
    const updateProduct = vi.fn((id: string, input: { inactive: boolean }) =>
      of({ ...products[0]!, id, inactive: input.inactive }),
    );
    const fixture = await setup({
      products: () => of(products),
      stockCategories: () => of(categories),
      updateProduct,
    });
    const first = () => el(fixture).querySelector<HTMLElement>('tbody tr')!;
    const pick = (label: string) => {
      first().querySelector<HTMLButtonElement>('.c-actions button')!.click();
      fixture.detectChanges();
      [...document.querySelectorAll<HTMLElement>('.p-menu-item')]
        .find((item) => item.textContent?.trim() === label)!
        .querySelector<HTMLElement>('.p-menu-item-content')!
        .click();
      fixture.detectChanges();
    };
    pick('Desactivar');
    expect(updateProduct).toHaveBeenLastCalledWith(products[0]!.id, { inactive: true });
    // The badge takes the place of the one that asks to buy more.
    expect([...first().querySelectorAll('.badge')].map((n) => n.textContent?.trim())).toEqual([
      'Inactivo',
    ]);
    expect(TestBed.inject(NoticeService).current()?.text).toContain('ya no aparece en Ventas');

    pick('Activar');
    expect(updateProduct).toHaveBeenLastCalledWith(products[0]!.id, { inactive: false });
    expect(first().querySelector('.badge')?.textContent?.trim()).toBe('Bajo');
  });

  it('offers Editar, Desactivar and Eliminar from one options button per row (desktop)', async () => {
    const fixture = await loaded();
    const buttons = el(fixture).querySelectorAll<HTMLButtonElement>('tbody .c-actions button');
    expect(buttons).toHaveLength(3);
    expect(buttons[0]?.getAttribute('aria-haspopup')).toBe('menu');
    expect(buttons[0]?.getAttribute('aria-label')).toBe('Opciones: Agua');
    buttons[0]!.click();
    fixture.detectChanges();
    const labels = [...document.querySelectorAll('.p-menu-item-label')].map((n) =>
      n.textContent?.trim(),
    );
    expect(labels).toEqual(['Editar', 'Desactivar', 'Eliminar']);
  });

  it('shows a phone row as name, price, quantity and value, with no options button', async () => {
    vi.stubGlobal('matchMedia', (media: string) => ({ matches: media === PHONE_QUERY }));
    try {
      const fixture = await loaded();
      expect(el(fixture).querySelector('app-data-table table')).toBeNull();
      const first = el(fixture).querySelector<HTMLElement>('.phone-row')!;
      expect(first.getAttribute('role')).toBe('button');
      expect(first.querySelector('app-category-badge')).not.toBeNull();
      expect(
        [...first.querySelectorAll('.ph > *')].map((node) =>
          node.textContent?.replace(/\s+/g, ' ').trim(),
        ),
      ).toEqual(['Agua', '1,00 €', '2 unidades', '2,00 €']);
      expect(first.querySelector('button')).toBeNull();

      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      fixture.detectChanges();
      expect(
        el(fixture).querySelector('app-product-sheet .sheet')?.getAttribute('aria-label'),
      ).toBe('Producto: Agua');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sorts by the column pressed, with the products that have no figure last', async () => {
    const fixture = await setup({
      products: () => of([...products, product(4, { name: 'Bolsa', noStock: true })]),
      stockCategories: () => of(categories),
    });
    const press = () => {
      el(fixture).querySelector<HTMLButtonElement>('th.c-qty button')!.click();
      fixture.detectChanges();
    };
    try {
      expect(el(fixture).querySelector('th.c-name')?.getAttribute('aria-sort')).toBe('ascending');
      press();
      expect(names(fixture)).toEqual(['Café molido', 'Agua', 'Pilas', 'Bolsa']);
      press();
      expect(names(fixture)).toEqual(['Pilas', 'Agua', 'Café molido', 'Bolsa']);
    } finally {
      localStorage.removeItem('rayrecords.table.stock');
    }
  });

  it('lets the width of every column but the last be changed', async () => {
    const fixture = await loaded();
    const edges = [...el(fixture).querySelectorAll('thead [role="separator"]')];
    const headers = [...el(fixture).querySelectorAll('thead th:not(.c-actions)')];
    expect(edges.map((edge) => edge.closest('th'))).toEqual(headers.slice(0, -1));
  });

  it('puts the best sellers first when the address asks for it, only for the visit', async () => {
    const [water, coffee] = products;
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
            topProducts: () =>
              of([
                { productId: water!.id, units: 3 },
                { productId: coffee!.id, units: 9 },
              ]),
          },
        },
      ],
    });
    await TestBed.inject(Router).navigateByUrl('/?orden=vendidos');
    const fixture = TestBed.createComponent(StockPage);
    fixture.detectChanges();
    expect(names(fixture)).toEqual(['Café molido', 'Agua', 'Pilas']);
    expect(el(fixture).querySelector('th.c-sold')?.getAttribute('aria-sort')).toBe('descending');
    expect(localStorage.getItem('rayrecords.table.stock')).toBeNull();
  });

  it('opens a product in the bottom sheet on a phone, and Eliminar asks to confirm', async () => {
    const fixture = await loaded();
    const page = fixture.componentInstance as unknown as {
      phone: { set(value: boolean): void };
    };
    page.phone.set(true);
    fixture.detectChanges();
    const sheet = el(fixture).querySelector<HTMLElement>('app-bottom-sheet .sheet')!;
    expect(sheet.classList.contains('is-closed')).toBe(true);
    expect(sheet.hasAttribute('inert')).toBe(true);

    el(fixture).querySelectorAll<HTMLElement>('tbody tr')[1]!.click();
    fixture.detectChanges();
    expect(sheet.classList.contains('is-closed')).toBe(false);
    expect(sheet.classList.contains('is-expanded')).toBe(false);
    expect(sheet.getAttribute('role')).toBe('dialog');
    expect(sheet.getAttribute('aria-label')).toBe('Producto: Café molido');
    expect(sheet.querySelector('.stat-strip')?.textContent).toContain('12');
    // Its cross closes it.
    sheet.querySelector<HTMLButtonElement>('.title [aria-label="Cerrar"]')!.click();
    fixture.detectChanges();
    expect(sheet.classList.contains('is-closed')).toBe(true);
    el(fixture).querySelectorAll<HTMLElement>('tbody tr')[1]!.click();
    fixture.detectChanges();
    const toggle = sheet.querySelector<HTMLButtonElement>('.toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    // Editar expands it to the form.
    const [, edit, , remove] = [...sheet.querySelectorAll<HTMLButtonElement>('.actions .dd-opt')];
    expect(edit?.textContent?.trim()).toBe('Editar producto');
    edit!.click();
    fixture.detectChanges();
    expect(sheet.classList.contains('is-expanded')).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(sheet.querySelector<HTMLInputElement>('#sheet-product-name')?.value).toBe('Café molido');

    // With something written, going back asks first; then it is the summary again.
    const back = sheet.querySelector<HTMLButtonElement>('.sheet-bar [aria-label="Volver"]')!;
    const name = sheet.querySelector<HTMLInputElement>('#sheet-product-name')!;
    name.value = 'Café en grano';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    back.click();
    fixture.detectChanges();
    expect(sheet.classList.contains('is-expanded')).toBe(true);
    sheet.querySelector<HTMLButtonElement>('.ask-card .danger')!.click();
    fixture.detectChanges();
    expect(sheet.classList.contains('is-expanded')).toBe(false);
    expect(sheet.classList.contains('is-closed')).toBe(false);
    await fixture.whenStable();

    // Escape closes it.
    sheet.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(sheet.classList.contains('is-closed')).toBe(true);

    // Eliminar goes through the confirmation.
    el(fixture).querySelectorAll<HTMLElement>('tbody tr')[0]!.click();
    fixture.detectChanges();
    remove!.click();
    fixture.detectChanges();
    expect(document.body.textContent).toContain('¿Borrar «Agua» del stock?');
  });

  it('adds or takes out units from the product sheet with the steps or a typed amount', async () => {
    const updateProduct = vi.fn((id: string, input: { quantity: number }) =>
      of({ ...products[1]!, id, quantity: input.quantity }),
    );
    const fixture = await setup({
      products: () => of(products),
      stockCategories: () => of(categories),
      updateProduct,
    });
    const page = fixture.componentInstance as unknown as {
      phone: { set(value: boolean): void };
    };
    page.phone.set(true);
    fixture.detectChanges();
    el(fixture).querySelectorAll<HTMLElement>('tbody tr')[1]!.click();
    fixture.detectChanges();

    const sheet = el(fixture).querySelector<HTMLElement>('app-bottom-sheet .sheet')!;
    // The summary has no adjust box until "Ajustar stock" swaps it for the amount picker.
    expect(sheet.querySelector('.restock')).toBeNull();
    sheet.querySelector<HTMLButtonElement>('.actions .dd-opt')!.click();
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

  it('opens a new product directly expanded and empty on a phone', async () => {
    const fixture = await loaded();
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
    expect(document.querySelector('app-product-dialog app-card-modal .panel')).toBeNull();
  });

  it('shows the error when the stock cannot be loaded', async () => {
    const fixture = await setup({
      products: () => throwError(() => new Error('sin conexión')),
      stockCategories: () => of(categories),
    });
    expect(el(fixture).querySelector('.alert[role="alert"]')).not.toBeNull();
    expect(el(fixture).querySelector('[role="status"]')).toBeNull();
  });
});
