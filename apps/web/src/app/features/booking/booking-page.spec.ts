import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import {
  bookingPath,
  type FreeDay,
  type PublicAppointment,
  type PublicBookingPage,
} from '@rayrecords/shared';
import { of, throwError } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { BookedPage } from './booked-page';
import { BookingPageView, monthRange } from './booking-page';
import { PrivacyPage } from './privacy-page';
import { nextLabel } from './service-offers';

const PAGE: PublicBookingPage = {
  slug: 'lua',
  name: 'Peluquería Lúa',
  intro: '',
  address: 'Rúa Nova 18',
  phone: '981 555 012',
  logo: '',
  services: [
    { id: 'corte', name: 'Corte', minutes: 30, priceCents: 1200, fromPrice: false, next: null },
    {
      id: 'tinte',
      name: 'Tinte',
      minutes: 90,
      priceCents: 3500,
      fromPrice: true,
      next: { date: '2027-02-02', time: '10:00' },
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

  it('asks for the part of the month that can be booked', () => {
    expect(monthRange('2027-01', PAGE.from, PAGE.to)).toEqual({
      from: '2027-01-29',
      to: '2027-01-31',
    });
    expect(monthRange('2027-02', PAGE.from, PAGE.to).to).toBe('2027-02-28');
  });

  it('says when the first free time is, the shorter the closer', () => {
    const next = (date: string) => nextLabel({ date, time: '12:30' }, '2027-01-04');
    expect(next('2027-01-04')).toBe('hoy 12:30');
    expect(next('2027-01-05')).toBe('mañana 12:30');
    expect(next('2027-01-07')).toBe('jue 12:30');
    expect(next('2027-01-14')).toBe('jue 14 ene 12:30');
  });
});

describe('BookingPageView', () => {
  let days: Record<string, FreeDay[]>;
  const book = vi.fn();
  const freeTimes = vi.fn((_slug: string, query: { from: string }) =>
    of(days[query.from.slice(0, 7)] ?? []),
  );

  async function open(page: Partial<PublicBookingPage> = {}) {
    const bookingPage = () => of({ ...PAGE, ...page });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiClient, useValue: { bookingPage, freeTimes, book } },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(BookingPageView);
    fixture.componentRef.setInput('slug', 'lua');
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const press = async (text: string) => {
      const button = [...root.querySelectorAll('button')].find((b) =>
        b.textContent?.trim().startsWith(text),
      );
      if (!button) throw new Error(`No button «${text}»`);
      button.click();
      await fixture.whenStable();
    };
    const type = (id: string, value: string) => {
      const field = root.querySelector<HTMLInputElement>(`#${id}`)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
    };
    return { fixture, root, navigate, press, type };
  }

  beforeEach(() => {
    book.mockReset();
    freeTimes.mockClear();
    days = { '2027-02': [{ date: '2027-02-02', times: ['10:00', '16:30'] }] };
  });

  it('goes from the service to the first month with room, and books', async () => {
    book.mockReturnValue(of({ token: 'tok', appointment: {} }));
    const { root, navigate, press, type } = await open();
    await press('Corte');
    expect(root.querySelector('app-month-calendar')?.textContent).toContain('febrero 2027');
    await press('2');
    await press('16:30');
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
      expect.objectContaining({ replaceUrl: true }),
    );
  });

  it('a time someone else took goes away, and what was typed stays', async () => {
    book.mockReturnValue(apiError('time_taken', 'Esa hora ya no está libre'));
    const { root, press, type } = await open();
    await press('Corte');
    await press('2');
    await press('10:00');
    type('booking-name', 'Iria');
    type('booking-phone', '600112233');
    type('booking-email', 'iria@example.com');
    days = { '2027-02': [{ date: '2027-02-02', times: ['16:30'] }] };
    await press('Reservar cita');
    expect(root.textContent).toContain('Esa hora ya no está libre');
    expect(root.textContent).not.toContain('10:00');
    await press('16:30');
    expect(root.querySelector<HTMLInputElement>('#booking-name')!.value).toBe('Iria');
  });

  it('a day with nothing free cannot be picked', async () => {
    const { root, press } = await open();
    await press('Corte');
    await press('3');
    expect(root.querySelector('[data-date="2027-02-03"]')?.getAttribute('aria-disabled')).toBe(
      'true',
    );
    expect(root.querySelector('h3')).toBeNull();
  });

  it('says so when paused, and warns on the demo page', async () => {
    const { root } = await open({ accepting: false, services: [], demo: true });
    expect(root.textContent).toContain('no se puede reservar online');
    expect(root.textContent).toContain('demostración');
    expect(root.querySelector('.services')).toBeNull();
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
