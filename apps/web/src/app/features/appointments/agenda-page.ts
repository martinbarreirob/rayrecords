import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  DEFAULT_APPOINTMENT_SETTINGS,
  DEFAULT_TIME_ZONE,
  exceptionOn,
  fromMinutes,
  isValidDateOnly,
  openingHours,
  todayIn,
  toMinutes,
  wallTimeIn,
  type Appointment,
  type AppointmentSettings,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { readStored, writeStored } from '../../core/storage';
import { AddButton } from '../../core/ui/add-button';
import { Dropdown } from '../../core/ui/dropdown';
import { Icon } from '../../core/ui/icon';
import { NoticeService } from '../../core/ui/notice.service';
import { PageHeader } from '../../core/ui/page-header';
import { injectIsPhone } from '../../core/ui/viewport';
import { DayPicker } from '../restaurant/day-picker';
import { longDayLabel, shortDayLabel } from '../restaurant/reservations-logic';
import {
  AGENDA_VIEW_KEY,
  PX_PER_MINUTE,
  agendaDays,
  agendaHours,
  durationLabel,
  itemTitle,
  placeAppointments,
  slotAt,
  timeSpan,
  type AgendaView,
} from './agenda-logic';
import { AppointmentDialog, type AppointmentDraft } from './appointment-dialog';

/** Bookings arrive from the public page at any moment: the agenda is read again this often. */
const REFRESH_MS = 60_000;

/** How long «Ocupar ahora» takes, for whoever walks in without an appointment. */
const WALK_IN_MINUTES = [15, 30, 45, 60];

/**
 * The agenda: a day or a week on a grid of hours, with the closed time shaded. A press on a free
 * spot starts an appointment there; «Ocupar ahora» takes the time of a walk-in in two presses. A
 * phone shows one day.
 */
