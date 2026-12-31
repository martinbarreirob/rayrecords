import { gone, modal, modalSave } from '../../core/ui/modal.testing';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  DEFAULT_APPOINTMENT_SETTINGS,
  DEFAULT_TIME_ZONE,
  todayIn,
  type Appointment,
  setDays,
  type AppointmentSettings,
  type AppointmentSettingsState,
  type BookingPage,
  type CloseDays as CloseDaysInput,
} from '@rayrecords/shared';
import { Subject, of, throwError } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { signIn } from '../../core/auth/sign-in.testing';
import { weekDays } from './agenda-logic';
import { AgendaPage } from './agenda-page';
import { AppointmentDialog } from './appointment-dialog';
import { CloseDays } from './close-days';
import { DayHours } from './day-hours';
import { PHONE_QUERY } from '../../core/ui/viewport';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { PublicPagePage } from './public-page-page';
import { ServicesPage } from './services-page';
import { WeekHours } from './week-hours';

const today = todayIn(DEFAULT_TIME_ZONE);
const corte = {
  id: 'corte',
  name: 'Corte',
  minutes: 30,
  priceCents: 1200,
  fromPrice: false,
  online: true,
  color: 'violet' as const,
};
const settings: AppointmentSettingsState = {
  ...DEFAULT_APPOINTMENT_SETTINGS,
  services: [corte],
  // Open every day, so no test depends on the one it runs on.
  week: Array.from({ length: 7 }, () => [{ start: '09:00', end: '21:00' }]),
  scheduled: true,
  version: 1,
};
const refusal = (code: string, message = '') =>
  new HttpErrorResponse({ status: 409, error: { error: { code, message } } });
/** The API of the settings: keeps what is saved, part by part. */
const settingsApi = (from = settings) => {
  let stored = from;
  return {
    products: () => of([]),
    appointmentSettings: () => of(stored),
    saveAppointmentSettings: vi.fn((parts: Partial<AppointmentSettings>, version: number) => {
      if (version !== stored.version) return throwError(() => refusal('settings_changed'));
      const scheduled = stored.scheduled || !!parts.week;
      stored = { ...stored, ...parts, scheduled, version: version + 1 };
      return of(stored);
    }),
    closeDays: vi.fn((days: CloseDaysInput) => {
      const exceptions = setDays(stored.exceptions, days);
      stored = { ...stored, exceptions, version: stored.version + 1 };
      return of({ settings: stored, cancelled: days.cancel ? [cita] : [] });
    }),
  };
};
const cita: Appointment = {
  id: 'a'.repeat(24),
  kind: 'appointment',
  staffId: 'main',
  date: today,
  time: '11:00',
  minutes: 30,
  serviceId: 'corte',
  serviceName: 'Corte',
  priceCents: 1200,
  name: 'Iria',
  email: 'iria@example.com',
  status: 'confirmed',
  source: 'online',
  emailFailed: true,
  createdAt: `${today}T08:00:00.000Z`,
  updatedAt: `${today}T08:00:00.000Z`,
};

const buttonIn = (root: ParentNode, text: string) => {
  const found = [...root.querySelectorAll('button')].find((b) =>
    b.textContent?.trim().startsWith(text),
  );
  if (!found) throw new Error(`No button «${text}»`);
  return found;
};
const type = (field: HTMLInputElement, value: string, event = 'input') => {
  field.value = value;
  field.dispatchEvent(new Event(event));
};
const configure = (api: object) => {
  TestBed.configureTestingModule({
    // The store is of each screen; the dialogs tested on their own have it here.
    providers: [provideRouter([]), { provide: ApiClient, useValue: api }, AppointmentSettingsStore],
  });
  signIn();
};

