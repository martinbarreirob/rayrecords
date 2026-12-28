import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Subject, of } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';
import { BusinessStore } from '../../../core/business/business.store';
import { PRINT_SETTINGS_KEY, PrintSettingsStore } from '../../../core/print/print-settings';
import { providePrimeNgTheme } from '../../../core/theme/provide-primeng';
import { QUERIES } from '../../../core/ui/breakpoints';
import { TicketFormatPage } from './ticket-format-page';

const LOGO = 'data:image/png;base64,iVBORw0KGgo=';

describe('TicketFormatPage', () => {
  beforeEach(() => localStorage.clear());

  const empty = {
    logo: '',
    name: '',
    address: '',
    taxId: '',
    footer: '',
    giftDays: 15,
    giftNote: '',
    voucherDays: 180,
    voucherNote: '',
  };
  const saveBusiness = vi.fn((business: typeof empty) => of(business));

  function setup(saved?: { shop: typeof empty; width: 58 | 80 }) {
    saveBusiness.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        providePrimeNgTheme(),
        {
          provide: ApiClient,
          useValue: { business: () => of(saved?.shop ?? empty), saveBusiness },
        },
      ],
    });
    TestBed.inject(BusinessStore).reset();
    if (saved) TestBed.inject(PrintSettingsStore).save({ width: saved.width, text: 'bold' });
    const fixture = TestBed.createComponent(TicketFormatPage);
    fixture.detectChanges();
    fixture.detectChanges();
    return { fixture };
  }

  const page = (fixture: ComponentFixture<TicketFormatPage>) =>
    fixture.nativeElement as HTMLElement;
  const field = (fixture: ComponentFixture<TicketFormatPage>, name: string) =>
    page(fixture).querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `input[name="${name}"], textarea[name="${name}"]`,
    )!;
  const button = (fixture: ComponentFixture<TicketFormatPage>, label: string) =>
    [...page(fixture).querySelectorAll<HTMLButtonElement>('button')].find(
      (node) => node.textContent?.trim() === label,
    )!;
  const previewDoc = (fixture: ComponentFixture<TicketFormatPage>) =>
    page(fixture).querySelector<HTMLIFrameElement>('iframe')!.srcdoc;

  async function open(fixture: ComponentFixture<TicketFormatPage>, label: string) {
    button(fixture, label).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function type(fixture: ComponentFixture<TicketFormatPage>, name: string, value: string) {
    const input = field(fixture, name);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  const shop = {
    logo: LOGO,
    name: 'Tienda Ray',
    address: 'Calle 1',
    taxId: 'B1',
    footer: 'Hasta pronto',
    giftDays: 15,
    giftNote: '',
    voucherDays: 180,
    voucherNote: '',
  };

  it('says it is the ticket format under a breadcrumb back to the tickets, with no buttons', () => {
    const { fixture } = setup();
    expect(page(fixture).querySelector('h1')?.textContent).toContain('Formato de ticket');
    const crumb = page(fixture).querySelector<HTMLAnchorElement>('.crumb a');
    expect(crumb?.textContent?.trim()).toBe('Tickets');
    expect(crumb?.getAttribute('href')).toBe('/gestion/tickets');
    expect(button(fixture, 'Guardar')).toBeUndefined();
  });

  it('starts from what is saved: title, address, tax id, footer, logo and roll', async () => {
    const { fixture } = setup({ shop, width: 58 });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(field(fixture, 'name').value).toBe('Tienda Ray');
    expect(field(fixture, 'address').value).toBe('Calle 1');
    expect(field(fixture, 'taxId').value).toBe('B1');
    expect(field(fixture, 'footer').value).toBe('Hasta pronto');
    expect(page(fixture).querySelector('.logo-thumb')).not.toBeNull();
    await open(fixture, 'Impresión');
    expect(button(fixture, '58 mm').getAttribute('aria-pressed')).toBe('true');
  });

  it('on a phone has the sections in one row and the receipt in a sheet', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((media: string) => ({
      matches: media === QUERIES.phone,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    try {
      const { fixture } = setup();
      expect(page(fixture).querySelector('app-side-menu')).toBeNull();
      expect(page(fixture).querySelector('aside.preview')).toBeNull();
      const sheet = page(fixture).querySelector('app-bottom-sheet .sheet')!;
      expect(sheet.classList).toContain('is-closed');

      await open(fixture, 'Regalo');
      expect(field(fixture, 'giftDays')).not.toBeNull();
      await open(fixture, 'Vista previa');
      expect(sheet.classList).toContain('is-expanded');
      expect(previewDoc(fixture)).toContain('RG-7K3Q9X');
    } finally {
      window.matchMedia = original;
    }
  });

  it('organises the fields in a menu, with the gift receipt and the voucher apart', async () => {
    const { fixture } = setup();
    const entries = [...page(fixture).querySelectorAll('app-side-menu button')].map((node) =>
      node.textContent?.trim(),
    );
    expect(entries).toEqual(['Datos del negocio', 'Impresión', 'Ticket regalo', 'Vale']);
    // A rule apart, with no section titles: the screen already says it is the ticket format.
    expect(page(fixture).querySelector('app-side-menu hr')).not.toBeNull();
    expect(page(fixture).querySelector('app-side-menu')?.textContent).not.toContain(
      'Regalo y vale',
    );

    await open(fixture, 'Ticket regalo');
    expect(field(fixture, 'giftDays')).not.toBeNull();
    expect(field(fixture, 'name')).toBeNull();
    await open(fixture, 'Vale');
    expect(field(fixture, 'voucherDays')).not.toBeNull();
  });

  it('shows the settings straight away: no section title, and no preview heading', async () => {
    const { fixture } = setup();
    expect(page(fixture).querySelector('form h2')).toBeNull();
    expect(page(fixture).querySelector('form')?.getAttribute('aria-label')).toBe(
      'Datos del negocio',
    );
    await open(fixture, 'Impresión');
    expect(page(fixture).querySelector('form h2')).toBeNull();
    expect(page(fixture).querySelector('form')?.getAttribute('aria-label')).toBe('Impresión');
    expect(page(fixture).querySelector('.preview')?.textContent).not.toContain('Vista previa');
    expect(page(fixture).querySelector('.preview .segmented')).not.toBeNull();
  });

  it('labels every text field with a float label after it, raised over an example', async () => {
    const { fixture } = setup();
    const check = () => {
      const controls = [...page(fixture).querySelectorAll('form .input, form .textarea')];
      expect(controls.length).toBeGreaterThan(0);
      for (const control of controls) {
        expect(control.parentElement?.classList).toContain('float-field');
        // A real example as placeholder keeps the label on the top edge from the start.
        expect(control.getAttribute('placeholder')?.trim()).not.toBe('');
        expect(control.nextElementSibling?.classList).toContain('float-label');
      }
    };
    check();
    await open(fixture, 'Ticket regalo');
    check();
    await open(fixture, 'Vale');
    check();
  });

  it('asks for title, tax id, address and footer in that order, the last two in several lines', () => {
    const { fixture } = setup();
    const names = [...page(fixture).querySelectorAll('form input[name], form textarea[name]')].map(
      (node) => node.getAttribute('name'),
    );
    expect(names).toEqual(['name', 'taxId', 'address', 'footer']);
    expect(field(fixture, 'address').tagName).toBe('TEXTAREA');
    expect(field(fixture, 'footer').tagName).toBe('TEXTAREA');
  });

  it('prints the Markdown of the address, the footer and the notes', async () => {
    const { fixture } = setup();
    await fixture.whenStable();
    type(fixture, 'address', 'Calle 1\n28013 Madrid');
    type(fixture, 'footer', '**Gracias**\n\n- Cambios en 15 días');
    expect(previewDoc(fixture)).toContain('Calle 1<br>28013 Madrid');
    expect(previewDoc(fixture)).toContain('<strong>Gracias</strong>');
    expect(previewDoc(fixture)).toContain('• Cambios en 15 días');

    await open(fixture, 'Ticket regalo');
    type(fixture, 'giftNote', 'Solo *cambios*');
    expect(previewDoc(fixture)).toContain('Solo <em>cambios</em>');
    await open(fixture, 'Vale');
    type(fixture, 'voucherNote', '# No canjeable');
    expect(previewDoc(fixture)).toContain('<p class="md-h">No canjeable</p>');
  });

  it('sets the voucher validity in days', async () => {
    const { fixture } = setup();
    await open(fixture, 'Vale');
    expect(field(fixture, 'voucherDays').value).toBe('180');
    type(fixture, 'voucherDays', '9999');
    await vi.waitFor(() =>
      expect(saveBusiness).toHaveBeenLastCalledWith(expect.objectContaining({ voucherDays: 1825 })),
    );
  });

  it('switches the preview to the copy of the section picked', async () => {
    const { fixture } = setup();
    const pressed = () =>
      page(fixture).querySelector('.preview [aria-pressed="true"]')?.textContent?.trim();
    expect(pressed()).toBe('Cliente');
    await open(fixture, 'Ticket regalo');
    expect(pressed()).toBe('Regalo');
    expect(previewDoc(fixture)).toContain('RG-7K3Q9X');
    await open(fixture, 'Vale');
    expect(pressed()).toBe('Vale');
    expect(previewDoc(fixture)).toContain('VL-4M8T2Q');
  });

  it('shows a preview of the receipt that follows what is typed', async () => {
    const { fixture } = setup();
    await fixture.whenStable();
    type(fixture, 'name', 'Mi tienda');
    type(fixture, 'footer', 'Vuelva pronto');
    expect(previewDoc(fixture)).toContain('<h1>Mi tienda</h1>');
    expect(previewDoc(fixture)).toContain('Vuelva pronto');
  });

  it('previews the text option chosen, bold by default', async () => {
    const { fixture } = setup();
    await open(fixture, 'Impresión');
    expect(button(fixture, 'Negrita').getAttribute('aria-pressed')).toBe('true');
    expect(previewDoc(fixture)).toContain('font: bold 12px');

    button(fixture, 'Más grande').click();
    fixture.detectChanges();
    expect(button(fixture, 'Más grande').getAttribute('aria-pressed')).toBe('true');
    expect(previewDoc(fixture)).toContain('font: 13px');
  });

  it('saves the business by itself a moment after the last change', async () => {
    const { fixture } = setup();
    await fixture.whenStable();
    expect(page(fixture).querySelector('form p[role="status"]')?.textContent).toContain(
      'Se guarda automáticamente en tu cuenta',
    );
    type(fixture, 'name', 'Mi');
    type(fixture, 'name', 'Mi tienda');
    expect(saveBusiness).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(saveBusiness).toHaveBeenCalledTimes(1));
    expect(saveBusiness).toHaveBeenCalledWith(expect.objectContaining({ name: 'Mi tienda' }));
    fixture.detectChanges();
    expect(page(fixture).querySelector('form p[role="status"]')?.textContent).toContain('Guardado');
  });

  it('saves the gift and voucher defaults by themselves too', async () => {
    const { fixture } = setup();
    await open(fixture, 'Ticket regalo');
    type(fixture, 'giftDays', '30');
    await open(fixture, 'Vale');
    type(fixture, 'voucherDays', '90');
    await vi.waitFor(() => expect(saveBusiness).toHaveBeenCalled());
    expect(saveBusiness).toHaveBeenLastCalledWith(
      expect.objectContaining({ giftDays: 30, voucherDays: 90 }),
    );
  });

  it('does not save an emptied days box: it is on its way to another number', async () => {
    const { fixture } = setup();
    await open(fixture, 'Ticket regalo');
    type(fixture, 'giftDays', '');
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(saveBusiness).not.toHaveBeenCalled();
    type(fixture, 'giftDays', '30');
    await vi.waitFor(() =>
      expect(saveBusiness).toHaveBeenCalledWith(expect.objectContaining({ giftDays: 30 })),
    );
  });

  it('sends one save at a time, so an older draft never lands after a newer one', async () => {
    const { fixture } = setup();
    const first = new Subject<typeof empty>();
    saveBusiness.mockImplementationOnce(() => first);
    await fixture.whenStable();
    type(fixture, 'name', 'Uno');
    await vi.waitFor(() => expect(saveBusiness).toHaveBeenCalledTimes(1));
    type(fixture, 'name', 'Dos');
    await new Promise((resolve) => setTimeout(resolve, 700));
    // The first is still on its way: the second waits for it.
    expect(saveBusiness).toHaveBeenCalledTimes(1);
    first.next({ ...empty, name: 'Uno' });
    first.complete();
    await vi.waitFor(() => expect(saveBusiness).toHaveBeenCalledTimes(2));
    expect(saveBusiness).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Dos' }));
  });

  it('keeps the roll and the text in the browser at once', async () => {
    const { fixture } = setup();
    await open(fixture, 'Impresión');
    expect(page(fixture).querySelector('form p[role="status"]')?.textContent).toContain(
      'en este equipo',
    );
    button(fixture, '58 mm').click();
    button(fixture, 'Consolas').click();
    fixture.detectChanges();
    expect(JSON.parse(localStorage.getItem(PRINT_SETTINGS_KEY)!)).toEqual({
      width: 58,
      text: 'consolas',
    });
    expect(saveBusiness).not.toHaveBeenCalled();
  });

  it('sends a change not saved yet when the screen is left', async () => {
    const { fixture } = setup();
    await fixture.whenStable();
    type(fixture, 'name', 'Al salir');
    fixture.destroy();
    expect(saveBusiness).toHaveBeenCalledWith(expect.objectContaining({ name: 'Al salir' }));
  });

  it('boxes the logo with its buttons, and says when there is none', async () => {
    const { fixture } = setup();
    const box = page(fixture).querySelector<HTMLElement>('.logo-field')!;
    expect(box.querySelector('.logo-label')?.textContent?.trim()).toBe('Logo');
    expect(box.querySelector('.logo-empty')?.textContent).toContain('Sin logo');
    expect(box.querySelector('.logo-actions')?.textContent).toContain('Elegir logo');
  });

  it('removes the logo', async () => {
    const { fixture } = setup({ shop, width: 80 });
    await fixture.whenStable();
    fixture.detectChanges();
    button(fixture, 'Quitar logo').click();
    fixture.detectChanges();
    expect(page(fixture).querySelector('.logo-thumb')).toBeNull();
    expect(previewDoc(fixture)).not.toContain('<img');
  });
});
