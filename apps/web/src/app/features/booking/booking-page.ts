import { Location, NgTemplateOutlet } from '@angular/common';
import {
  ApplicationRef,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import {
  addDays,
  bookingPath,
  monthOf,
  type FreeDay,
  type PublicBookingPage,
  type PublicBookingResult,
} from '@rayrecords/shared';
import { Subscription, forkJoin, of, timer } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorCode, apiErrorMessage } from '../../core/api/errors';
import { AuthStore } from '../../core/auth/auth.store';
import { BREAKPOINTS } from '../../core/ui/breakpoints';
import { CardModal } from '../../core/ui/card-modal';
import { Icon } from '../../core/ui/icon';
import { MonthCalendar } from '../../core/ui/month-calendar';
import { pageScrollTop, scrollPageTo } from '../../core/ui/page-scroll';
import { GLIDE } from '../../core/ui/smooth-height';
import { canTransition, viewTransition } from '../../core/ui/view-transition';
import { injectIsPhone, injectMediaQuery } from '../../core/ui/viewport';
import {
  STRIP_DAYS,
  fullDay,
  monthRange,
  serviceDetail,
  shortWhen,
  stripStart,
} from './booking-logic';
import { BusinessHead } from './business-head';
import { ClientForm, NO_CONTACT, type Contact } from './client-form';
import { DayStrip } from './day-strip';
import { FreeDays, type Stretch } from './free-days';
import { FreeTimes } from './free-times';
import { ServiceOffers, type OfferedService } from './service-offers';

/**
 * The public page of a business (`/:slug`). A client picks a service, a day and a time with room for it
 * on one screen; a card comes up with the three and leads to their contact data (`?paso=datos`, so that
 * the back of the browser returns to the times), and they end at the page of their own appointment.
 */
@Component({
  selector: 'app-booking-page',
  imports: [
    BusinessHead,
    CardModal,
    ClientForm,
    DayStrip,
    FreeTimes,
    Icon,
    MonthCalendar,
    NgTemplateOutlet,
    RouterLink,
    ServiceOffers,
  ],
  providers: [FreeDays],
  styleUrl: './booking-page.scss',
  templateUrl: './booking-page.html',
})
export class BookingPageView {
  private readonly api = inject(ApiClient);
  private readonly app = inject(ApplicationRef);
  private readonly days = inject(FreeDays);
  private readonly destroyRef = inject(DestroyRef);
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly titles = inject(Title);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly slug = input.required<string>();
  /** `datos`: the contact data, once there is a time to book. */
  readonly paso = input<string>();
  /** A user of the app who mistyped the address of a screen. */
  protected readonly signedIn = inject(AuthStore).user;

  /** A phone picks the service in a sheet; the rest have the room to show them all. */
  protected readonly phone = injectIsPhone();
  protected readonly wide = injectMediaQuery(`(width >= ${BREAKPOINTS.laptop}px)`);

  protected readonly page = signal<PublicBookingPage | null>(null);
  protected readonly privacyPath = computed(() => bookingPath(this.slug(), 'privacidad'));
  protected readonly state = signal<'loading' | 'ready' | 'missing' | 'failed'>('loading');
  protected readonly step = signal<'pick' | 'form'>('pick');

  protected readonly service = signal<OfferedService | null>(null);
  /** The day on screen; it stays while the times of another service are read. */
  protected readonly shown = signal<FreeDay | null>(null);
  protected readonly time = signal('');
  protected readonly loading = signal(false);
  /** What went wrong with the times. */
  protected readonly problem = signal('');

  /** The first day of the strip. */
  protected readonly strip = signal('');

  protected readonly sheet = signal<'' | 'service' | 'calendar'>('');
  /** The page steps back while a sheet is over it, around the middle of what is in sight. */
  protected readonly behind = signal(false);
  protected readonly middle = signal<string | null>(null);
  protected readonly month = signal('');

  protected readonly contact = signal<Contact>(NO_CONTACT);
  protected readonly sending = signal(false);
  protected readonly error = signal('');

