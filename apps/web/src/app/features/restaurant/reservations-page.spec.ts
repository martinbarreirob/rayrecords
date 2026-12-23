import { HttpErrorResponse } from '@angular/common/http';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  DEFAULT_TIME_ZONE,
  addDays,
  todayIn,
  type Availability,
  type Reservation,
} from '@rayrecords/shared';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../../core/api/api-client';
import { providePrimeNgTheme } from '../../core/theme/provide-primeng';
import { AVAILABILITY_DELAY_MS } from './reservation-dialog';
import { ZOOM_STORAGE_KEY, dayLabel } from './reservations-logic';
import { ReservationsPage } from './reservations-page';
import { SETTINGS, plan, reservation } from './restaurant-testing';

// The book is the day on screen (today): a status change of another day's reservation leaves it.
const today = todayIn(DEFAULT_TIME_ZONE);
const ana = reservation({
  id: 'a'.repeat(24),
  date: today,
  name: 'Ana',
  phone: '600111222',
  time: '21:00',
  status: 'confirmed',
  tableIds: ['t1'],
});
const luis = reservation({
  id: 'b'.repeat(24),
  date: today,
  name: 'Luis',
  time: '21:30',
  partySize: 2,
  status: 'pending',
  needs: { accessible: true, highChair: false, vip: false },
});
const old = reservation({
  id: 'c'.repeat(24),
  date: today,
  name: 'Eva',
  time: '21:00',
  status: 'cancelled',
});

