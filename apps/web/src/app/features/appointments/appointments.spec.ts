import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  DEFAULT_APPOINTMENT_SETTINGS,
  DEFAULT_TIME_ZONE,
  todayIn,
  type Appointment,
  type AppointmentSettings,
  type BookingPage,
} from '@rayrecords/shared';
import { of, throwError } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { signIn } from '../../core/auth/sign-in.testing';
import { AgendaPage } from './agenda-page';
import { AppointmentDialog } from './appointment-dialog';
import { PublicPagePage } from './public-page-page';
import { SchedulePage } from './schedule-page';
import { ServicesPage, newServiceId } from './services-page';

const today = todayIn(DEFAULT_TIME_ZONE);
const corte = {
  id: 'corte',
  name: 'Corte',
  minutes: 30,
  priceCents: 1200,
  fromPrice: false,
  online: true,
};
const settings: AppointmentSettings = { ...DEFAULT_APPOINTMENT_SETTINGS, services: [corte] };
const cita: Appointment = {
  id: 'a'.repeat(24),
  kind: 'appointment',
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
    providers: [provideRouter([]), { provide: ApiClient, useValue: api }],
  });
  signIn();
};

describe('AgendaPage', () => {
  it('draws the appointments, flags a failed email and hides the cancelled ones', async () => {
    const cancelled = { ...cita, id: 'b'.repeat(24), name: 'Hugo', status: 'cancelled' as const };
    configure({
      appointmentSettings: () => of(settings),
      appointments: () => of([cita, cancelled]),
    });
    const fixture = TestBed.createComponent(AgendaPage);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect([...root.querySelectorAll('.item .name')].map((n) => n.textContent)).toEqual(['Iria']);
    expect(root.querySelector('.item app-icon')?.getAttribute('title')).toContain('email');
    buttonIn(root, 'Canceladas (1)').click();
    await fixture.whenStable();
    expect(root.querySelectorAll('.item')).toHaveLength(2);
    fixture.destroy();
  });
});

describe('AppointmentDialog', () => {
  afterEach(() => document.querySelectorAll('.p-dialog-mask').forEach((el) => el.remove()));

  it('goes over another appointment only on a second press', async () => {
    const createAppointment = vi
      .fn()
      .mockReturnValueOnce(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 409,
              error: { error: { code: 'slot_busy', message: 'A esa hora está Mateo' } },
            }),
        ),
      )
      .mockReturnValue(of(cita));
    configure({ createAppointment });
    const fixture = TestBed.createComponent(AppointmentDialog);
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
  it('adds a service with an id of its own and saves the whole settings', async () => {
    const saveAppointmentSettings = vi.fn((input: AppointmentSettings) => of(input));
    configure({ appointmentSettings: () => of(settings), saveAppointmentSettings });
    const fixture = TestBed.createComponent(ServicesPage);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    buttonIn(root, 'Añadir servicio').click();
    await fixture.whenStable();
    // Nothing without a name is saved.
    expect(buttonIn(root, 'Guardar').disabled).toBe(true);
    type(root.querySelector('#service-name-1')!, 'Barba');
    type(root.querySelector('#service-price-1')!, '8,50', 'change');
    await fixture.whenStable();
    buttonIn(root, 'Guardar').click();
    const { services, week } = saveAppointmentSettings.mock.calls[0]![0];
    expect(services[1]).toMatchObject({ name: 'Barba', priceCents: 850 });
    expect(week).toEqual(settings.week);
    expect(newServiceId('Corte', services)).toBe('corte-2');
  });
});

describe('SchedulePage', () => {
  it('does not save hours that overlap, and says which day', async () => {
    const week = settings.week.map((d, i) =>
      i === 0
        ? [
            { start: '10:00', end: '14:00' },
            { start: '13:00', end: '15:00' },
          ]
        : d,
    );
    configure({ appointmentSettings: () => of({ ...settings, week }) });
    const fixture = TestBed.createComponent(SchedulePage);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[aria-label="Lunes"] [role="alert"]')).not.toBeNull();
    buttonIn(root, 'Añadir días').click();
    await fixture.whenStable();
    expect(buttonIn(root, 'Guardar').disabled).toBe(true);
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
  };

  it('shares the saved address and refuses the username as one', async () => {
    configure({ appointmentsPage: () => of(page) });
    const fixture = TestBed.createComponent(PublicPagePage);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.url')?.textContent).toMatch(/\/@lua$/);
    expect(root.querySelector('.qr svg')).not.toBeNull();
    type(root.querySelector('#page-slug')!, 'martin');
    await fixture.whenStable();
    expect(root.querySelector('#page-slug')?.getAttribute('aria-invalid')).toBe('true');
    expect(buttonIn(root, 'Guardar').disabled).toBe(true);
    expect(root.querySelector('.url')?.textContent).toMatch(/\/@lua$/);
  });
});