  protected readonly free = computed(() => new Set(this.days.days().keys()));
  /** Those of the calendar: none until they are of the chosen service. */
  protected readonly pickable = computed(() => (this.loading() ? new Set<string>() : this.free()));
  protected readonly bookable = computed(() => {
    const page = this.page();
    return !!page?.accepting && page.services.length > 0;
  });
  protected readonly callInstead = computed(() => {
    const phone = this.page()?.phone;
    return phone ? `Llama al ${phone} para pedir cita.` : '';
  });
  /** The client is on the service, the day and the time, which end in the card at the foot. */
  protected readonly choosing = computed(
    () => this.state() === 'ready' && this.step() === 'pick' && this.bookable(),
  );
  protected readonly detail = computed(() => {
    const service = this.service();
    return service ? serviceDetail(service) : '';
  });
  protected readonly lastStrip = computed(
    () => addDays(this.strip(), STRIP_DAYS) > this.page()!.to,
  );
  private readonly monthDays = computed(() =>
    monthRange(this.month(), this.page()!.from, this.page()!.to),
  );
  protected readonly monthStatus = computed(() => {
    const { from, to } = this.monthDays();
    if (this.loading() || !this.days.has(from) || !this.days.has(to))
      return this.problem() || 'Buscando horas libres…';
    const some = [...this.free()].some((date) => from <= date && date <= to);
    return some ? '' : 'No quedan horas libres este mes.';
  });
  /** What the client has chosen, whole; `null` until nothing is missing. */
  protected readonly choice = computed(() => {
    const [service, shown, time, page] = [this.service(), this.shown(), this.time(), this.page()];
    if (!service || !shown || !time || !page) return null;
    return {
      when: shortWhen(shown.date, time, page.from),
      day: fullDay(shown.date, page.from),
      time,
      what: `${service.name} · ${serviceDetail(service)}`,
    };
  });
  /** The card at the foot leaves with what it said. */
  protected readonly lastChoice = linkedSignal<
    ReturnType<typeof this.choice>,
    ReturnType<typeof this.choice>
  >({
    source: () => this.choice(),
    computation: (choice, last) => choice ?? last?.value ?? null,
  });

  /** The requests of the chosen service: another one cancels them. */
  private reading = new Subscription();
  /** The last step asked for; `step` follows when the transition starts. */
  private going: 'pick' | 'form' = 'pick';
  /** Where the page was when it went on to the form. */
  private scrolled = 0;

  constructor() {
    effect(() => {
      const slug = this.slug();
      untracked(() => {
        // From an old address to the one in use: the page is already here.
        if (slug !== this.page()?.slug) this.load(slug);
      });
    });
    effect(() => {
      const form = this.paso() === 'datos';
      untracked(() => this.goTo(form ? 'form' : 'pick'));
    });
    this.destroyRef.onDestroy(() => this.reading.unsubscribe());
  }