@Component({
  selector: 'app-agenda-page',
  imports: [
    AddButton,
    AppointmentDialog,
    DayPicker,
    Dropdown,
    Icon,
    NgTemplateOutlet,
    PageHeader,
    RouterLink,
  ],
  host: { class: 'page', '(window:focus)': 'reload()' },
  styleUrl: './agenda-page.scss',
  templateUrl: './agenda-page.html',
})
export class AgendaPage {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);

  /** `?dia=2027-01-11` (the link in the emails) and `?nueva=1` (the palette). */
  readonly dia = input<string>();
  readonly nueva = input<string>();

  protected readonly px = PX_PER_MINUTE;
  protected readonly walkInMinutes = WALK_IN_MINUTES;
  protected readonly durationLabel = durationLabel;
  protected readonly timeSpan = timeSpan;
  protected readonly itemTitle = itemTitle;
  protected readonly shortDay = shortDayLabel;
  protected readonly longDay = longDayLabel;

  protected readonly isPhone = injectIsPhone();
  private readonly now = signal(wallTimeIn(DEFAULT_TIME_ZONE, new Date()));
  protected readonly today = computed(() => this.now().date);
  protected readonly date = signal(todayIn(DEFAULT_TIME_ZONE));
  private readonly chosenView = signal<AgendaView>(
    readStored(AGENDA_VIEW_KEY) === 'day' ? 'day' : 'week',
  );
  protected readonly view = computed<AgendaView>(() =>
    this.isPhone() ? 'day' : this.chosenView(),
  );

  protected readonly settings = signal<AppointmentSettings | null>(null);
  private readonly items = signal<readonly Appointment[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly showCancelled = signal(false);
  protected readonly dialog = signal<AppointmentDraft | null>(null);

  protected readonly days = computed(() => agendaDays(this.date(), this.view()));
  protected readonly cancelledCount = computed(
    () => this.items().filter((a) => a.status === 'cancelled').length,
  );
  protected readonly pending = computed(() => this.items().filter((a) => a.status === 'pending'));
  private readonly shown = computed(() =>
    this.showCancelled() ? this.items() : this.items().filter((a) => a.status !== 'cancelled'),
  );
  private readonly schedule = computed(() => this.settings() ?? DEFAULT_APPOINTMENT_SETTINGS);
  protected readonly hours = computed(() =>
    agendaHours(this.schedule(), this.days(), this.shown()),
  );
  protected readonly gridHeight = computed(
    () => (this.hours().to - this.hours().from) * PX_PER_MINUTE,
  );
  protected readonly marks = computed(() => {
    const { from, to } = this.hours();
    return Array.from({ length: (to - from) / 60 }, (_, i) => ({
      label: fromMinutes(from + i * 60),
      top: i * 60 * PX_PER_MINUTE,
    }));
  });
  protected readonly columns = computed(() => {
    const { from } = this.hours();
    return this.days().map((day) => ({
      day,
      note: exceptionOn(this.schedule(), day)?.label ?? '',
      open: openingHours(this.schedule(), day).map((r) => ({
        top: (toMinutes(r.start) - from) * PX_PER_MINUTE,
        height: (toMinutes(r.end) - toMinutes(r.start)) * PX_PER_MINUTE,
      })),
      placed: placeAppointments(
        this.shown().filter((a) => a.date === day),
        from,
      ),
    }));
  });
  /** Where the line of the current time goes, or null outside the hours drawn. */
  protected readonly nowTop = computed(() => {
    const { from, to } = this.hours();
    const { minutes } = this.now();
    return minutes < from || minutes > to ? null : (minutes - from) * PX_PER_MINUTE;
  });

  constructor() {
    this.api.appointmentSettings().subscribe({
      next: (settings) => this.settings.set(settings),
      error: (error: unknown) => this.error.set(apiErrorMessage(error)),
    });
    effect(() => {
      const dia = this.dia();
      if (dia && isValidDateOnly(dia)) this.date.set(dia);
    });
    effect(() => {
      if (this.nueva()) untracked(() => this.openNew());
    });
    effect((onCleanup) => {
      const days = this.days();
      this.loading.set(true);
      const request = this.fetch(days);
      onCleanup(() => request.unsubscribe());
    });
    effect((onCleanup) => {
      const timer = setInterval(() => {
        if (document.visibilityState !== 'hidden') this.reload();
      }, REFRESH_MS);
      onCleanup(() => clearInterval(timer));
    });
  }

  private fetch(days: readonly string[]) {
    return this.api.appointments({ from: days[0]!, to: days.at(-1)! }).subscribe({
      next: (items) => {
        // An answer for days no longer on screen is dropped.
        if (untracked(this.days)[0] !== days[0]) return;
        this.items.set(items);
        this.loading.set(false);
        this.error.set('');
      },
      error: (error: unknown) => {
        this.loading.set(false);
        this.error.set(apiErrorMessage(error, 'No se ha podido cargar la agenda'));
      },
    });
  }

  protected reload(): void {
    this.now.set(wallTimeIn(DEFAULT_TIME_ZONE, new Date()));
    this.fetch(this.days());
  }

  protected setView(view: AgendaView): void {
    this.chosenView.set(view);
    writeStored(AGENDA_VIEW_KEY, view);
  }

  protected openDay(day: string): void {
    this.date.set(day);
    this.setView('day');
  }

  protected openNew(time = ''): void {
    this.dialog.set({ date: this.date(), time });
  }

  /** A press on the free part of a column: an appointment at that slot. */
  protected pressColumn(event: MouseEvent, day: string): void {
    const column = event.currentTarget as HTMLElement;
    const y = event.clientY - column.getBoundingClientRect().top;
    const minutes = this.hours().from + y / PX_PER_MINUTE;
    this.dialog.set({ date: day, time: slotAt(minutes, this.schedule().rules.slotMinutes) });
  }

  protected openItem(event: Event, item: Appointment): void {
    event.stopPropagation();
    this.dialog.set({ item });
  }

  protected walkIn(minutes: number): void {
    const now = wallTimeIn(DEFAULT_TIME_ZONE, new Date());
    const start = now.minutes - (now.minutes % 5);
    this.api
      .createAppointment({
        kind: 'block',
        date: now.date,
        time: fromMinutes(start),
        minutes,
        name: 'Sin cita',
      })
      .subscribe({
        next: () => {
          this.notices.done(`Ocupado hasta las ${fromMinutes(start + minutes)}.`);
          this.date.set(now.date);
          this.reload();
        },
        error: (error: unknown) => this.error.set(apiErrorMessage(error)),
      });
  }

  protected saved(day: string | null): void {
    this.dialog.set(null);
    if (day && !this.days().includes(day)) this.date.set(day);
    else this.reload();
  }
}
