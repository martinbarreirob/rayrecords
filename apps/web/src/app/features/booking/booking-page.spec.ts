import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import {
  bookingPath,
  type FreeDay,
  type PublicAppointment,
  type PublicBookingPage,
} from '@rayrecords/shared';
import { from, of, throwError, type Observable } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { BookedPage } from './booked-page';
import {
  askedDays,
  fullDay,
  monthRange,
  serviceDetail,
  shortWhen,
  stripDays,
  stripStart,
  timesByPart,
} from './booking-logic';
import { BookingPageView } from './booking-page';
import { PrivacyPage } from './privacy-page';

const PAGE: PublicBookingPage = {
  slug: 'lua',
  name: 'Peluquería Lúa',
  intro: '',
  address: 'Rúa Nova 18',
  phone: '981 555 012',
  logo: '',
  services: [
    { id: 'corte', name: 'Corte', minutes: 30, priceCents: 1200, fromPrice: false },
    {
      id: 'tinte',
      name: 'Tinte',
      minutes: 90,
      priceCents: 3500,
      fromPrice: true,
    },
  ],
  today: [],
  from: '2027-01-29',
  to: '2027-02-28',
  autoConfirm: true,
  accepting: true,
  demo: false,
};
const apiError = (code: string, message = code) =>
  throwError(() => new HttpErrorResponse({ status: 409, error: { error: { code, message } } }));

describe('PrivacyPage', () => {
  it('says who keeps the data and for how long', async () => {
    const bookingPrivacy = () =>
      of({
        businessName: 'Peluquería Lúa',
        legalName: 'Lúa Peluqueros, S. L.',
        taxId: 'B00000000',
        address: 'Rúa Nova 18',
        phone: '',
        keepMonths: 24,
      });
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ApiClient, useValue: { bookingPrivacy } }],
    });
    const fixture = TestBed.createComponent(PrivacyPage);
    fixture.componentRef.setInput('slug', 'lua');
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('Lúa Peluqueros, S. L. (Peluquería Lúa) · NIF B00000000 · Rúa Nova 18');
    expect(text).toContain('2 años después de cada cita');
  });
});

describe('booking addresses', () => {
  it('is the name of the business, with nothing before it', () => {
    expect(bookingPath('lua')).toBe('/lua');
    expect(bookingPath('lua', 'cita', 'abc')).toBe('/lua/cita/abc');
  });

  it('knows the part of a month that can be booked, and what to ask for at once', () => {
    expect(monthRange('2027-01', PAGE.from, PAGE.to)).toEqual({
      from: '2027-01-29',
      to: '2027-01-31',
    });
    expect(monthRange('2027-02', PAGE.from, PAGE.to).to).toBe('2027-02-28');
    expect(askedDays('2027-02-10', PAGE.from, PAGE.to)).toEqual({ from: PAGE.from, to: PAGE.to });
    expect(askedDays('2027-04-01', PAGE.from, '2027-12-31')).toEqual({
      from: '2027-04-01',
      to: '2027-06-01',
    });
  });
});

describe('the days and times on screen', () => {
  it('turns the days whole, from the first one', () => {
    expect(stripStart('2026-12-30', '2026-12-30')).toBe('2026-12-30');
    expect(stripStart('2027-01-04', '2026-12-30')).toBe('2026-12-30');
    expect(stripStart('2027-01-05', '2026-12-30')).toBe('2027-01-05');
    expect(stripDays('2026-12-30').at(-1)).toBe('2027-01-04');
  });

  it('parts the times after lunch, and says nothing of an empty part', () => {
    const parts = timesByPart(['10:00', '14:45', '15:00']);
    expect(parts.map((p) => p.times)).toEqual([['10:00', '14:45'], ['15:00']]);
    expect(timesByPart(['16:00']).map((p) => p.title)).toEqual(['Por la tarde']);
    expect(timesByPart([])).toEqual([]);
  });

  it('names the day, the shorter the closer', () => {
    const today = '2027-01-04';
    expect(shortWhen('2027-01-04', '12:30', today)).toBe('Hoy a las 12:30');
    expect(shortWhen('2027-01-07', '12:30', today)).toBe('Jueves 7 a las 12:30');
    expect(shortWhen('2027-02-05', '12:30', today)).toBe('Vie 5 feb a las 12:30');
    expect(fullDay('2027-01-05', today)).toBe('Mañana, martes 5 de enero');
    expect(fullDay('2027-01-07', today)).toBe('Jueves 7 de enero');
    expect(serviceDetail({ minutes: 90, priceCents: null, fromPrice: false })).toBe('1 h 30 min');
  });
});

