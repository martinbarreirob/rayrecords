import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import {
  Router,
  UrlSegment,
  provideRouter,
  type Route,
  type UrlSegmentGroup,
} from '@angular/router';
import type { FreeDay, PublicAppointment, PublicBookingPage } from '@rayrecords/shared';
import { of, throwError } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { BookedPage } from './booked-page';
import { BookingPageView, monthRange } from './booking-page';
import { bookingMatcher } from './booking-matcher';

const PAGE: PublicBookingPage = {
  slug: 'lua',
  name: 'Peluquería Lúa',
  intro: '',
  address: 'Rúa Nova 18',
  phone: '981 555 012',
  logo: '',
  services: [
    { id: 'corte', name: 'Corte', minutes: 30, priceCents: 1200, fromPrice: false },
    { id: 'tinte', name: 'Tinte', minutes: 90, priceCents: 3500, fromPrice: true },
  ],
  from: '2027-01-29',
  to: '2027-02-28',
  cancelNoticeMinutes: 180,
  autoConfirm: true,
  accepting: true,
  demo: false,
};
const apiError = (code: string, message = code) =>
  throwError(() => new HttpErrorResponse({ status: 409, error: { error: { code, message } } }));

describe('booking addresses', () => {
  const match = (path: string) =>
    bookingMatcher([new UrlSegment(path, {})], {} as UrlSegmentGroup, {} as Route);

  it('only an @ with a name is a booking page', () => {
    expect(match('@lua')?.posParams?.['slug']?.path).toBe('lua');
    expect(match('@')).toBeNull();
    expect(match('notas')).toBeNull();
  });

  it('asks for the part of the month that can be booked', () => {
    expect(monthRange('2027-01', PAGE.from, PAGE.to)).toEqual({
      from: '2027-01-29',
      to: '2027-01-31',
    });
    expect(monthRange('2027-02', PAGE.from, PAGE.to).to).toBe('2027-02-28');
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
      ['/', '@lua', 'cita', 'tok'],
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
