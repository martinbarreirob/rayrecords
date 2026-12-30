import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  type ServiceId,
  type UserRole,
  expandSections,
  servicesOf,
  type SectionId,
} from '@rayrecords/shared';
import { of } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { PaletteService } from '../../core/palette/palette.service';
import { PaletteDialog } from './palette-dialog';

/*
 * The palette only offers what the user may use (spec section 11): commands of services they lack
 * are not listed, admins get the administration commands, and nothing of a missing service is
 * requested from the API (it would answer 403 and the interceptor would show a refusal toast).
 */
describe('PaletteDialog and services (tester)', () => {
  let fixture: ComponentFixture<PaletteDialog>;
  let api: Record<string, ReturnType<typeof vi.fn>>;

  async function setup(access: (ServiceId | SectionId)[], role: UserRole = 'user') {
    api = {
      lists: vi.fn(() => of([])),
      noteBoard: vi.fn(() => of({ cards: [], groups: [] })),
      items: vi.fn(() => of([])),
      transactions: vi.fn(() => of({ items: [], total: 0 })),
      products: vi.fn(() => of([])),
      tickets: vi.fn(() => of([])),
      listsLayout: vi.fn(() => of({ tiles: [] })),
    };
    await TestBed.configureTestingModule({
      imports: [PaletteDialog],
      providers: [provideRouter([]), { provide: ApiClient, useValue: api }],
    }).compileComponents();
    TestBed.inject(AuthStore).user.set({
      id: 'u'.repeat(24),
      username: 'luis',
      theme: 'system',
      contrast: false,
      role,
      services: servicesOf(expandSections(access)),
      sections: expandSections(access),
      mustChangePassword: false,
    });
    fixture = TestBed.createComponent(PaletteDialog);
    await fixture.whenStable();
    TestBed.inject(PaletteService).show();
    await fixture.whenStable();
  }

  afterEach(() => {
    document.body.replaceChildren();
  });

  async function type(text: string) {
    const input = (fixture.nativeElement as HTMLElement).querySelector('input')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    // The rows show once the server search (debounced) has answered.
    await new Promise((resolve) => setTimeout(resolve, 350));
    await fixture.whenStable();
  }

  /** Row labels carry the hint after them ("Ir a Dashboard · negocio"). */
  const labels = () =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('.row .label')].map(
      (node) => node.textContent?.trim() ?? '',
    );
  const offered = (text: string) => labels().some((label) => label.startsWith(text));

  it('a user with personal is offered every personal shortcut, and nothing of the restaurant', async () => {
    await setup(['personal']);
    expect(offered('Ir a Notas')).toBe(true);
    expect(offered('Ir a Listas')).toBe(true);
    expect(offered('Ir a Gastos')).toBe(true);
    await type('reserva');
    expect(offered('Nueva reserva')).toBe(false);
  });

  it('a management user is not offered the personal shortcuts nor the restaurant', async () => {
    await setup(['management']);
    expect(offered('Ir a Notas')).toBe(false);
    expect(offered('Ir a Gastos')).toBe(false);
    await type('reserva');
    expect(offered('Nueva reserva')).toBe(false);
    expect(offered('Ir a Reservas')).toBe(false);
  });

  it('a restaurant user is offered its sections and a new reservation', async () => {
    await setup(['restaurant']);
    await type('reserva');
    expect(offered('Nueva reserva')).toBe(true);
    expect(offered('Ir a Reservas')).toBe(true);
  });

  it('a user without management is not offered its sections or the stock', async () => {
    await setup(['personal', 'restaurant']);
    await type('dashboard');
    expect(offered('Ir a Dashboard')).toBe(false);
    await type('stock');
    expect(offered('Buscar en el stock')).toBe(false);
    expect(offered('Ir a Stock')).toBe(false);
  });

  it('an admin is offered «Ir a Usuarios» and «Ir a Actividad»', async () => {
    await setup(['personal', 'management', 'restaurant'], 'admin');
    await type('usuarios');
    expect(offered('Ir a Usuarios')).toBe(true);
    await type('actividad');
    expect(offered('Ir a Actividad')).toBe(true);
  });

  it('a non-admin is never offered the administration commands', async () => {
    await setup(['personal', 'management', 'restaurant']);
    await type('usuarios');
    expect(offered('Ir a Usuarios')).toBe(false);
    await type('actividad');
    expect(offered('Ir a Actividad')).toBe(false);
  });

  const chips = () =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('.filters .chip')].map(
      (node) => node.textContent?.trim() ?? '',
    );
  const pressed = () =>
    (fixture.nativeElement as HTMLElement)
      .querySelector('.filters .chip[aria-pressed="true"]')
      ?.textContent?.trim();
  const tab = async (shiftKey = false) => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true }));
    await fixture.whenStable();
  };

  it('with sections alone asks for nothing the server would refuse', async () => {
    await setup(['personal.expenses', 'management.sales']);
    await type('cafe');
    for (const call of ['lists', 'noteBoard', 'products', 'tickets', 'listsLayout']) {
      expect(api[call], call).not.toHaveBeenCalled();
    }
    expect(api['transactions']).toHaveBeenCalled();
  });

  it('without the lists, what is written is a note as it is typed', async () => {
    await setup(['personal.notes']);
    await type('/compra: leche');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.destination')?.textContent).toContain('Nota suelta');
    expect(el.querySelector('.title')?.textContent).toContain('compra: leche');
    expect(api['lists']).not.toHaveBeenCalled();
  });

  it('without the notes, a capture must name a list', async () => {
    await setup(['personal.lists']);
    await type('/una idea suelta');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.destination')?.textContent).toContain('Falta la lista');
    expect(el.querySelector<HTMLButtonElement>('.send button')?.disabled).toBe(true);
    expect(api['noteBoard']).not.toHaveBeenCalled();
  });

  it('the chips follow the services', async () => {
    await setup(['personal', 'management', 'restaurant']);
    expect(chips()).toEqual([
      'Todo',
      'Listas',
      'Notas',
      'Gastos',
      'Gestión',
      'Restauración',
      'Comandos',
    ]);
  });

  it('a personal user gets Listas, Notas and Gastos, but neither Gestión nor Restauración', async () => {
    await setup(['personal']);
    expect(chips()).toEqual(['Todo', 'Listas', 'Notas', 'Gastos', 'Comandos']);
  });

  it('a management user gets «Gestión» and no personal chips', async () => {
    await setup(['management']);
    expect(chips()).toEqual(['Todo', 'Gestión', 'Comandos']);
  });

  it('a restaurant user finds its commands under «Restauración», not «Gestión»', async () => {
    await setup(['restaurant']);
    expect(chips()).toEqual(['Todo', 'Restauración', 'Comandos']);

    // Tab walks only the chips shown.
    await tab();
    expect(pressed()).toBe('Restauración');
    expect(labels().length).toBeGreaterThan(0);
    expect(offered('Nueva reserva')).toBe(true);
    expect(offered('Ir a Reservas')).toBe(true);
    expect(offered('Cambiar tema')).toBe(false);
    await tab();
    expect(pressed()).toBe('Comandos');
    await tab();
    expect(pressed()).toBe('Todo');
    await tab(true);
    expect(pressed()).toBe('Comandos');
  });

  it('with management and restaurant, «Gestión» keeps only the management commands', async () => {
    await setup(['management', 'restaurant']);
    const chip = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
        '.filters .chip',
      ),
    ].find((node) => node.textContent?.trim() === 'Gestión')!;
    chip.click();
    await fixture.whenStable();
    expect(offered('Nuevo producto')).toBe(true);
    expect(offered('Nueva reserva')).toBe(false);
    expect(offered('Ir a Reservas')).toBe(false);
  });

  it('a user without personal never asks the API for lists (it would answer 403)', async () => {
    await setup(['management']);
    expect(api['lists']).not.toHaveBeenCalled();
    expect(api['noteBoard']).not.toHaveBeenCalled();
  });

  it('a user without personal is not offered «Capturar: …» for a search with no results', async () => {
    await setup(['management']);
    await type('zzzz qqqq');
    expect(offered('Capturar:')).toBe(false);
  });
});