type Range = { from: string; to: string };

describe('BookingPageView', () => {
  let days: FreeDay[];
  const book = vi.fn();
  const freeTimes = vi.fn<(slug: string, query: Range) => Observable<FreeDay[]>>();
  const within = ({ from, to }: Range) => days.filter((d) => from <= d.date && d.date <= to);

  async function open(page: Partial<PublicBookingPage> = {}) {
    const bookingPage = () => of({ ...PAGE, ...page });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiClient, useValue: { bookingPage, freeTimes, book } },
      ],
    });
    const fixture = TestBed.createComponent(BookingPageView);
    fixture.componentRef.setInput('slug', 'lua');
    // The address says the step: going on and back are changes of it.
    const navigate = vi
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockImplementation(async (_to, extras) => {
        fixture.componentRef.setInput('paso', extras?.queryParams?.['paso']);
        return true;
      });
    vi.spyOn(TestBed.inject(Location), 'back').mockImplementation(() =>
      fixture.componentRef.setInput('paso', undefined),
    );
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const press = async (text: string) => {
      const button = [...root.querySelectorAll('button')].find((b) =>
        b.textContent?.trim().startsWith(text),
      );
      if (!button) throw new Error(`No button «${text}»`);
      button.click();
      // The step changes after the address does, and some answers come later.
      await new Promise((done) => setTimeout(done));
      await fixture.whenStable();
    };
    const bar = () => root.querySelector('.bar:not(.gone)')?.textContent ?? '';
    const type = (id: string, value: string) => {
      const field = root.querySelector<HTMLInputElement>(`#${id}`)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
    };
    return { root, navigate, press, type, bar };
  }

  beforeEach(() => {
    book.mockReset();
    freeTimes.mockReset();
    freeTimes.mockImplementation((_slug, query) => of(within(query)));
    days = [
      { date: '2027-02-02', times: ['10:00', '16:30'] },
      { date: '2027-02-04', times: ['11:00'] },
    ];
  });

  it('opens on the first day with room, and books it', async () => {
    book.mockReturnValue(of({ token: 'tok', appointment: {} }));
    const { root, navigate, press, type, bar } = await open();
    expect(root.querySelector('[aria-pressed="true"] strong')?.textContent).toBe('Corte');
    expect(root.querySelector('h3')?.textContent).toBe('Martes 2 de febrero');
    expect(bar()).toBe('');
    await press('16:30');
    expect(bar()).toContain('Mar 2 feb a las 16:30');
    await press('Continuar');
    expect(root.querySelector('h1')?.textContent).toBe('Tus datos');
    type('booking-name', ' Iria ');
    type('booking-phone', '600 112 233');
    type('booking-email', 'mal');
    await press('Reservar cita');
    expect(book).not.toHaveBeenCalled();
    expect(root.textContent).toContain('Escribe un email válido');
    type('booking-email', 'iria@example.com');
    await press('Reservar cita');
    expect(book).toHaveBeenCalledWith('lua', {
      serviceId: 'corte',
      date: '2027-02-02',
      time: '16:30',
      name: 'Iria',
      phone: '600 112 233',
      email: 'iria@example.com',
    });
    expect(navigate).toHaveBeenLastCalledWith(
      ['/lua/cita/tok'],
      expect.objectContaining({ replaceUrl: true, info: { appointment: {} } }),
    );
  });

  it('another service takes the time away, never the day it still has room on', async () => {
    const barba = { ...PAGE.services[0]!, id: 'barba', name: 'Barba' };
    const { root, press, bar } = await open({
      from: '2027-02-01',
      services: [...PAGE.services, barba],
    });
    await press('Jue');
    await press('11:00');
    await press('Corte');
    expect(bar()).toContain('Jueves 4 a las 11:00');
    await press('Tinte');
    expect(bar()).toBe('');
    expect(root.querySelector('h3')?.textContent).toBe('Jueves 4 de febrero');
    // One with nothing that day goes to its first day with room.
    days = [{ date: '2027-02-02', times: ['10:00'] }];
    await press('Barba');
    expect(root.querySelector('h3')?.textContent).toBe('Mañana, martes 2 de febrero');
    // What was read of a service is not asked for again.
    await press('Corte');
    await press('Jue');
    expect(freeTimes).toHaveBeenCalledTimes(3);
  });

  it('looks for room as far ahead as it can be booked', async () => {
    days = [{ date: '2027-05-03', times: ['10:00'] }];
    const { root } = await open({ to: '2027-07-31' });
    expect(root.querySelector('h3')?.textContent).toBe('Lunes 3 de mayo');
    expect(freeTimes.mock.calls.map(([, { from, to }]) => `${from} ${to}`)).toEqual([
      '2027-01-29 2027-03-31',
      '2027-04-01 2027-06-01',
    ]);
  });

  it('a time someone else took goes away, and what was typed stays', async () => {
    book.mockReturnValue(apiError('time_taken', 'Esa hora ya no está libre'));
    const { root, press, type, bar } = await open();
    freeTimes.mockImplementation((_slug, query) => from(Promise.resolve(within(query))));
    await press('10:00');
    await press('Continuar');
    type('booking-name', 'Iria');
    type('booking-phone', '600112233');
    type('booking-email', 'iria@example.com');
    days = [{ date: '2027-02-02', times: ['16:30'] }];
    await press('Reservar cita');
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('ya no está libre');
    expect(root.querySelector('app-free-times')?.textContent).not.toContain('10:00');
    expect(bar()).toBe('');
    await press('16:30');
    expect(root.querySelector('[role="alert"]')).toBeNull();
    await press('Continuar');
    expect(root.querySelector<HTMLInputElement>('#booking-name')!.value).toBe('Iria');
  });

  it('a day with nothing free cannot be picked', async () => {
    const { root } = await open();
    const day = (date: string) => root.querySelector<HTMLButtonElement>(`[data-date="${date}"]`)!;
    expect(day('2027-02-02').disabled).toBe(false);
    expect(day('2027-02-03').disabled).toBe(true);
    expect(day('2027-02-03').ariaLabel ?? day('2027-02-03').getAttribute('aria-label')).toContain(
      'sin horas libres',
    );
  });

  it('says so when a service has nothing free in all the days ahead', async () => {
    days = [];
    const { root } = await open();
    expect(root.textContent).toContain('No quedan horas libres para este servicio');
  });

  it('offers to read the times again when they fail', async () => {
    freeTimes.mockReturnValueOnce(apiError('down', 'Sin conexión'));
    const { root, press } = await open();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Sin conexión');
    await press('Volver a intentarlo');
    expect(root.querySelector('h3')?.textContent).toBe('Martes 2 de febrero');
  });

  it('says so when paused, and warns on the demo page', async () => {
    const { root } = await open({ accepting: false, services: [], demo: true });
    expect(root.textContent).toContain('no se puede reservar online. Llama al 981 555 012');
    expect(root.textContent).toContain('demostración');
    expect(root.querySelector('app-service-offers')).toBeNull();
    expect(root.querySelector('.bar')).toBeNull();
  });
});

