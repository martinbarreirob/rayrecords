import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import {
  EMAIL_RE,
  PHONE_MIN_LENGTH,
  PHONE_RE,
  addDays,
  type FreeDay,
  type PublicBookingPage,
} from '@rayrecords/shared';
import type { Subscription } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorCode, apiErrorMessage } from '../../core/api/errors';
import { formatCents } from '../../core/format';
import { Icon } from '../../core/ui/icon';
import { prefersReducedMotion } from '../../core/ui/viewport';
import { durationLabel } from '../appointments/agenda-logic';
import { longDayLabel, shiftMonth } from '../restaurant/reservations-logic';
import { MonthCalendar } from './month-calendar';

type OfferedService = PublicBookingPage['services'][number];

/** The days of a month to ask for, within the ones that can be booked. */
export function monthRange(month: string, from: string, to: string): { from: string; to: string } {
  const first = `${month}-01`;
  const last = addDays(`${shiftMonth(month, 1)}-01`, -1);
  return { from: first > from ? first : from, to: last < to ? last : to };
}

/**
 * The public page of a business (`/@slug`): a client picks a service, then a day and a time with
 * room for it, leaves their contact data and ends at the page of their own appointment.
 */
@Component({
  selector: 'app-booking-page',
  imports: [Icon, MonthCalendar],
  styleUrl: './booking-page.scss',
  templateUrl: './booking-page.html',
})
export class BookingPageView {
  private readonly api = inject(ApiClient);
  private readonly router = inject(Router);
  private readonly titles = inject(Title);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly slug = input.required<string>();

  protected readonly duration = durationLabel;
  protected readonly longDay = longDayLabel;

  protected readonly page = signal<PublicBookingPage | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'missing' | 'failed'>('loading');
  protected readonly service = signal<OfferedService | null>(null);
  protected readonly month = signal('');
  protected readonly days = signal<readonly FreeDay[]>([]);
  protected readonly loadingDays = signal(false);
  protected readonly date = signal('');
  protected readonly time = signal('');
  protected readonly name = signal('');
  protected readonly phone = signal('');
  protected readonly email = signal('');
  protected readonly website = signal('');
  protected readonly tried = signal(false);
  protected readonly sending = signal(false);
  protected readonly error = signal('');
  private request: Subscription | null = null;

  protected readonly free = computed(() => new Set(this.days().map((d) => d.date)));
  protected readonly times = computed(
    () => this.days().find((d) => d.date === this.date())?.times ?? [],
  );
  /** Morning and afternoon apart: a long day is easier to read. */
  protected readonly parts = computed(() =>
    [
      { label: 'Por la mañana', times: this.times().filter((t) => t < '14:00') },
      { label: 'Por la tarde', times: this.times().filter((t) => t >= '14:00') },
    ].filter((part) => part.times.length > 0),
  );
  protected readonly nameProblem = computed(() => (this.name().trim() ? '' : 'Escribe tu nombre'));
  protected readonly phoneProblem = computed(() => {
    const phone = this.phone().trim();
    return phone.length >= PHONE_MIN_LENGTH && PHONE_RE.test(phone)
      ? ''
      : 'Escribe un teléfono válido';
  });
  protected readonly emailProblem = computed(() =>
    EMAIL_RE.test(this.email().trim()) ? '' : 'Escribe un email válido',
  );

  constructor() {
    effect(() => {
      const slug = this.slug();
      untracked(() => this.load(slug));
    });
  }

  private load(slug: string): void {
    this.state.set('loading');
    this.api.bookingPage(slug).subscribe({
      next: (page) => {
        this.page.set(page);
        this.state.set('ready');
        this.titles.setTitle(`Reservar cita · ${page.name}`);
        // An old address: the page stays, the bar shows the one in use.
        if (page.slug !== slug)
          void this.router.navigate(['/', `@${page.slug}`], { replaceUrl: true });
        if (page.services.length === 1) this.pickService(page.services[0]!);
      },
      error: (error: unknown) =>
        this.state.set(apiErrorCode(error) === 'not_found' ? 'missing' : 'failed'),
    });
  }

  protected price(service: OfferedService): string {
    if (service.priceCents === null) return '';
    return `${service.fromPrice ? 'desde ' : ''}${formatCents(service.priceCents)}`;
  }

  protected pickService(service: OfferedService): void {
    this.service.set(service);
    this.date.set('');
    this.time.set('');
    this.error.set('');
    // The first month with a free day opens by itself.
    this.loadMonth(this.page()!.from.slice(0, 7), true);
  }

  protected changeService(): void {
    this.request?.unsubscribe();
    this.service.set(null);
    this.date.set('');
    this.time.set('');
    this.error.set('');
  }

  /** `advance`: with nothing free in the month, goes on to the next one that may have something. */
  protected loadMonth(month: string, advance = false): void {
    const page = this.page()!;
    this.month.set(month);
    this.days.set([]);
    this.loadingDays.set(true);
    this.request?.unsubscribe();
    this.request = this.api
      .freeTimes(page.slug, {
        serviceId: this.service()!.id,
        ...monthRange(month, page.from, page.to),
      })
      .subscribe({
        next: (days) => {
          if (days.length === 0 && advance && month < page.to.slice(0, 7)) {
            this.loadMonth(shiftMonth(month, 1), true);
            return;
          }
          this.days.set(days);
          this.loadingDays.set(false);
          if (!days.some((d) => d.date === this.date() && d.times.includes(this.time()))) {
            this.time.set('');
          }
        },
        error: (error: unknown) => {
          this.loadingDays.set(false);
          this.error.set(apiErrorMessage(error, 'No se han podido cargar las horas libres'));
        },
      });
  }

  protected turnMonth(month: string): void {
    this.date.set('');
    this.time.set('');
    this.error.set('');
    this.loadMonth(month);
  }

  protected pickDay(date: string): void {
    this.date.set(date);
    this.time.set('');
    this.error.set('');
    this.reveal('#times-title');
  }

  protected pickTime(time: string): void {
    this.time.set(time);
    this.error.set('');
    this.reveal('#who-title');
  }

  /** On a phone the next step opens below the edge of the screen: bring it into view. */
  private reveal(selector: string): void {
    afterNextRender(
      () =>
        this.host.nativeElement.querySelector(selector)?.scrollIntoView?.({
          block: 'start',
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        }),
      { injector: this.injector },
    );
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.tried.set(true);
    if (this.nameProblem() || this.phoneProblem() || this.emailProblem() || this.sending()) return;
    const { slug } = this.page()!;
    this.sending.set(true);
    this.error.set('');
    this.api
      .book(slug, {
        serviceId: this.service()!.id,
        date: this.date(),
        time: this.time(),
        name: this.name().trim(),
        phone: this.phone().trim(),
        email: this.email().trim(),
        ...(this.website() && { website: this.website() }),
      })
      .subscribe({
        next: ({ token }) =>
          // Back does not return to a form already sent.
          void this.router.navigate(['/', `@${slug}`, 'cita', token], {
            queryParams: { nueva: 1 },
            replaceUrl: true,
          }),
        error: (error: unknown) => {
          this.sending.set(false);
          this.error.set(apiErrorMessage(error, 'No se ha podido reservar. Inténtalo otra vez.'));
          // Someone got there first: the times are read again, and what was typed stays.
          if (apiErrorCode(error) === 'time_taken') {
            this.time.set('');
            this.loadMonth(this.month());
          }
        },
      });
  }
}