describe('AgendaPage', () => {
  it('draws the appointments, flags a failed email and hides the cancelled ones', async () => {
    const cancelled = { ...cita, id: 'b'.repeat(24), name: 'Hugo', status: 'cancelled' as const };
    configure({
      ...settingsApi(),
      appointments: () => of([cita, cancelled]),
    });
    const fixture = TestBed.createComponent(AgendaPage);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect([...root.querySelectorAll('.item .name')].map((n) => n.textContent)).toEqual(['Iria']);
    expect(root.querySelector('.item app-icon')?.getAttribute('title')).toContain('email');
    // With the colour of its service.
    expect(root.querySelector('.item')?.classList).toContain('hue-violet');
    buttonIn(root, 'Canceladas (1)').click();
    await fixture.whenStable();
    expect(root.querySelectorAll('.item')).toHaveLength(2);
    fixture.destroy();
  });

  it('the first time asks when it opens, and saves the week', async () => {
    const api = settingsApi({ ...settings, scheduled: false });
    configure({ ...api, appointments: () => of([]) });
    const fixture = TestBed.createComponent(AgendaPage);
    await fixture.whenStable();
    expect(document.body.textContent).toContain('¿Cuándo trabajas?');
    buttonIn(document, 'Empezar').click();
    await fixture.whenStable();
    expect(api.saveAppointmentSettings).toHaveBeenCalledWith({ week: settings.week }, 1);
    fixture.destroy();
  });

  it('heads each day with its name and a gear that opens its hours', async () => {
    configure({ ...settingsApi(), appointments: () => of([]) });
    const fixture = TestBed.createComponent(AgendaPage);
    await fixture.whenStable();
    const heads = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.head')];
    expect(heads).toHaveLength(7);
    for (const head of heads) expect(head.textContent?.trim()).toMatch(/^\p{Lu}\p{L}{2} \d{1,2}$/u);
    const gear = heads[2]!.querySelector<HTMLElement>('app-dropdown button')!;
    expect(gear.getAttribute('aria-label')).toContain('Horas para citas online del');
    gear.click();
    await fixture.whenStable();
    expect(document.querySelector('app-day-hours')?.textContent).toContain(
      'Horas disponibles para citas online',
    );
    fixture.destroy();
  });

  it('on a phone the day opens with its name and its appointments, and «Abierto» as a row', async () => {
    vi.stubGlobal('matchMedia', (media: string) => ({ matches: media === PHONE_QUERY }));
    try {
      configure({ ...settingsApi(), appointments: () => of([cita]) });
      const fixture = TestBed.createComponent(AgendaPage);
      await fixture.whenStable();
      const root = fixture.nativeElement as HTMLElement;
      const walkIn = [...root.querySelectorAll('button')].filter((b) =>
        b.textContent?.includes('Ocupar'),
      );
      expect(walkIn).toHaveLength(1);
      root.querySelector<HTMLElement>('.day-button')!.click();
      await fixture.whenStable();
      const bar = document.querySelector('.sheet-bar')!;
      expect(bar.querySelector('h2')?.textContent).toBeTruthy();
      expect(bar.querySelector('p')?.textContent).toMatch(/cita/);
      expect(bar.querySelector('[aria-label="Cerrar"]')).not.toBeNull();
      const hours = document.querySelector('app-day-hours')!;
      expect(hours.querySelector('h2')).toBeNull();
      expect(hours.querySelector('.line')?.textContent?.trim()).toBe('Abierto');
      expect(hours.querySelector('.line input[role=switch]')).not.toBeNull();
      fixture.destroy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('asks for the time of a new appointment, filled in with the one pressed', async () => {
    const createAppointment = vi.fn((_: object) => of(cita));
    configure({ ...settingsApi(), appointments: () => of([]), createAppointment });
    const fixture = TestBed.createComponent(AgendaPage);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const column = root.querySelector<HTMLElement>('.column')!;
    // From 09:00 to 21:00 in 720px, wherever the window leaves them: a minute, a pixel.
    column.getBoundingClientRect = () => ({ top: 100, height: 720 }) as DOMRect;
    column.dispatchEvent(new MouseEvent('click', { clientY: 100 + 130 }));
    await fixture.whenStable();
    const time = document.querySelector<HTMLInputElement>('#quick-time')!;
    expect(time.value).toBe('11:00');
    expect(root.querySelector('.item.new .what')?.textContent).toBe('11:00–11:30');

    // Another one moves it on the grid, and is the one saved.
    type(time, '12:15');
    await fixture.whenStable();
    expect(root.querySelector('.item.new .what')?.textContent).toBe('12:15–12:45');
    type(document.querySelector('#quick-name')!, 'Noa');
    buttonIn(document, 'Añadir cita').click();
    await fixture.whenStable();
    expect(createAppointment.mock.calls[0]![0]).toMatchObject({ time: '12:15', name: 'Noa' });
    fixture.destroy();
  });

  it('keeps the hours of the week in the view of a day', async () => {
    const early = { ...cita, id: 'c'.repeat(24), date: weekDays(today).find((d) => d !== today)! };
    configure({
      ...settingsApi(),
      appointments: () => of([cita, { ...early, time: '07:30' }]),
    });
    const fixture = TestBed.createComponent(AgendaPage);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const hours = () => [...root.querySelectorAll('.mark')].map((m) => m.textContent);
    const ofWeek = hours();
    expect(ofWeek[0]).toBe('07:00');
    buttonIn(root, 'Día').click();
    await fixture.whenStable();
    expect(root.querySelectorAll('.column')).toHaveLength(1);
    expect(hours()).toEqual(ofWeek);
    buttonIn(root, 'Semana').click();
    await fixture.whenStable();
    expect(root.querySelectorAll('.column')).toHaveLength(7);
    fixture.destroy();
  });

  it('closes a day from its head, and asks when it has appointments', async () => {
    const api = settingsApi();
    configure({ ...api, appointments: () => of([]) });
    const fixture = TestBed.createComponent(AgendaPage);
    await fixture.whenStable();
    fixture.componentInstance['closeDay'](today);
    expect(api.closeDays).toHaveBeenCalledWith({ from: today, to: today, cancel: false });
    // One at the end of the day is still to come, whenever this runs.
    const late = { ...cita, time: '23:55', minutes: 5 };
    fixture.componentInstance['items'].set([late]);
    fixture.componentInstance['closeDay'](today);
    await fixture.whenStable();
    expect(api.closeDays).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance['closing']()).toBe(today);
    fixture.destroy();
  });

  it('looks before closing a day of a week that is not read yet', async () => {
    const api = settingsApi();
    const answers: Subject<Appointment[]>[] = [];
    const appointments = () => {
      answers.push(new Subject<Appointment[]>());
      return answers.at(-1)!;
    };
    configure({ ...api, appointments });
    const fixture = TestBed.createComponent(AgendaPage);
    await fixture.whenStable();
    fixture.componentInstance['closeDay'](today);
    await fixture.whenStable();
    expect(api.closeDays).not.toHaveBeenCalled();
    const dialog = document.querySelector('app-close-days')!;
    expect(dialog.textContent).toContain('Mirando si hay citas');
    answers.at(-1)!.next([]);
    await fixture.whenStable();
    expect(dialog.textContent).toContain('No hay citas ese día');
    buttonIn(dialog as HTMLElement, 'Cerrar el día').click();
    expect(api.closeDays).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });
});

describe('AppointmentSettingsStore', () => {
  const holidays = { from: '2027-08-02', to: '2027-08-15', ranges: [], label: 'Vacaciones' };

  it('saves over what another device changed, and keeps both', () => {
    const api = settingsApi();
    configure(api);
    const store = TestBed.inject(AppointmentSettingsStore);
    // Somewhere else the holidays are closed, and this screen does not know.
    api.saveAppointmentSettings({ exceptions: [holidays] }, 1);
    store.save(({ rules }) => ({ rules: { ...rules, maxDaysAhead: 15 } }));
    expect(store.error()).toBe('');
    store.closeDays({ from: today, to: today, cancel: false }, () => undefined);
    expect(store.value().rules.maxDaysAhead).toBe(15);
    expect(store.value().exceptions).toContainEqual(holidays);
    expect(store.value().exceptions).toHaveLength(2);
  });

  it('does not go back to older settings that arrive late', () => {
    const api = settingsApi();
    const late = new Subject<AppointmentSettingsState>();
    const appointmentSettings = vi
      .fn(api.appointmentSettings)
      .mockReturnValueOnce(api.appointmentSettings())
      .mockReturnValueOnce(late);
    configure({ ...api, appointmentSettings });
    const store = TestBed.inject(AppointmentSettingsStore);
    const before = store.value();
    store.refresh();
    store.save(() => ({ services: [] }));
    late.next(before);
    expect(store.value().services).toEqual([]);
  });

  it('undoes a change the API refuses', () => {
    const saveAppointmentSettings = () => throwError(() => refusal('settings_invalid', 'No'));
    configure({ ...settingsApi(), saveAppointmentSettings });
    const store = TestBed.inject(AppointmentSettingsStore);
    store.save(() => ({ services: [] }));
    expect(store.value().services).toEqual([corte]);
    expect(store.error()).not.toBe('');
  });
});

describe('DayHours', () => {
  it('gives the weekday its hours back when the change was only for one day after all', async () => {
    const api = settingsApi();
    configure(api);
    const fixture = TestBed.createComponent(DayHours);
    fixture.componentRef.setInput('day', today);
    fixture.componentRef.setInput('items', []);
    fixture.componentRef.setInput('now', { date: today, minutes: 0 });
    await fixture.whenStable();
    const store = TestBed.inject(AppointmentSettingsStore);
    const ranges = [{ start: '10:00', end: '12:00' }];
    const hours = fixture.componentInstance;
    hours['everyWeek'].set(true);
    hours['ranges'].set(ranges);
    hours['save']();
    expect(store.value().week).toContainEqual(ranges);
    hours['everyWeek'].set(false);
    hours['save']();
    expect(store.value().week).toEqual(settings.week);
    expect(store.value().exceptions).toEqual([{ from: today, to: today, label: '', ranges }]);
    fixture.destroy();
  });
});

describe('CloseDays', () => {
  it('asks about the appointments still to come, and closes the day with the answer', async () => {
    const ahead = { ...cita, time: '12:00' };
    const gone = { ...cita, id: 'c'.repeat(24), time: '09:00' };
    const api = settingsApi();
    configure({ ...api, appointments: () => of([gone, ahead]) });
    const fixture = TestBed.createComponent(CloseDays);
    fixture.componentRef.setInput('day', today);
    fixture.componentRef.setInput('now', { date: today, minutes: 11 * 60 });
    await fixture.whenStable();
    expect(document.body.textContent).toContain('Tienes 1 cita ese día');
    buttonIn(document, 'Cancelarla y avisar por email').click();
    await fixture.whenStable();
    expect(api.closeDays).toHaveBeenCalledWith({ from: today, to: today, label: '', cancel: true });
    fixture.destroy();
  });
});

describe('WeekHours', () => {
  it('does not save hours that overlap', async () => {
    const ranges = [
      { start: '10:00', end: '14:00' },
      { start: '13:00', end: '15:00' },
    ];
    configure(settingsApi({ ...settings, week: settings.week.map(() => ranges) }));
    const fixture = TestBed.createComponent(WeekHours);
    fixture.componentRef.setInput('today', today);
    await fixture.whenStable();
    expect(buttonIn(document, 'Guardar').disabled).toBe(true);
    fixture.destroy();
  });
});

describe('AppointmentDialog', () => {
  it('leads to the till when the service says what it is there, and to the ticket after', async () => {
    const links = async (
      item: Appointment,
      services = [{ ...corte, productId: 'c'.repeat(24) }],
    ) => {
      TestBed.resetTestingModule();
      configure(settingsApi(settings));
      const fixture = TestBed.createComponent(AppointmentDialog);
      fixture.componentRef.setInput('today', today);
      fixture.componentRef.setInput('draft', { item });
      fixture.componentRef.setInput('services', services);
      await fixture.whenStable();
      const hrefs = [...document.querySelectorAll('.acts a')].map((a) => a.getAttribute('href'));
      fixture.destroy();
      return hrefs;
    };
    const booked = { ...cita, serviceId: 'corte' };
    expect(await links(booked)).toEqual([`/gestion/ventas?cita=${cita.id}`]);
    expect(await links(booked, [corte as never])).toEqual([]);
    expect(await links({ ...booked, status: 'cancelled' })).toEqual([]);
    const ticketId = 'd'.repeat(24);
    expect(await links({ ...booked, status: 'done', ticketId })).toEqual([
      `/gestion/tickets?ticket=${ticketId}`,
    ]);
  });

  it('opens to be read with its name and time, and is edited in the same frame', async () => {
    const updateAppointment = vi.fn(() => of({ ...cita, name: 'Noa' }));
    configure({ ...settingsApi(settings), updateAppointment });
    const fixture = TestBed.createComponent(AppointmentDialog);
    fixture.componentRef.setInput('today', today);
    fixture.componentRef.setInput('draft', { item: { ...cita, date: today } });
    fixture.componentRef.setInput('services', [corte]);
    await fixture.whenStable();
    const frame = modal(cita.name)!;
    expect(frame.querySelector('.titles')?.textContent).toContain(`Hoy, de ${cita.time} a`);
    buttonIn(document, 'Editar la cita').click();
    await fixture.whenStable();
    expect(modal('Editar cita')).toBe(frame);
    type(document.querySelector('#appointment-name')!, 'Noa');
    await fixture.whenStable();
    document.querySelector('#appointment-form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(updateAppointment).toHaveBeenCalled();
    expect(modal('Noa')).toBe(frame);
    fixture.destroy();
  });

  it('goes back to be read after an edit, though a change of status failed before', async () => {
    const setAppointmentStatus = vi.fn(() => throwError(() => refusal('internal')));
    const updateAppointment = vi.fn(() => of({ ...cita, name: 'Noa' }));
    configure({ ...settingsApi(settings), setAppointmentStatus, updateAppointment });
    const fixture = TestBed.createComponent(AppointmentDialog);
    fixture.componentRef.setInput('today', today);
    fixture.componentRef.setInput('draft', { item: { ...cita, date: today } });
    fixture.componentRef.setInput('services', [corte]);
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    await fixture.whenStable();
    document.querySelector<HTMLButtonElement>('.acts button:last-of-type')!.click();
    await fixture.whenStable();
    expect(setAppointmentStatus).toHaveBeenCalled();
    buttonIn(document, 'Editar la cita').click();
    await fixture.whenStable();
    type(document.querySelector('#appointment-name')!, 'Noa');
    await fixture.whenStable();
    document.querySelector('#appointment-form')!.dispatchEvent(new Event('submit'));
    await gone(fixture);
    expect(modal('Noa')).not.toBeNull();
    expect(closed).not.toHaveBeenCalled();
    fixture.destroy();
  });

  it('asks before cancelling, and only the answer cancels it', async () => {
    const setAppointmentStatus = vi.fn(() => of({ ...cita, status: 'cancelled' }));
    configure({ ...settingsApi(settings), setAppointmentStatus });
    const fixture = TestBed.createComponent(AppointmentDialog);
    fixture.componentRef.setInput('today', today);
    fixture.componentRef.setInput('draft', { item: cita });
    fixture.componentRef.setInput('services', [corte]);
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    await fixture.whenStable();
    buttonIn(document, 'Cancelar la cita').click();
    await fixture.whenStable();
    expect(setAppointmentStatus).not.toHaveBeenCalled();
    modalSave('¿Cancelar la cita?').click();
    await gone(fixture);
    expect(setAppointmentStatus).toHaveBeenCalledWith(cita.id, 'cancelled');
    expect(modal('¿Cancelar la cita?')).toBeNull();
    expect(closed).toHaveBeenCalled();
    fixture.destroy();
  });

  it('goes over another appointment only on a second press', async () => {
    const createAppointment = vi
      .fn()
      .mockReturnValueOnce(throwError(() => refusal('slot_busy', 'A esa hora está Mateo')))
      .mockReturnValue(of(cita));
    configure({ createAppointment });
    const fixture = TestBed.createComponent(AppointmentDialog);
    fixture.componentRef.setInput('today', today);
    fixture.componentRef.setInput('draft', { date: today, time: '11:00' });
    fixture.componentRef.setInput('services', [corte]);
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    await fixture.whenStable();
    type(document.querySelector('#appointment-service')!, 'corte', 'change');
    type(document.querySelector('#appointment-name')!, 'Noa');
    await fixture.whenStable();
    const submit = () =>
      document.querySelector('#appointment-form')!.dispatchEvent(new Event('submit'));
    submit();
    await fixture.whenStable();
    expect(createAppointment.mock.calls[0]![0]).toMatchObject({ name: 'Noa', force: false });
    expect(document.body.textContent).toContain('A esa hora está Mateo');
    buttonIn(document, 'Guardar igualmente');
    expect(saved).not.toHaveBeenCalled();
    submit();
    expect(createAppointment.mock.calls[1]![0]).toMatchObject({ force: true });
    expect(saved).toHaveBeenCalledWith(today);
    fixture.destroy();
  });
});

describe('ServicesPage', () => {
  async function open(from = settings) {
    const api = settingsApi(from);
    configure(api);
    const fixture = TestBed.createComponent(ServicesPage);
    await fixture.whenStable();
    return { api, fixture, root: fixture.nativeElement as HTMLElement };
  }
  const field = (root: ParentNode, id: string) =>
    root.querySelector<HTMLInputElement>(`input[id$="-${id}"]`)!;

  it('adds a service in a modal, and only the services are saved', async () => {
    const { api, fixture, root } = await open();
    buttonIn(root, 'Añadir servicio').click();
    await fixture.whenStable();
    const form = modal()!;
    // There is nothing to save yet, and then nothing without a name is.
    expect(buttonIn(form, 'Añadir servicio').disabled).toBe(true);
    type(field(form, 'price'), '8');
    await fixture.whenStable();
    buttonIn(form, 'Añadir servicio').click();
    await fixture.whenStable();
    expect(form.textContent).toContain('Escribe el nombre del servicio');
    type(field(form, 'name'), 'Corte');
    type(field(form, 'price'), '8,50');
    buttonIn(form, 'Añadir servicio').click();
    await fixture.whenStable();
    const saved = api.saveAppointmentSettings.mock.calls[0]![0];
    expect(Object.keys(saved)).toEqual(['services']);
    expect(saved.services![1]).toMatchObject({ id: 'corte-2', name: 'Corte', priceCents: 850 });
    expect(root.querySelectorAll('[data-service]')).toHaveLength(2);
    fixture.destroy();
  });

  it('edits one in the same modal, switches it and deletes it after asking', async () => {
    const { api, fixture, root } = await open();
    const last = () => api.saveAppointmentSettings.mock.lastCall![0].services!;
    root.querySelector<HTMLElement>('.open')!.click();
    await fixture.whenStable();
    root.querySelector<HTMLElement>('[aria-label="Cinco minutos más"]')!.click();
    await fixture.whenStable();
    buttonIn(root, 'Guardar').click();
    await fixture.whenStable();
    expect(last()[0]!.minutes).toBe(35);
    await gone(fixture);
    root.querySelector<HTMLElement>('[role="switch"]')!.click();
    await fixture.whenStable();
    expect(last()[0]!.online).toBe(false);
    root.querySelector<HTMLElement>('.open')!.click();
    await fixture.whenStable();
    buttonIn(root, 'Borrar servicio').click();
    await fixture.whenStable();
    expect(api.saveAppointmentSettings).toHaveBeenCalledTimes(2);
    expect(modal('¿Borrar «')).not.toBeNull();
    modalSave().click();
    await fixture.whenStable();
    expect(last()).toEqual([]);
    fixture.destroy();
  });

  it('puts them in another order with the arrows of the grip', async () => {
    const barba = { ...corte, id: 'barba', name: 'Barba' };
    const { api, fixture, root } = await open({ ...settings, services: [corte, barba] });
    root
      .querySelector('.grip')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
    const { services } = api.saveAppointmentSettings.mock.calls[0]![0];
    expect(services!.map((s) => s.id)).toEqual(['barba', 'corte']);
    fixture.destroy();
  });
});

describe('PublicPagePage', () => {
  const page: BookingPage = {
    slug: 'lua',
    enabled: true,
    name: 'Lúa',
    intro: '',
    address: '',
    phone: '',
    email: '',
    legalName: '',
    taxId: '',
  };

  it('shares the saved address, says if a new one is free and refuses the username', async () => {
    const isBookingSlugFree = vi.fn((slug: string) => of(slug === 'lua-nova'));
    configure({ ...settingsApi(), appointmentsPage: () => of(page), isBookingSlugFree });
    const fixture = TestBed.createComponent(PublicPagePage);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const link = () => root.querySelector<HTMLAnchorElement>('a[target="_blank"]')!.href;
    expect(link()).toMatch(/\/lua$/);
    expect(root.querySelector('.qr svg')).not.toBeNull();
    type(root.querySelector('#page-slug')!, 'lua-nova');
    await vi.waitFor(() => expect(root.querySelector('.free')).not.toBeNull());
    type(root.querySelector('#page-slug')!, 'pepe');
    await vi.waitFor(() => expect(root.textContent).toContain('Ya lo usa otro negocio'));
    type(root.querySelector('#page-slug')!, 'martin');
    await fixture.whenStable();
    expect(root.querySelector('#page-slug')?.getAttribute('aria-invalid')).toBe('true');
    expect(buttonIn(root, 'Guardar').disabled).toBe(true);
    // Until it is saved, the link is still the one that works.
    expect(link()).toMatch(/\/lua$/);
    fixture.destroy();
  });

  it('saves the rules without touching the page', async () => {
    const api = settingsApi();
    const saveAppointmentsPage = vi.fn();
    configure({ ...api, appointmentsPage: () => of(page), saveAppointmentsPage });
    const fixture = TestBed.createComponent(PublicPagePage);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    type(root.querySelector('#rule-maxDaysAhead')!, '15', 'change');
    await fixture.whenStable();
    root.querySelector('form')!.dispatchEvent(new Event('submit'));
    expect(api.saveAppointmentSettings).toHaveBeenCalledWith(
      { rules: { ...settings.rules, maxDaysAhead: 15 } },
      1,
    );
    expect(saveAppointmentsPage).not.toHaveBeenCalled();
    fixture.destroy();
  });
});
