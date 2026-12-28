import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  DEFAULT_TIME_ZONE,
  addDays,
  floorToStep,
  fromMinutes,
  isAhead,
  isValidDateOnly,
  openingHours,
  todayIn,
  toMinutes,
  wallTimeIn,
  type Appointment,
  type AppointmentStatus,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { IfCan } from '../../core/auth/if-can';
import { apiErrorMessage } from '../../core/api/errors';
import {
  capital,
  dayParts,
  dayTitle,
  durationLabel,
  longDayLabel,
  weekDayLabel,
  weekLabel,
} from '../../core/day-labels';
import { WEEKDAY_HEADS } from '../../core/month-grid';
import { readStored, writeStored } from '../../core/storage';
import { AddButton } from '../../core/ui/add-button';
import { CardModal } from '../../core/ui/card-modal';
import { DayPicker } from '../../core/ui/day-picker';
import { Dropdown } from '../../core/ui/dropdown';
import { Icon } from '../../core/ui/icon';
import { NoticeService } from '../../core/ui/notice.service';
import { PageHeader } from '../../core/ui/page-header';
import { injectIsPhone, injectMediaQuery } from '../../core/ui/viewport';
import { AgendaDay } from './agenda-day';
import {
  AGENDA_VIEW_KEY,
  PX_PER_MINUTE,
  agendaHours,
  dayHoursLabel,
  fullness,
  itemTitle,
  placeAppointments,
  slotAt,
  timeSpan,
  weekDays,
  type AgendaView,
} from './agenda-logic';
import {
  AppointmentDialog,
  type AppointmentDraft,
  type NewAppointment,
} from './appointment-dialog';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { CloseDays } from './close-days';
import { DayHours } from './day-hours';
import { QuickAppointment } from './quick-appointment';
import { WeekHours } from './week-hours';

/** Bookings arrive from the public page at any moment: the agenda is read again this often. */
const REFRESH_MS = 60_000;

/** How long «Ocupar ahora» takes, for whoever walks in without an appointment. */
const WALK_IN_MINUTES = [15, 30, 45, 60];

/** Where a new appointment is being written, and how long it takes so far. */
interface Slot {
  date: string;
  time: string;
  minutes: number;
}

/**
 * The agenda: a day or a week on a grid of hours, with the closed time shaded. The head of each day
 * says when it opens and changes it, there and then. A press on a free spot writes an appointment in
 * it; «Ocupar ahora» takes the time of a walk-in in two presses. A phone shows a day as a list.
 */
