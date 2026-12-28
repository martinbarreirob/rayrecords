import { HttpErrorResponse } from '@angular/common/http';
import { DeferBlockState, TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type {
  AddPurchaseLine,
  CreateProduct,
  Manufacturer,
  Product,
  Purchase,
  PurchaseLine,
  UpdateProduct,
  UpdatePurchase,
  UpdatePurchaseLine,
} from '@rayrecords/shared';
import { purchaseTotals } from '@rayrecords/shared';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../../../core/api/api-client';
import { providePrimeNgTheme } from '../../../core/theme/provide-primeng';
import { PurchasePage } from './purchase-page';
import { PURCHASE_COLUMNS_KEY } from './purchases-logic';

const BIJUSOL: Manufacturer = {
  id: '1'.repeat(24),
  name: 'Bijusol',
  color: '#fde68a',
  textColor: '#78350f',
  purchaseCount: 3,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
};
const BETA: Manufacturer = { ...BIJUSOL, id: '2'.repeat(24), name: 'Beta', purchaseCount: 0 };

function product(id: number, overrides: Partial<Product>): Product {
  return {
    id: String(id).padStart(24, 'a'),
    name: 'Producto',
    categoryId: null,
    manufacturerId: BIJUSOL.id,
    quantity: 5,
    minQuantity: 0,
    priceCents: 1000,
    costCents: 0,
    vatRate: 21,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

const RING = product(1, { name: 'Anillo', sku: 'AN-1', costCents: 350 });
const CHAIN = product(2, { name: 'Cadena', costCents: 500, vatRate: 10 });
const OTHER = product(3, { name: 'Pendientes', manufacturerId: BETA.id, costCents: 200 });

function line(
  of: Product,
  quantity: number,
  unitCostCents = of.costCents,
  vatRate = of.vatRate,
): PurchaseLine {
  return {
    productId: of.id,
    name: of.name,
    ...(of.sku && { sku: of.sku }),
    quantity,
    unitCostCents,
    vatRate,
  };
}

function purchase(lines: PurchaseLine[], overrides: Partial<Purchase> = {}): Purchase {
  const { baseCents, vatCents, totalCents } = purchaseTotals(lines);
  return {
    id: '9'.repeat(24),
    number: 7,
    manufacturerId: BIJUSOL.id,
    manufacturerName: 'Bijusol',
    date: '2026-11-30',
    status: 'open',
    createdAt: '2026-11-30T09:00:00.000Z',
    ...overrides,
    // The figures always come from the lines given.
    lines,
    baseCents,
    vatCents,
    totalCents,
  };
}

describe('PurchasePage', () => {
  type Fixture = ComponentFixture<PurchasePage>;

  // The optional columns are remembered by the browser: each test starts with none.
  beforeEach(() => localStorage.removeItem(PURCHASE_COLUMNS_KEY));

  async function setup(start: Purchase, overrides: Partial<Record<keyof ApiClient, unknown>> = {}) {
    let current = start;
    const answer = (next: Purchase) => {
      current = next;
      return of(next);
    };
    const api = {
      purchase: vi.fn(() => of(current)),
      manufacturers: vi.fn(() => of([BETA, BIJUSOL])),
      products: vi.fn(() => of([RING, CHAIN, OTHER])),
      updatePurchase: vi.fn((_id: string, change: UpdatePurchase) =>
        answer({
          ...current,
          ...(change as Partial<Purchase>),
          ...(change.manufacturerId !== undefined && {
            manufacturerName: change.manufacturerId === BETA.id ? 'Beta' : '',
          }),
        }),
      ),
      updatePurchaseLine: vi.fn((_id: string, productId: string, change: UpdatePurchaseLine) =>
        answer(
          purchase(
            current.lines.map((l) => (l.productId === productId ? { ...l, ...change } : l)),
            current,
          ),
        ),
      ),
      addPurchaseLine: vi.fn((_id: string, input: AddPurchaseLine) => {
        const bought = [RING, CHAIN, OTHER].find(({ id }) => id === input.productId) ?? {
          ...RING,
          id: input.productId,
          name: 'Broche',
          sku: undefined,
        };
        return answer(
          purchase(
            [
              ...current.lines,
              line(bought, input.quantity, input.unitCostCents, input.vatRate ?? bought.vatRate),
            ],
            current,
          ),
        );
      }),
      updateProduct: vi.fn((id: string, change: UpdateProduct) => {
        const found = [RING, CHAIN, OTHER].find((p) => p.id === id)!;
        return of({ ...found, ...change } as Product);
      }),
      removePurchaseLine: vi.fn((_id: string, productId: string) =>
        answer(
          purchase(
            current.lines.filter((l) => l.productId !== productId),
            current,
          ),
        ),
      ),
      createProduct: vi.fn((input: CreateProduct) =>
        of(
          product(9, {
            name: input.name,
            ...(input.sku && { sku: input.sku }),
            manufacturerId: input.manufacturerId ?? null,
          }),
        ),
      ),
      deletePurchase: vi.fn(() => of(undefined)),
      createManufacturer: vi.fn(),
      updateManufacturer: vi.fn(),
      ...overrides,
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), providePrimeNgTheme(), { provide: ApiClient, useValue: api }],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(PurchasePage);
    fixture.componentRef.setInput('id', start.id);
    fixture.detectChanges();
    // What the page leaves for later: its dialogs and the fields of its filters.
    for (const later of await fixture.getDeferBlocks())
      await later.render(DeferBlockState.Complete);
    return { fixture, api, navigate };
  }

  const el = (fixture: Fixture) => fixture.nativeElement as HTMLElement;
  const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim();
  const byId = <T extends HTMLElement = HTMLInputElement>(id: string) =>
    document.getElementById(id) as T;

  /** Lets the queued requests answer and draws the result. */
  async function settle(fixture: Fixture): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  async function edit(fixture: Fixture, id: string, value: string): Promise<void> {
    const input = byId(id);
    input.value = value;
    input.dispatchEvent(new Event('change'));
    await settle(fixture);
  }

  async function search(fixture: Fixture, value: string): Promise<void> {
    const input = byId('purchase-add');
    input.dispatchEvent(new Event('focus'));
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle(fixture);
  }

  const suggestions = (fixture: Fixture) =>
    [...el(fixture).querySelectorAll('.suggestions li')].map((li) => text(li));

  function press(id: string, key: string): void {
    byId(id).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  }

  it('shows the manufacturer card, the lines and the VAT of each rate on its summed base', async () => {
    const { fixture } = await setup(purchase([line(RING, 10), line(CHAIN, 2)]));
    await settle(fixture);
    expect(text(el(fixture).querySelector('h1'))).toBe('Compra n.º 7');
    expect(text(el(fixture).querySelector('.crumb a'))).toBe('Compras');
    expect(text(el(fixture).querySelector('.page-eyebrow'))).toBe('Abierta · guardada');

    const card = el(fixture).querySelector('.supplier')!;
    expect(text(card.querySelector('.name'))).toBe('Bijusol');
    expect(text(card)).toContain('3 compras hechas');
    expect(text(card.querySelector('app-supplier-avatar'))).toBe('BI');

    const totals = text(el(fixture).querySelector('.totals'))!;
    expect(totals).toMatch(/Base ?45,00/);
    expect(totals).toMatch(/IVA 21 % sobre 35,00 € ?7,35/);
    expect(totals).toMatch(/IVA 10 % sobre 10,00 € ?1,00/);
    expect(totals).toMatch(/Total ?53,35/);
    expect(totals).toContain('12 unidades sumadas al stock');

    // The default columns; the reference goes under the name.
    expect([...el(fixture).querySelectorAll('thead th')].map((th) => text(th))).toEqual([
      'Producto',
      'Cantidad',
      'Precio ud.',
      'IVA',
      'PVP',
      'Quitar',
    ]);
    const rows = [...el(fixture).querySelectorAll('tbody tr')];
    expect(text(rows[0]!.querySelector('.c-name .name'))).toBe('Anillo');
    expect(text(rows[0]!.querySelector('.c-name .sku'))).toBe('AN-1');
    expect(byId('purchase-quantity-' + RING.id).value).toBe('10');
    expect(byId('purchase-cost-' + RING.id).value).toBe('3,50');
    expect(byId('purchase-vat-' + CHAIN.id).value).toBe('10');
    expect(byId('purchase-price-' + RING.id).value).toBe('10,00');
    expect(rows[0]!.querySelector('.total')).toBeNull();
  });

  it('shows the totals asked for from the columns menu and remembers them', async () => {
    const { fixture } = await setup(purchase([line(RING, 10), line(CHAIN, 2)]));
    el(fixture).querySelector<HTMLButtonElement>('.columns-menu button')!.click();
    await settle(fixture);
    const options = [...document.querySelectorAll<HTMLLabelElement>('.column-opt')];
    expect(options.map((label) => text(label))).toEqual([
      'IVA de venta',
      'Total sin IVA',
      'Total con IVA',
      'Total PVP',
    ]);
    for (const option of options.slice(1)) option.querySelector('input')!.click();
    await settle(fixture);

    expect([...el(fixture).querySelectorAll('thead th')].map((th) => text(th))).toEqual([
      'Producto',
      'Cantidad',
      'Precio ud.',
      'IVA',
      'PVP',
      'Total sin IVA',
      'Total con IVA',
      'Total PVP',
      'Quitar',
    ]);
    const totals = [...el(fixture).querySelectorAll('tbody tr')[0]!.querySelectorAll('.total')];
    expect(totals.map((td) => text(td))).toEqual(['35,00 €', '42,35 €', '100,00 €']);
    expect(JSON.parse(localStorage.getItem(PURCHASE_COLUMNS_KEY)!)).toEqual([
      'base',
      'total',
      'retail',
    ]);
  });

  it('saves the PVP and the sale VAT on the product, apart from the VAT it was bought at', async () => {
    localStorage.setItem(PURCHASE_COLUMNS_KEY, '["saleVat"]');
    const { fixture, api } = await setup(purchase([line(RING, 10, 350, 23)]));
    await settle(fixture);
    expect(byId('purchase-vat-' + RING.id).value).toBe('23');
    expect(byId('purchase-saleVat-' + RING.id).value).toBe('21');

    await edit(fixture, 'purchase-price-' + RING.id, '12,90');
    expect(api.updateProduct).toHaveBeenCalledWith(RING.id, { priceCents: 1290 });
    expect(byId('purchase-price-' + RING.id).value).toBe('12,90');

    await edit(fixture, 'purchase-saleVat-' + RING.id, '10');
    expect(api.updateProduct).toHaveBeenLastCalledWith(RING.id, { vatRate: 10 });
    expect(api.updatePurchaseLine).not.toHaveBeenCalled();
    expect(byId('purchase-vat-' + RING.id).value).toBe('23');
  });

  it('adds the next product at the VAT rate of the last line added or changed', async () => {
    const { fixture, api } = await setup(purchase([line(RING, 1, 350, 23)]));
    await search(fixture, 'Cadena');
    press('purchase-add', 'Enter');
    await settle(fixture);
    expect(api.addPurchaseLine).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ productId: CHAIN.id, vatRate: 23 }),
    );
    expect(byId('purchase-vat-' + CHAIN.id).value).toBe('23');

    await edit(fixture, 'purchase-vat-' + CHAIN.id, '10');
    await search(fixture, 'Pendientes');
    press('purchase-add', 'Enter');
    await settle(fixture);
    expect(api.addPurchaseLine).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ productId: OTHER.id, vatRate: 10 }),
    );
  });

  it('leaves the VAT rate of the first product of an empty purchase to the server', async () => {
    const { fixture, api } = await setup(purchase([]));
    await search(fixture, 'Anillo');
    press('purchase-add', 'Enter');
    await settle(fixture);
    const [[, sent]] = vi.mocked(
      api.addPurchaseLine as (id: string, input: AddPurchaseLine) => unknown,
    ).mock.calls;
    expect(sent).not.toHaveProperty('vatRate');
  });

  it('saves a cell as soon as it is left and keeps the stock in step', async () => {
    const { fixture, api } = await setup(purchase([line(RING, 10)]));
    await edit(fixture, 'purchase-quantity-' + RING.id, '12');
    expect(api.updatePurchaseLine).toHaveBeenCalledWith(expect.any(String), RING.id, {
      quantity: 12,
    });
    await edit(fixture, 'purchase-cost-' + RING.id, '3,75');
    expect(api.updatePurchaseLine).toHaveBeenLastCalledWith(expect.any(String), RING.id, {
      unitCostCents: 375,
    });
    expect(byId('purchase-cost-' + RING.id).value).toBe('3,75');

    // The same value sends nothing.
    await edit(fixture, 'purchase-vat-' + RING.id, '21');
    expect(api.updatePurchaseLine).toHaveBeenCalledTimes(2);
  });

  it('says why a wrong value cannot be taken and puts the old one back', async () => {
    const { fixture, api } = await setup(purchase([line(RING, 10)]));
    await edit(fixture, 'purchase-quantity-' + RING.id, '0');
    expect(api.updatePurchaseLine).not.toHaveBeenCalled();
    expect(text(el(fixture).querySelector('.alert'))).toContain('La cantidad debe ser');
    expect(byId('purchase-quantity-' + RING.id).value).toBe('10');
  });

  it('puts the old value back when the server refuses it', async () => {
    const refused = new HttpErrorResponse({
      status: 409,
      error: { error: { message: 'Ya no quedan en stock' } },
    });
    const { fixture } = await setup(purchase([line(RING, 10)]), {
      updatePurchaseLine: () => throwError(() => refused),
    });
    await edit(fixture, 'purchase-quantity-' + RING.id, '2');
    expect(text(el(fixture).querySelector('.alert'))).toContain('Ya no quedan en stock');
    expect(byId('purchase-quantity-' + RING.id).value).toBe('10');
  });

  it('finds the products of the manufacturer first and adds one at its stock cost', async () => {
    const { fixture, api } = await setup(purchase([line(RING, 1)]));
    await search(fixture, '');
    // The ones already on the purchase are not offered again.
    expect(suggestions(fixture)).toEqual(['Cadena Stock 5']);

    await search(fixture, 'e');
    expect(suggestions(fixture)[0]).toContain('Cadena');
    expect(suggestions(fixture)[1]).toContain('Pendientes');
    expect(suggestions(fixture).at(-1)).toBe('Crear el producto «e»');

    press('purchase-add', 'ArrowDown');
    press('purchase-add', 'Enter');
    await settle(fixture);
    expect(api.addPurchaseLine).toHaveBeenCalledWith(expect.any(String), {
      productId: OTHER.id,
      quantity: 1,
      unitCostCents: 200,
      vatRate: 21,
    });
    expect(el(fixture).querySelectorAll('tbody tr')).toHaveLength(2);
    expect(byId('purchase-add').value).toBe('');
  });

  it('creates a product from the search, bought from this manufacturer', async () => {
    const { fixture, api } = await setup(purchase([]));
    expect(text(el(fixture).querySelector('.empty-row'))).toContain('Todavía no hay productos');
    await search(fixture, 'Broche dorado');
    const create = [...el(fixture).querySelectorAll<HTMLElement>('.suggestions li')].at(-1)!;
    expect(text(create)).toBe('Crear el producto «Broche dorado»');
    create.click();
    await settle(fixture);
    // Nothing is created yet: the name waits beside its reference, which takes the cursor.
    expect(api.createProduct).not.toHaveBeenCalled();
    expect(byId('purchase-new-name').value).toBe('Broche dorado');
    expect(document.activeElement).toBe(byId('purchase-new-sku'));

    byId('purchase-new-sku').value = ' BR-01 ';
    el(fixture).querySelector('form.new-product')!.dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(api.createProduct).toHaveBeenCalledWith({
      name: 'Broche dorado',
      sku: 'BR-01',
      manufacturerId: BIJUSOL.id,
    });
    expect(api.addPurchaseLine).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ productId: product(9, {}).id, quantity: 1 }),
    );
    expect(text(el(fixture).querySelector('tbody .badge'))).toBe('Nuevo');
    expect(el(fixture).querySelector('form.new-product')).toBeNull();
    expect(byId('purchase-add')).not.toBeNull();
  });

  it('creates a new product without a reference, with the name as corrected', async () => {
    const { fixture, api } = await setup(purchase([]));
    await search(fixture, 'broche');
    [...el(fixture).querySelectorAll<HTMLElement>('.suggestions li')].at(-1)!.click();
    await settle(fixture);
    byId('purchase-new-name').value = 'Broche plateado';
    el(fixture).querySelector('form.new-product')!.dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(api.createProduct).toHaveBeenCalledWith({
      name: 'Broche plateado',
      manufacturerId: BIJUSOL.id,
    });
  });

  it('does not create a new product without a name', async () => {
    const { fixture, api } = await setup(purchase([]));
    await search(fixture, 'broche');
    [...el(fixture).querySelectorAll<HTMLElement>('.suggestions li')].at(-1)!.click();
    await settle(fixture);
    byId('purchase-new-name').value = '  ';
    el(fixture).querySelector('form.new-product')!.dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(api.createProduct).not.toHaveBeenCalled();
    expect(text(el(fixture).querySelector('.alert'))).toContain('nombre del producto nuevo');
  });

  it('goes back to the search with the name when the new product is cancelled', async () => {
    const { fixture, api } = await setup(purchase([]));
    await search(fixture, 'Broche dorado');
    [...el(fixture).querySelectorAll<HTMLElement>('.suggestions li')].at(-1)!.click();
    await settle(fixture);
    press('purchase-new-sku', 'Escape');
    await settle(fixture);
    expect(el(fixture).querySelector('form.new-product')).toBeNull();
    expect(byId('purchase-add').value).toBe('Broche dorado');
    expect(api.createProduct).not.toHaveBeenCalled();
  });

  it('removes a line', async () => {
    const { fixture, api } = await setup(purchase([line(RING, 1), line(CHAIN, 1)]));
    el(fixture)
      .querySelector<HTMLButtonElement>('[aria-label="Quitar Anillo de la compra"]')!
      .click();
    await settle(fixture);
    expect(api.removePurchaseLine).toHaveBeenCalledWith(expect.any(String), RING.id);
    expect([...el(fixture).querySelectorAll('tbody .c-name')].map((td) => text(td))).toEqual([
      'Cadena',
    ]);
  });

  it('saves the day, the delivery note and the notes, clearing them when emptied', async () => {
    const { fixture, api } = await setup(purchase([], { reference: 'ALB-1' }));
    const reference = el(fixture).querySelector<HTMLInputElement>('.meta .pair input.input')!;
    reference.value = ' ALB-2 ';
    reference.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(api.updatePurchase).toHaveBeenCalledWith(expect.any(String), { reference: 'ALB-2' });
    reference.value = '';
    reference.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(api.updatePurchase).toHaveBeenLastCalledWith(expect.any(String), { reference: null });
  });

  it('closes the purchase, which fixes its lines, and reopens it', async () => {
    const { fixture, api } = await setup(purchase([line(RING, 4)]));
    const button = (label: string) =>
      [...el(fixture).querySelectorAll<HTMLButtonElement>('.actions .btn')].find(
        (node) => text(node) === label,
      )!;
    button('Cerrar compra').click();
    await settle(fixture);
    expect(api.updatePurchase).toHaveBeenCalledWith(expect.any(String), { status: 'closed' });
    expect(text(el(fixture).querySelector('.page-eyebrow'))).toBe('Cerrada');
    expect(el(fixture).querySelector('tbody input')).toBeNull();
    expect(el(fixture).querySelector('#purchase-add')).toBeNull();
    expect(text(el(fixture).querySelector('tbody tr'))).toContain('4');
    expect(text(el(fixture).querySelector('.closed-note'))).toContain('reábrela');

    button('Reabrir compra').click();
    await settle(fixture);
    expect(api.updatePurchase).toHaveBeenLastCalledWith(expect.any(String), { status: 'open' });
    expect(byId('purchase-quantity-' + RING.id)).not.toBeNull();
  });

  it('changes the manufacturer from the picker of the card, and its count of purchases', async () => {
    const { fixture, api } = await setup(purchase([line(RING, 1)]));
    el(fixture).querySelector<HTMLButtonElement>('.edit-supplier')!.click();
    await settle(fixture);
    const picker = document.querySelector<HTMLElement>('.supplier-picker')!;
    expect(text(picker.querySelector('.chosen .name'))).toBe('Bijusol');
    [...picker.querySelectorAll<HTMLButtonElement>('.choice')]
      .find((node) => node.textContent?.includes('Beta'))!
      .click();
    await settle(fixture);
    picker.querySelector<HTMLButtonElement>('.dialog-foot .btn.primary')!.click();
    await settle(fixture);
    expect(api.updatePurchase).toHaveBeenCalledWith(expect.any(String), {
      manufacturerId: BETA.id,
    });
    expect(text(el(fixture).querySelector('.supplier .name'))).toBe('Beta');
    expect(text(el(fixture).querySelector('.supplier'))).toContain('1 compra hecha');
  });

  it('offers nothing until the stock is read, so a name already there is never created', async () => {
    const stock = new Subject<Product[]>();
    const { fixture } = await setup(purchase([]), { products: () => stock });
    await search(fixture, 'Anillo');
    expect(suggestions(fixture)).toEqual([]);
    stock.next([RING, CHAIN, OTHER]);
    await settle(fixture);
    expect(suggestions(fixture)[0]).toContain('Anillo');
    expect(suggestions(fixture).join()).not.toContain('Crear');
  });

  it('reads the stock again after the lines changed it', async () => {
    const { fixture, api } = await setup(purchase([line(RING, 1)]));
    await search(fixture, '');
    await search(fixture, 'a');
    expect(api.products).toHaveBeenCalledTimes(1);
    await edit(fixture, 'purchase-quantity-' + RING.id, '3');
    await search(fixture, 'a');
    expect(api.products).toHaveBeenCalledTimes(2);
  });

  it('discards a purchase left untouched, and keeps one with something on it', async () => {
    const empty = await setup(purchase([]));
    empty.fixture.destroy();
    await new Promise((resolve) => setTimeout(resolve));
    expect(empty.api.deletePurchase).toHaveBeenCalledWith(purchase([]).id);
    TestBed.resetTestingModule();

    const noted = await setup(purchase([], { notes: 'Pendiente de llegar' }));
    noted.fixture.destroy();
    await new Promise((resolve) => setTimeout(resolve));
    expect(noted.api.deletePurchase).not.toHaveBeenCalled();
  });

  it('annuls the purchase after confirming it and goes back to the list', async () => {
    const { fixture, api, navigate } = await setup(purchase([line(RING, 3)]));
    [...el(fixture).querySelectorAll<HTMLButtonElement>('.actions .btn')]
      .find((node) => text(node) === 'Anular compra')!
      .click();
    fixture.detectChanges();
    expect(document.querySelector('.p-confirmdialog')?.textContent).toContain(
      'Sus 3 unidades saldrán otra vez del stock',
    );
    document.querySelector<HTMLButtonElement>('.p-confirmdialog-accept-button')!.click();
    await settle(fixture);
    expect(api.deletePurchase).toHaveBeenCalledWith(purchase([]).id);
    expect(navigate).toHaveBeenCalledWith(['/gestion/compras']);
    fixture.destroy();
    await settle(fixture);
    expect(api.deletePurchase).toHaveBeenCalledTimes(1);
  });

  it('shows the error when the purchase cannot be read', async () => {
    const missing = new HttpErrorResponse({
      status: 404,
      error: { error: { message: 'La compra no existe' } },
    });
    const { fixture } = await setup(purchase([]), { purchase: () => throwError(() => missing) });
    expect(text(el(fixture).querySelector('.alert'))).toContain('La compra no existe');
    expect(text(el(fixture).querySelector('h1'))).toBe('Compra');
  });
});