const fits: Availability = {
  fits: true,
  serviceId: 'cena',
  durationMinutes: 105,
  tableIds: ['t2'],
  reason: '',
  alternatives: [],
};
const full: Availability = {
  fits: false,
  serviceId: 'cena',
  durationMinutes: 105,
  tableIds: [],
  reason: '',
  alternatives: ['21:45', '22:00'],
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('ReservationsPage', () => {
  function setup(api: Partial<Record<keyof ApiClient, unknown>> = {}, zoom: string | null = null) {
    if (zoom === null) localStorage.removeItem(ZOOM_STORAGE_KEY);
    else localStorage.setItem(ZOOM_STORAGE_KEY, zoom);
    const calls = {
      setReservationStatus: vi.fn((id: string, status: string) =>
        of({
          ...[ana, luis].find((r) => r.id === id)!,
          status: status === 'undo' ? 'confirmed' : status,
        }),
      ),
      createReservation: vi.fn((input: Partial<Reservation>) =>
        of(reservation({ ...input, id: 'd'.repeat(24) } as Partial<Reservation>)),
      ),
      availability: vi.fn(() => of(fits)),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        providePrimeNgTheme(),
        {
          provide: ApiClient,
          useValue: {
            restaurantSettings: () => of(SETTINGS),
            restaurantPlans: () => of([plan()]),
            reservations: () => of([ana, luis, old]),
            ...calls,
            ...api,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(ReservationsPage);
    return { fixture, calls };
  }

  async function settle(fixture: ComponentFixture<unknown>) {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const page = () => document.body;
  const buttons = (label: string | RegExp) =>
    [...page().querySelectorAll<HTMLButtonElement>('button')].filter((b) =>
      typeof label === 'string'
        ? b.textContent?.trim() === label
        : label.test((b.getAttribute('aria-label') ?? b.textContent ?? '').trim()),
    );
  const text = () => page().textContent ?? '';

  /** The card of a reservation on the board (the button that opens its actions). */
  const card = (name: string) =>
    [...page().querySelectorAll<HTMLButtonElement>('.card-btn')].find(
      (b) => b.querySelector('.name')?.textContent?.trim() === name,
    )!;
  const columns = () =>
    [...page().querySelectorAll('.col')].map((c) => [
      c.querySelector('h3')?.textContent?.trim(),
      [...c.querySelectorAll('.card-btn .name')].map((n) => n.textContent?.trim()),
    ]);
  /** The text of each part of an element, one space apart. */
  const parts = (el: Element) => [...el.children].map((c) => c.textContent?.trim()).join(' ');
  const zoomButton = (label: 'Alejar' | 'Acercar') =>
    page().querySelector<HTMLButtonElement>(`.zoom button[aria-label="${label}"]`)!;

  /** The dinner service, whatever the clock says. */
  async function dinner(fixture: ComponentFixture<unknown>) {
    await settle(fixture);
    buttons('Cena')[0]!.click();
    await settle(fixture);
  }

  async function openCard(fixture: ComponentFixture<unknown>, name: string) {
    card(name).click();
    await settle(fixture);
  }

  it('lays the service out in half-hour slots with compact cards, no counters', async () => {
    const { fixture } = setup();
    await dinner(fixture);
    expect(columns()).toEqual([
      ['20:00', []],
      ['20:30', []],
      ['21:00', ['Ana']],
      ['21:30', ['Luis']],
      ['22:00', []],
      ['22:30', []],
    ]);
    // Compact: party and table, the status as a circle with its name for screen readers.
    expect(card('Ana').textContent).toContain('4 pers. · Mesa 1');
    expect(card('Luis').textContent).toContain('Sin mesa');
    expect(card('Ana').querySelector('.status-dot.confirmed')).not.toBeNull();
    expect(card('Ana').querySelector('.sr-only')?.textContent).toContain('Confirmada');
    expect(card('Luis').querySelector('.status-dot.pending')).not.toBeNull();
    expect(card('Luis').textContent).not.toContain('Accesible');
    // No counts of reservations or covers on the default view.
    expect(text()).not.toMatch(/\d+ (reservas?|comensales)/);
    expect(text()).not.toContain('Eva');
    // The cancelled one shows on request.
    buttons('Canceladas')[0]!.click();
    await settle(fixture);
    expect(text()).toContain('Eva');
    expect(card('Eva').querySelector('.status-dot.cancelled')).not.toBeNull();
    fixture.destroy();
  });

  it('zooms in to full cards and out to the figures, remembering the level', async () => {
    const { fixture } = setup();
    await dinner(fixture);
    expect(page().querySelector('.board-wrap')!.getAttribute('data-zoom')).toBe('3');

    zoomButton('Acercar').click();
    await settle(fixture);
    expect(localStorage.getItem(ZOOM_STORAGE_KEY)).toBe('4');
    expect(page().querySelector('.columns.detail')).not.toBeNull();
    expect(card('Ana').textContent).toContain('600111222');
    expect(card('Ana').textContent).toContain('Confirmada');
    expect(card('Luis').textContent).toContain('Accesible');
    expect(zoomButton('Acercar').getAttribute('aria-disabled')).toBe('true');

    // Level 2: one service, the figures of each slot.
    zoomButton('Alejar').click();
    zoomButton('Alejar').click();
    await settle(fixture);
    expect(localStorage.getItem(ZOOM_STORAGE_KEY)).toBe('2');
    expect(page().querySelector('.card-btn')).toBeNull();
    const figures = [...page().querySelectorAll('.figure')].map(parts);
    expect(figures).toContain('21:00 1 reserva 4 personas 1 mesa en uso');
    expect(figures).toContain('21:30 1 reserva 2 personas 1 mesa en uso');
    expect(figures).toContain('20:00 0 reservas 0 personas 0 mesas en uso');
    expect(buttons('Cena')).toHaveLength(1);

    // Level 1: the whole day, both services, no names and no service switch.
    zoomButton('Alejar').click();
    await settle(fixture);
    expect([...page().querySelectorAll('.day-block h2')].map((h) => h.textContent?.trim())).toEqual(
      ['Comida', 'Cena'],
    );
    expect(text()).not.toContain('Ana');
    expect(buttons('Cena')).toHaveLength(0);
    expect(zoomButton('Alejar').getAttribute('aria-disabled')).toBe('true');
    const slot = buttons(/^Cena 21:00: 1 reserva, 4 personas, 1 mesa ocupadas/)[0]!;
    expect(parts(slot)).toBe('21:00 1 4 pers. · 1 mesa');

    // A slot of the figures opens its service with the cards.
    slot.click();
    await settle(fixture);
    expect(localStorage.getItem(ZOOM_STORAGE_KEY)).toBe('3');
    expect(card('Ana')).toBeTruthy();
    fixture.destroy();
  });

  it('starts at the remembered level and zooms with − and + on the board', async () => {
    const { fixture } = setup({}, '1');
    await settle(fixture);
    expect(page().querySelectorAll('.day-block')).toHaveLength(2);
    const board = page().querySelector<HTMLElement>('.board-wrap')!;
    board.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }));
    await settle(fixture);
    expect(board.getAttribute('data-zoom')).toBe('2');
    board.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }));
    await settle(fixture);
    expect(board.getAttribute('data-zoom')).toBe('3');
    board.dispatchEvent(new KeyboardEvent('keydown', { key: '-', bubbles: true }));
    await settle(fixture);
    expect(board.getAttribute('data-zoom')).toBe('2');
    // Not with a modifier (the browser's own zoom).
    board.dispatchEvent(new KeyboardEvent('keydown', { key: '-', ctrlKey: true, bubbles: true }));
    await settle(fixture);
    expect(board.getAttribute('data-zoom')).toBe('2');
    expect(localStorage.getItem(ZOOM_STORAGE_KEY)).toBe('2');
    fixture.destroy();
  });

  it('a card opens its actions and Escape closes them', async () => {
    const { fixture } = setup();
    await dinner(fixture);
    expect(buttons(/^Sentar: Ana$/)).toHaveLength(0);
    await openCard(fixture, 'Ana');
    expect(card('Ana').getAttribute('aria-expanded')).toBe('true');
    expect(buttons(/^Sentar: Ana$/)).toHaveLength(1);
    expect(buttons(/^No vino: Ana$/)).toHaveLength(1);
    expect(buttons(/^Editar: Ana$/)).toHaveLength(1);
    // Another card takes over.
    await openCard(fixture, 'Luis');
    expect(buttons(/^Sentar: Ana$/)).toHaveLength(0);
    expect(buttons(/^Confirmar: Luis$/)).toHaveLength(1);
    page()
      .querySelector('.panel')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle(fixture);
    expect(page().querySelector('.panel')).toBeNull();
    expect(document.activeElement).toBe(card('Luis'));
    // «Editar» opens the dialog on the reservation.
    await openCard(fixture, 'Ana');
    buttons(/^Editar: Ana$/)[0]!.click();
    await settle(fixture);
    expect(text()).toContain('Editar reserva');
    expect(page().querySelector<HTMLInputElement>('[name="name"]')!.value).toBe('Ana');
    fixture.destroy();
  });

  it('«Añadir» in a slot creates a reservation at that time', async () => {
    const { fixture, calls } = setup();
    await dinner(fixture);
    buttons(/^Añadir reserva a las 22:30$/)[0]!.click();
    await settle(fixture);
    const name = page().querySelector<HTMLInputElement>('[name="name"]')!;
    name.value = 'Irene';
    name.dispatchEvent(new Event('input'));
    await settle(fixture);
    buttons('Crear reserva')[0]!.click();
    await settle(fixture);
    expect(calls.createReservation).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Irene', time: '22:30' }),
    );
    fixture.destroy();
  });

  it('seats a confirmed reservation and says so', async () => {
    const { fixture, calls } = setup();
    await dinner(fixture);
    await openCard(fixture, 'Ana');
    buttons(/^Sentar: Ana$/)[0]!.click();
    await settle(fixture);
    expect(calls.setReservationStatus).toHaveBeenCalledWith(ana.id, 'seated');
    expect(text()).toContain('Ana: sentados.');
    // Now seated: its action is «Terminar».
    expect(buttons(/^Terminar: Ana$/)).toHaveLength(1);
    fixture.destroy();
  });

  it('shows the warning of an undo that comes back without its table', async () => {
    const warned = {
      ...ana,
      status: 'confirmed' as const,
      tableIds: [],
      warning: 'Vuelve sin mesa: la mesa 1 está ocupada por Luis (21:30, 2)',
    };
    const { fixture } = setup({
      reservations: () =>
        of([
          {
            ...ana,
            status: 'no_show',
            previousStatus: 'confirmed',
            statusChangedAt: new Date().toISOString(),
          },
        ]),
      setReservationStatus: () => of(warned),
    });
    await dinner(fixture);
    // A no-show stays on the board, muted, with its status circle.
    expect(card('Ana').querySelector('.status-dot.no_show')).not.toBeNull();
    await openCard(fixture, 'Ana');
    buttons(/^Deshacer \(volver a confirmada\): Ana$/)[0]!.click();
    await settle(fixture);
    expect(text()).toContain('Vuelve sin mesa: la mesa 1 está ocupada por Luis (21:30, 2)');
    expect(text()).toContain('Sin mesa');
    fixture.destroy();
  });

  it('explains a refused status change', async () => {
    const error = new HttpErrorResponse({
      status: 409,
      error: {
        error: {
          code: 'invalid_transition',
          message: 'Una reserva pendiente no puede pasar a sentada',
        },
      },
    });
    const { fixture } = setup({ setReservationStatus: () => throwError(() => error) });
    await dinner(fixture);
    await openCard(fixture, 'Luis');
    buttons(/^Confirmar: Luis$/)[0]!.click();
    await settle(fixture);
    expect(text()).toContain('Una reserva pendiente no puede pasar a sentada');
    fixture.destroy();
  });

  it('creates a reservation checking the availability live', async () => {
    const availability = vi.fn((query: { partySize: number }) =>
      of(query.partySize > 6 ? full : fits),
    );
    const { fixture, calls } = setup({ availability });
    await dinner(fixture);
    buttons(/^Nueva reserva/)[0]!.click();
    await settle(fixture);
    const field = (name: string) => page().querySelector<HTMLInputElement>(`[name="${name}"]`)!;
    const type = (name: string, value: string) => {
      field(name).value = value;
      field(name).dispatchEvent(new Event('input'));
    };
    type('name', 'Marta');
    type('partySize', '4');
    await settle(fixture);
    await wait(AVAILABILITY_DELAY_MS + 50);
    await settle(fixture);
    expect(text()).toContain('Hay sitio (mesa 2)');

    type('partySize', '8');
    await settle(fixture);
    await wait(AVAILABILITY_DELAY_MS + 50);
    await settle(fixture);
    expect(availability).toHaveBeenLastCalledWith(expect.objectContaining({ partySize: 8 }));
    expect(text()).toContain('No cabe: prueba a las 21:45 y 22:00');
    // An alternative takes that time.
    buttons('22:00')[0]!.click();
    await settle(fixture);

    type('partySize', '4');
    await settle(fixture);
    buttons('Crear reserva')[0]!.click();
    await settle(fixture);
    expect(calls.createReservation).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Marta',
        partySize: 4,
        time: '22:00',
        status: 'confirmed',
        source: 'phone',
      }),
    );
    expect(text()).toContain('Reserva de Marta creada.');
    fixture.destroy();
  });

  it('searches every day once two letters are typed', async () => {
    // Far from today, whenever this runs: a near day would read «Hoy», «Mañana» or «Ayer».
    const date = addDays(today, 30);
    const reservations = vi.fn((query: { q?: string; date?: string }) =>
      of(query.q ? [reservation({ name: 'Ana Gil', date, time: '14:00' })] : [ana, luis]),
    );
    const { fixture } = setup({ reservations });
    await settle(fixture);
    const search = page().querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'gil';
    search.dispatchEvent(new Event('input'));
    await settle(fixture);
    await wait(350);
    await settle(fixture);
    expect(reservations).toHaveBeenLastCalledWith({ q: 'gil' });
    expect(text()).toContain('Ana Gil');
    expect(text()).toContain(`${dayLabel(date, today)} · 14:00`);
    fixture.destroy();
  });
});