describe('BookedPage', () => {
  const appointment = {
    status: 'confirmed',
    date: '2027-02-02',
    time: '16:30',
    minutes: 30,
    serviceName: 'Corte',
    name: 'Iria',
    businessName: 'Peluquería Lúa',
    address: '',
    phone: '',
    cancelUntil: '2027-02-02T12:30:00.000Z',
    canCancel: true,
  } as PublicAppointment;

  it('cancels only after asking', async () => {
    const cancelBooked = vi.fn(() =>
      of({ ...appointment, status: 'cancelled' as const, canCancel: false }),
    );
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: ApiClient,
          useValue: { bookedAppointment: () => of(appointment), cancelBooked },
        },
      ],
    });
    const fixture = TestBed.createComponent(BookedPage);
    fixture.componentRef.setInput('slug', 'lua');
    fixture.componentRef.setInput('token', 'tok');
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const press = async (text: string) => {
      [...root.querySelectorAll('button')]
        .find((b) => b.textContent?.trim().startsWith(text))!
        .click();
      await fixture.whenStable();
    };
    await press('Cancelar la cita');
    expect(cancelBooked).not.toHaveBeenCalled();
    await press('Sí, cancelar');
    expect(cancelBooked).toHaveBeenCalledWith('lua', 'tok');
    expect(root.querySelector('h1')?.textContent).toContain('cancelada');
    expect(root.textContent).not.toContain('Añadir al calendario');
  });
});
