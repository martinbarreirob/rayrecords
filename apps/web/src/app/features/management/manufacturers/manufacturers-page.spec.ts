import { HttpErrorResponse } from '@angular/common/http';
import { DeferBlockState, TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Manufacturer, Product } from '@rayrecords/shared';
import { NEVER, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../../../core/api/api-client';
import { signIn } from '../../../core/auth/sign-in.testing';
import { providePrimeNgTheme } from '../../../core/theme/provide-primeng';
import { ManufacturersPage } from './manufacturers-page';

function manufacturer(id: number, overrides: Partial<Manufacturer>): Manufacturer {
  return {
    id: String(id).padStart(24, '0'),
    name: 'Proveedor',
    purchaseCount: 0,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

function product(id: number, manufacturerId: string | null): Product {
  return {
    id: String(id).padStart(24, 'a'),
    name: `Producto ${id}`,
    categoryId: null,
    manufacturerId,
    quantity: 5,
    minQuantity: 0,
    priceCents: 100,
    costCents: 50,
    vatRate: 21,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };
}

const ACME = manufacturer(1, {
  name: 'Acme',
  contact: 'Lucía Peña',
  phone: '600 111 222',
  email: 'pedidos@acme.example',
  taxId: 'B12345678',
});
const BETA = manufacturer(2, { name: 'Beta' });
const manufacturers = [BETA, ACME];
const products = [product(1, ACME.id), product(2, ACME.id), product(3, null)];

describe('ManufacturersPage', () => {
  async function setup(overrides: Partial<Record<keyof ApiClient, unknown>> = {}) {
    const api = {
      manufacturers: vi.fn(() => of(manufacturers)),
      products: vi.fn(() => of(products)),
      createManufacturer: vi.fn(),
      updateManufacturer: vi.fn(),
      deleteManufacturer: vi.fn(() => of(undefined)),
      ...overrides,
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), providePrimeNgTheme(), { provide: ApiClient, useValue: api }],
    });
    signIn();
    const fixture = TestBed.createComponent(ManufacturersPage);
    fixture.detectChanges();
    // What the page leaves for later: its dialogs and the fields of its filters.
    for (const later of await fixture.getDeferBlocks())
      await later.render(DeferBlockState.Complete);
    return { fixture, api };
  }

  type Fixture = ComponentFixture<ManufacturersPage>;
  const el = (fixture: Fixture) => fixture.nativeElement as HTMLElement;
  const names = (fixture: Fixture) =>
    [...el(fixture).querySelectorAll('tbody .c-name .name')].map((node) =>
      node.textContent?.trim(),
    );
  const dialog = () => document.querySelector<HTMLElement>('.manufacturer-dialog');

  function type(fixture: Fixture, text: string): void {
    const input = el(fixture).querySelector<HTMLInputElement>('.search input')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function fill(fixture: Fixture, id: string, text: string): void {
    const input = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function submit(fixture: Fixture): void {
    document
      .getElementById('manufacturer-form')!
      .dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();
  }

  /** Opens the row menu of a manufacturer and gives its option (the menu lives at the page's end). */
  function option(fixture: Fixture, name: string, label: string): HTMLElement {
    el(fixture).querySelector<HTMLButtonElement>(`[aria-label="Opciones: ${name}"]`)!.click();
    fixture.detectChanges();
    return [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (node) => node.textContent?.trim() === label,
    )!;
  }

  /** Opens a dialog with the given button and waits for its form to be wired. */
  async function open(fixture: Fixture, selector: string): Promise<void> {
    await wired(fixture, el(fixture).querySelector<HTMLButtonElement>(selector)!);
  }

  async function wired(fixture: Fixture, button: HTMLElement): Promise<void> {
    button.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** Presses the accept button of the confirmation that is open. */
  function accept(fixture: Fixture): void {
    fixture.detectChanges();
    const button = document.querySelector<HTMLButtonElement>('.p-confirmdialog-accept-button')!;
    button.click();
    fixture.detectChanges();
  }

  it('announces the loading until the manufacturers arrive', async () => {
    const { fixture } = await setup({ manufacturers: () => NEVER });
    expect(el(fixture).querySelector('[role="status"]')?.textContent).toContain('Cargando');
    expect(el(fixture).querySelector('.none')).toBeNull();
  });

  it('lists the manufacturers by name with how many products each supplies', async () => {
    const { fixture } = await setup();
    expect(names(fixture)).toEqual(['Acme', 'Beta']);
    const [acme, beta] = [...el(fixture).querySelectorAll('tbody tr')];
    expect(acme!.querySelector('.c-contact')?.textContent?.trim()).toBe('Lucía Peña');
    expect(acme!.querySelector('.c-email a')?.getAttribute('href')).toBe(
      'mailto:pedidos@acme.example',
    );
    expect(acme!.querySelector('.c-count')?.textContent?.trim()).toBe('2');
    expect(beta!.querySelector('.c-count')?.textContent?.trim()).toBe('0');
    expect(beta!.querySelector('.c-count a')).toBeNull();
    expect(el(fixture).querySelector('.shown')?.textContent?.trim()).toBe('2 proveedores');
  });

  it('shows each manufacturer with its avatar and nothing of its contact under the name', async () => {
    const { fixture } = await setup();
    const name = el(fixture).querySelector('tbody tr .c-name')!;
    expect(name.querySelector('app-supplier-avatar')).not.toBeNull();
    expect(name.textContent).not.toContain('Lucía Peña');
  });

  it('links each manufacturer to its purchases and its products in the stock', async () => {
    const { fixture } = await setup();
    const row = el(fixture).querySelector('tbody tr')!;
    expect(row.querySelectorAll('.c-actions button')).toHaveLength(1);
    const purchases = option(fixture, 'Acme', 'Ver compras');
    expect(purchases.getAttribute('href')).toBe(`/gestion/compras?proveedor=${ACME.id}`);
    expect(row.querySelector<HTMLAnchorElement>('.c-count a')!.getAttribute('href')).toBe(
      `/gestion/stock?proveedor=${ACME.id}`,
    );
  });

  it('searches without minding accents and offers to clear a search with no matches', async () => {
    const { fixture } = await setup();
    type(fixture, 'lucia');
    expect(names(fixture)).toEqual(['Acme']);
    expect(el(fixture).querySelector('.shown')?.textContent?.trim()).toBe('1 de 2 proveedores');

    type(fixture, 'nadie');
    expect(el(fixture).querySelector('.none')?.textContent).toContain('Ningún proveedor');
    el(fixture).querySelector<HTMLButtonElement>('.none .btn')!.click();
    fixture.detectChanges();
    expect(names(fixture)).toEqual(['Acme', 'Beta']);
  });

  it('says how to start when there are none', async () => {
    const { fixture } = await setup({ manufacturers: () => of([]) });
    expect(el(fixture).querySelector('.none')?.textContent).toContain('Nuevo proveedor');
  });

  it('shows the error when the manufacturers cannot be loaded', async () => {
    const { fixture } = await setup({
      manufacturers: () => throwError(() => new Error('sin conexión')),
    });
    expect(el(fixture).querySelector('.alert[role="alert"]')).not.toBeNull();
  });

  it('creates a manufacturer from the dialog with its colours, leaving the empty fields out', async () => {
    const created = manufacturer(3, { name: 'Casa Gómez', phone: '981 000 000' });
    const { fixture, api } = await setup({ createManufacturer: vi.fn(() => of(created)) });
    expect(dialog()).toBeNull();
    await open(fixture, 'app-add-button button');
    expect(dialog()?.textContent).toContain('Nuevo proveedor');

    fill(fixture, 'manufacturer-name', '  Casa Gómez ');
    fill(fixture, 'manufacturer-phone', '981 000 000');
    // Its initials show on the colour pair picked.
    expect(dialog()?.querySelector('app-supplier-avatar')?.textContent?.trim()).toBe('CG');
    dialog()!.querySelector<HTMLButtonElement>('[aria-label="Combinación 3"]')!.click();
    fixture.detectChanges();
    submit(fixture);

    expect(api.createManufacturer).toHaveBeenCalledWith({
      name: 'Casa Gómez',
      phone: '981 000 000',
      color: '#e8effc',
      textColor: '#1d4fb8',
    });
    expect(names(fixture)).toEqual(['Acme', 'Beta', 'Casa Gómez']);
  });

  it('does not save a manufacturer without a name', async () => {
    const { fixture, api } = await setup();
    await open(fixture, 'app-add-button button');
    submit(fixture);
    expect(api.createManufacturer).not.toHaveBeenCalled();
    expect(dialog()?.querySelector('.alert')?.textContent).toContain('El nombre');
    expect(document.getElementById('manufacturer-name')?.getAttribute('aria-invalid')).toBe('true');
  });

  it('edits a manufacturer and clears the fields that were emptied', async () => {
    const edited = { ...ACME, name: 'Acme Norte', contact: undefined };
    const { fixture, api } = await setup({ updateManufacturer: vi.fn(() => of(edited)) });
    await wired(fixture, option(fixture, 'Acme', 'Editar'));
    expect(dialog()?.textContent).toContain('Editar proveedor');
    expect((document.getElementById('manufacturer-name') as HTMLInputElement).value).toBe('Acme');

    fill(fixture, 'manufacturer-name', 'Acme Norte');
    fill(fixture, 'manufacturer-contact', '');
    submit(fixture);

    expect(api.updateManufacturer).toHaveBeenCalledWith(ACME.id, {
      name: 'Acme Norte',
      contact: null,
      phone: '600 111 222',
      email: 'pedidos@acme.example',
      taxId: 'B12345678',
      notes: null,
      color: '#ededed',
      textColor: '#2b2b2b',
    });
    expect(names(fixture)).toEqual(['Acme Norte', 'Beta']);
  });

  it('shows the error of the server in the dialog and keeps it open', async () => {
    const conflict = new HttpErrorResponse({
      status: 409,
      error: { error: { message: 'Ya existe un proveedor con ese nombre' } },
    });
    const { fixture } = await setup({ createManufacturer: () => throwError(() => conflict) });
    await open(fixture, 'app-add-button button');
    fill(fixture, 'manufacturer-name', 'Beta');
    submit(fixture);
    expect(dialog()?.querySelector('.alert')?.textContent).toContain('Ya existe un proveedor');
    expect(names(fixture)).toEqual(['Acme', 'Beta']);
  });

  it('deletes a manufacturer after confirming, saying what happens to its products', async () => {
    const { fixture, api } = await setup();
    option(fixture, 'Acme', 'Eliminar').click();
    fixture.detectChanges();
    const message = document.querySelector('.p-confirmdialog')?.textContent ?? '';
    expect(message).toContain('Sus 2 productos se quedarán sin proveedor');
    expect(message).toContain('Sus compras se conservan');
    expect(api.deleteManufacturer).not.toHaveBeenCalled();

    accept(fixture);
    expect(api.deleteManufacturer).toHaveBeenCalledWith(ACME.id);
    expect(names(fixture)).toEqual(['Beta']);
  });
});