  private load(slug: string): void {
    this.state.set('loading');
    this.api
      .bookingPage(slug)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.page.set(page);
          this.strip.set(page.from);
          this.state.set('ready');
          this.titles.setTitle(`Reservar cita · ${page.name}`);
          // An old address: the page stays, the bar shows the one in use.
          if (page.slug !== slug)
            void this.router.navigate([bookingPath(page.slug)], { replaceUrl: true });
          // The first service comes chosen, on its first day with room: most only have to pick a time.
          if (this.bookable()) this.pickService(page.services[0]!.id);
        },
        error: (error: unknown) =>
          this.state.set(apiErrorCode(error) === 'not_found' ? 'missing' : 'failed'),
      });
  }

  // The service, the day and the time

  /** Another service takes the time away, since its times are others; the day stays if it has room. */
  protected pickService(id: string): void {
    if (id === this.service()?.id) return;
    this.service.set(this.page()!.services.find((s) => s.id === id)!);
    this.days.use(id);
    this.settle();
  }

  /** Reads the times again: some may have been taken. */
  protected refresh(): void {
    this.days.forget();
    this.settle();
  }

  /** Stays on the day on screen if it has room or, if not, goes to the first that does. */
  private settle(): void {
    const { from } = this.page()!;
    const date = this.shown()?.date ?? from;
    this.time.set('');
    this.problem.set('');
    this.reading.unsubscribe();
    this.reading = new Subscription();
    this.loading.set(true);
    this.read(date, () => (this.free().has(date) ? this.show(date) : this.showFirst(from)));
  }

  /** The first day with room since `date`, however far ahead. */
  private showFirst(date: string): void {
    this.read(date, ({ days, to }) => {
      if (days[0]) this.show(days[0].date);
      else if (to < this.page()!.to) this.showFirst(addDays(to, 1));
      else {
        this.shown.set(null);
        this.loading.set(false);
      }
    });
  }

  private read(date: string, then?: (stretch: Stretch) => void): void {
    this.reading.add(
      this.days.load(date, this.page()!).subscribe({
        next: then,
        error: (error: unknown) => {
          // Without its times, the ones on screen are those of another service.
          if (this.free().size === 0) this.shown.set(null);
          this.loading.set(false);
          this.problem.set(apiErrorMessage(error, 'No se han podido cargar las horas libres'));
        },
      }),
    );
  }

  private show(date: string): void {
    this.shown.set(this.days.days().get(date)!);
    this.loading.set(false);
    this.turnTo(stripStart(date, this.page()!.from));
  }

  protected pickDay(date: string): void {
    if (date === this.shown()?.date) return;
    this.time.set('');
    this.problem.set('');
    this.show(date);
  }

  protected pickTime(time: string): void {
    this.time.set(time);
    this.problem.set('');
  }

  protected turn(by: 1 | -1): void {
    this.turnTo(addDays(this.strip(), by * STRIP_DAYS));
  }

  private turnTo(start: string): void {
    const { to } = this.page()!;
    const end = addDays(start, STRIP_DAYS - 1);
    this.strip.set(start);
    this.read(start);
    this.read(end < to ? end : to);
  }

  // What opens over the page

  protected openSheet(sheet: 'service' | 'calendar'): void {
    this.middle.set(`50% ${pageScrollTop() + innerHeight / 2}px`);
    this.behind.set(true);
    this.sheet.set(sheet);
    if (sheet === 'calendar') this.turnMonth(monthOf(this.shown()?.date ?? this.page()!.from));
  }

  protected turnMonth(month: string): void {
    this.month.set(month);
    // Without a day on screen, it is still why there is none.
    if (this.shown()) this.problem.set('');
    this.read(this.monthDays().from);
    this.read(this.monthDays().to);
  }

  // From the times to the form and back

  protected toForm(): void {
    this.error.set('');
    // The page of the appointment, ready for when it is booked.
    void import('./booked-page');
    void this.router.navigate([bookingPath(this.slug())], { queryParams: { paso: 'datos' } });
  }

  protected toTimes(): void {
    this.location.back();
  }

  private goTo(step: 'pick' | 'form'): void {
    if (step === 'form' && !this.choice()) {
      // The page was loaded again, and what had been chosen is gone.
      void this.router.navigate([bookingPath(this.slug())], { replaceUrl: true });
      return;
    }
    if (step === this.going) return;
    this.going = step;
    if (step === 'form') this.scrolled = pageScrollTop();
    // Not in the effect that asks for it: it draws the page.
    queueMicrotask(() =>
      viewTransition(() => {
        this.step.set(step);
        this.app.tick();
        scrollPageTo(step === 'form' ? 0 : this.scrolled);
        this.host.querySelector<HTMLElement>('[data-step]')?.focus({ preventScroll: true });
      }, 'booking'),
    );
  }

  protected send(): void {
    const { slug } = this.page()!;
    const { name, phone, email, website } = this.contact();
    this.sending.set(true);
    this.error.set('');
    const booked = this.api.book(slug, {
      serviceId: this.service()!.id,
      date: this.shown()!.date,
      time: this.time(),
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      ...(website && { website }),
    });
    // The answer waits for the button to become a disc.
    const sealed = canTransition() ? timer(GLIDE.duration) : of(0);
    // It is not cancelled on leaving: once booked, the client has to know.
    forkJoin([booked, sealed]).subscribe({
      next: ([result]) => this.finish(slug, result),
      error: (error: unknown) => {
        this.sending.set(false);
        const message = apiErrorMessage(error, 'No se ha podido reservar. Inténtalo otra vez.');
        if (apiErrorCode(error) !== 'time_taken') {
          this.error.set(message);
          return;
        }
        // Someone got there first: back to the times, read again; what was typed stays.
        this.refresh();
        this.problem.set(message);
        // Unless the back of the browser went first.
        if (this.step() === 'form') this.toTimes();
      },
    });
  }

  private finish(slug: string, { token, appointment }: PublicBookingResult): void {
    viewTransition(async () => {
      // Back does not return to a form already sent.
      await this.router.navigate([bookingPath(slug, 'cita', token)], {
        queryParams: { nueva: 1 },
        replaceUrl: true,
        info: { appointment },
      });
      this.app.tick();
    }, 'booking');
  }
}