@Component({
  selector: 'app-agenda-page',
  imports: [
    IfCan,
    AddButton,
    AgendaDay,
    AppointmentDialog,
    CardModal,
    CloseDays,
    DayHours,
    DayPicker,
    Dropdown,
    Icon,
    NgTemplateOutlet,
    PageHeader,
    QuickAppointment,
    RouterLink,
    WeekHours,
  ],
  providers: [AppointmentSettingsStore],
  host: { class: 'page', '(window:focus)': 'reload()' },
  styleUrl: './agenda-page.scss',
  templateUrl: './agenda-page.html',
})
export class AgendaPage {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);
  protected readonly store = inject(AppointmentSettingsStore);

  /** `?dia=2027-01-11` (the link in the emails) and `?nueva=1` (the palette). */
  readonly dia = input<string>();
  readonly nueva = input<string>();

  protected readonly px = PX_PER_MINUTE;
  protected readonly walkInMinutes = WALK_IN_MINUTES;
  protected readonly durationLabel = durationLabel;
  protected readonly timeSpan = timeSpan;
  protected readonly itemTitle = itemTitle;
  protected readonly longDay = longDayLabel;
  protected readonly dayTitle = dayTitle;

  protected readonly isPhone = injectIsPhone();
  /** Little room for the header: «Ocupar ahora» is an icon, so the actions stay next to the title. */
  protected readonly tight = injectMediaQuery('(width < 1320px)');
  protected readonly now = signal(wallTimeIn(DEFAULT_TIME_ZONE, new Date()));
  protected readonly today = computed(() => this.now().date);
  protected readonly date = signal(todayIn(DEFAULT_TIME_ZONE));
  private readonly chosenView = signal<AgendaView>(
    readStored(AGENDA_VIEW_KEY) === 'day' ? 'day' : 'week',
  );
  protected readonly view = computed<AgendaView>(() =>
    this.isPhone() ? 'day' : this.chosenView(),
  );

  private readonly items = signal<readonly Appointment[]>([]);
  /** The Monday of the week `items` are of; another one until the week on screen is read. */
  private readonly readWeek = signal('');
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly showCancelled = signal(false);

  /** What is open over the agenda. */
  protected readonly dialog = signal<AppointmentDraft | null>(null);
  protected readonly menuDay = signal('');
  protected readonly daySheet = signal(false);
  protected readonly weekHours = signal(false);
  /** The day to close, `''` for several still to pick. */
  protected readonly closing = signal<string | null>(null);
  protected readonly slot = signal<Slot | null>(null);
  /** «Nueva cita» without a slot: it offers the next free times. */
  protected readonly quick = signal(false);
  /** The press that closes what was open over the grid starts nothing on it. */
  private dismissing = false;

  /** The week is always read whole: the strip of a phone draws it, and the days turn at once. */
  protected readonly week = computed<readonly string[]>(() => weekDays(this.date()), {
    equal: (a, b) => a[0] === b[0],
  });
  private readonly days = computed(() => (this.view() === 'day' ? [this.date()] : this.week()));
  protected readonly pickerLabel = computed(() =>
    this.view() === 'week' ? weekLabel(this.week()) : '',
  );
  private readonly visible = computed(() => {
    const days = new Set(this.days());
    return this.items().filter((a) => days.has(a.date));
  });
  protected readonly cancelledCount = computed(
    () => this.visible().filter((a) => a.status === 'cancelled').length,
  );
  protected readonly pending = computed(() => this.items().filter((a) => a.status === 'pending'));
  protected readonly shown = computed(() =>
    this.showCancelled() ? this.visible() : this.visible().filter((a) => a.status !== 'cancelled'),
  );
  protected readonly hours = computed(() =>
    agendaHours(this.store.value(), this.days(), this.shown()),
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
    const settings = this.store.value();
    return this.days().map((day) => ({
      day,
      name: this.view() === 'day' ? dayTitle(day) : weekDayLabel(day),
      hours: dayHoursLabel(settings, day),
      open: openingHours(settings, day).map((r) => ({
        top: (toMinutes(r.start) - from) * PX_PER_MINUTE,
        height: (toMinutes(r.end) - toMinutes(r.start)) * PX_PER_MINUTE,
      })),
      placed: placeAppointments(
        this.shown().filter((a) => a.date === day),
        from,
      ),
    }));
  });
  /** The appointment being written, on the grid. */
  protected readonly ghost = computed(() => {
    const slot = this.slot();
    if (!slot) return null;
    const { from, to } = this.hours();
    const start = toMinutes(slot.time);
    return {
      day: slot.date,
      top: (start - from) * PX_PER_MINUTE,
      height: (Math.min(to, start + slot.minutes) - start) * PX_PER_MINUTE,
      span: timeSpan(slot),
    };
  });
  protected readonly slotTitle = computed(() => {
    const slot = this.slot();
    if (!slot) return 'Nueva cita';
    return `${dayInWeek(slot.date)}, ${timeSpan(slot)}`;
  });
  /** Where the line of the current time goes, or null outside the hours drawn. */
  protected readonly nowTop = computed(() => {
    const { from, to } = this.hours();
    const { minutes } = this.now();
    return minutes < from || minutes > to ? null : (minutes - from) * PX_PER_MINUTE;
  });

  // A phone: the day in a button, and its week in a strip that says how full each day is.
  protected readonly dayName = computed(() => {
    const name = dayInWeek(this.date());
    return this.date() === this.today() ? `Hoy, ${name.toLowerCase()}` : name;
  });
  protected readonly dayHours = computed(() => dayHoursLabel(this.store.value(), this.date()));
  protected readonly strip = computed(() =>
    this.week().map((day, i) => ({
      day,
      letter: WEEKDAY_HEADS[i]!.short,
      number: +day.slice(8),
      full: fullness(
        openingHours(this.store.value(), day),
        this.items().filter((a) => a.date === day),
      ),
    })),
  );

  constructor() {
    effect(() => {
      const dia = this.dia();
      if (dia && isValidDateOnly(dia)) this.date.set(dia);
    });
    effect(() => {
      if (this.nueva()) untracked(() => this.openNew());
    });
    // The first time there is one thing to say before anything else: when it opens.
    effect(() => {
      if (this.store.loaded() && !untracked(this.store.value).scheduled) this.weekHours.set(true);
    });
    effect((onCleanup) => {
      const week = this.week();
      this.loading.set(true);
      const request = this.fetch(week);
      onCleanup(() => request.unsubscribe());
    });
    effect((onCleanup) => {
      const timer = setInterval(() => {
        if (document.visibilityState !== 'hidden') this.reload();
      }, REFRESH_MS);
      onCleanup(() => clearInterval(timer));
    });
  }

  private fetch(week: readonly string[]) {
    return this.api.appointments({ from: week[0]!, to: week.at(-1)! }).subscribe({
      next: (items) => {
        // An answer for days no longer on screen is dropped.
        if (untracked(this.week)[0] !== week[0]) return;
        this.items.set(items);
        this.readWeek.set(week[0]!);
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
    this.store.refresh();
    this.fetch(this.week());
  }

  /** Reads the agenda again on `day`; another week is read by itself. */
  private reloadOn(day: string): void {
    const [monday] = this.week();
    this.date.set(day);
    if (this.week()[0] === monday) this.reload();
  }

  protected of(day: string): readonly Appointment[] {
    return this.items().filter((a) => a.date === day);
  }

  protected setView(view: AgendaView): void {
    this.chosenView.set(view);
    writeStored(AGENDA_VIEW_KEY, view);
  }

  protected openDay(day: string): void {
    this.date.set(day);
    this.setView('day');
  }

  protected turnWeek(weeks: number): void {
    this.date.update((date) => addDays(date, 7 * weeks));
  }

  protected openNew(): void {
    this.slot.set(null);
    this.quick.set(true);
  }

  protected takeSlot(date: string, time: string): void {
    this.slot.set({ date, time, minutes: this.store.value().services[0]?.minutes ?? 30 });
  }

  protected setSlotMinutes(minutes: number): void {
    this.slot.update((slot) => slot && { ...slot, minutes });
  }

  /** The whole dialog, with what was written in the quick form. */
  protected writeMore(draft: NewAppointment): void {
    this.leaveQuick();
    this.dialog.set(draft);
  }

  protected leaveQuick(): void {
    this.slot.set(null);
    this.quick.set(false);
  }

  protected pressGrid(): void {
    this.dismissing = this.slot() !== null || this.menuDay() !== '';
  }

  /** A press on the free part of a column: an appointment at that slot. */
  protected pressColumn(event: MouseEvent, day: string): void {
    if (this.dismissing) return;
    const column = event.currentTarget as HTMLElement;
    const y = event.clientY - column.getBoundingClientRect().top;
    const minutes = this.hours().from + y / PX_PER_MINUTE;
    this.takeSlot(day, slotAt(minutes, this.store.value().rules.slotMinutes));
  }

  protected openItem(event: Event, item: Appointment): void {
    event.stopPropagation();
    this.dialog.set({ item });
  }

  protected mark({ item, status }: { item: Appointment; status: AppointmentStatus }): void {
    this.api.setAppointmentStatus(item.id, status).subscribe({
      next: () => {
        this.notices.done(
          status === 'done' ? `Cita de ${item.name} atendida.` : `${item.name} no vino.`,
        );
        this.reload();
      },
      error: (error: unknown) => this.error.set(apiErrorMessage(error)),
    });
  }

  /**
   * Closes a day at once, or asks first what to do with its appointments. With the week not read
   * yet nobody knows whether there are any, so the dialog looks.
   */
  protected closeDay(day: string): void {
    this.daySheet.set(false);
    const read = this.readWeek() === this.week()[0];
    if (!read || this.of(day).some((a) => isAhead(a, this.now()))) {
      this.closing.set(day);
      return;
    }
    this.store.closeDays({ from: day, to: day, cancel: false }, () =>
      this.notices.done(`${dayTitle(day)}: cerrado.`),
    );
  }

  protected walkIn(minutes: number): void {
    const now = wallTimeIn(DEFAULT_TIME_ZONE, new Date());
    const start = floorToStep(now.minutes);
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
          this.reloadOn(now.date);
        },
        error: (error: unknown) => this.error.set(apiErrorMessage(error)),
      });
  }

  protected saved(day: string | null): void {
    this.dialog.set(null);
    this.leaveQuick();
    this.reloadOn(day && !this.days().includes(day) ? day : this.date());
  }
}

/** «Jueves 7», for a day whose month is already on screen. */
function dayInWeek(date: string): string {
  const { weekday, day } = dayParts(date);
  return `${capital(weekday)} ${day}`;
}
