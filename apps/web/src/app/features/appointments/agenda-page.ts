import { NgTemplateOutlet } from '@angular/common';
import {
  ApplicationRef,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  DEFAULT_TIME_ZONE,
  MORNING,
  TEAM_SECTION,
  addDays,
  floorToStep,
  fromMinutes,
  isAhead,
  isValidDateOnly,
  openingHours,
  setDay,
  stayAt,
  todayIn,
  wallTimeIn,
  weekdayIndex,
  type Appointment,
  type AppointmentStaff,
  type AppointmentStatus,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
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
import { countLabel, formatCents } from '../../core/format';
import { readStored, writeStored } from '../../core/storage';
import { AddButton } from '../../core/ui/add-button';
import { CardModal } from '../../core/ui/card-modal';
import { DayPicker } from '../../core/ui/day-picker';
import { Dropdown } from '../../core/ui/dropdown';
import { FitViewport } from '../../core/ui/fit-viewport';
import { Icon } from '../../core/ui/icon';
import { NoticeService } from '../../core/ui/notice.service';
import { PageHeader } from '../../core/ui/page-header';
import { viewTransition } from '../../core/ui/view-transition';
import { injectIsPhone, injectMediaQuery } from '../../core/ui/viewport';
import { AgendaDay } from './agenda-day';
import {
  AGENDA_VIEW_KEY,
  agendaHours,
  countAppointments,
  dayAgendas,
  dayHoursLabel,
  daySummary,
  freeMinutes,
  fullness,
  gone,
  hourCells,
  itemTitle,
  mergeRanges,
  percentOf,
  placeAppointments,
  slotAt,
  span,
  staffState,
  timeSpan,
  weekDays,
  type AgendaView,
  type DayAgenda,
  type HourCell,
  type StaffState,
} from './agenda-logic';
import {
  AppointmentDialog,
  type AppointmentDraft,
  type NewAppointment,
} from './appointment-dialog';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { AppointmentSheet } from './appointment-sheet';
import { CloseDays } from './close-days';
import { DayHours } from './day-hours';
import { HourCellView } from './hour-cell';
import { QuickAppointment, type Spot, type SpotStay } from './quick-appointment';
import { StaffAvatar } from './staff-avatar';
import { WeekHours } from './week-hours';
import { WeekSummary } from './week-summary';

/** Bookings arrive from the public page at any moment: the agenda is read again this often. */
const REFRESH_MS = 60_000;

/** How long «Ocupar ahora» takes, for whoever walks in without an appointment. */
const WALK_IN_MINUTES = [15, 30, 45, 60];

/** Where a new appointment is being written, and how long it takes so far. */
type Slot = Spot & { minutes: number };

/** A column of the grid: a day or, in the day of a team, one of its people. */
interface Column {
  key: string;
  day: string;
  /** Whose it is, when it is of one of several people. */
  agenda: DayAgenda | null;
  /** The hours of the day with everybody in them, in the week of a team. */
  cells: readonly HourCell[] | null;
  agendas: readonly DayAgenda[];
}

/**
 * The agenda: a day or a week on a grid of hours, with the closed time shaded. The gear of each day
 * changes the hours it offers, there and then. A press on a free spot writes an appointment in it;
 * «Ocupar ahora» takes the time of a walk-in in two presses. A phone shows a day as a list and the
 * week as a summary.
 *
 * It is of one person or of a team (`AppointmentSettingsStore.team`). In a team the day has a column
 * for each person, and the week says how many appointments there are in each hour, which opens to
 * read them; with one person picked it is as the agenda of one, with theirs.
 */
@Component({
  selector: 'app-agenda-page',
  imports: [
    IfCan,
    AddButton,
    AgendaDay,
    AppointmentDialog,
    AppointmentSheet,
    CardModal,
    CloseDays,
    DayHours,
    DayPicker,
    Dropdown,
    FitViewport,
    HourCellView,
    Icon,
    NgTemplateOutlet,
    PageHeader,
    QuickAppointment,
    RouterLink,
    StaffAvatar,
    WeekHours,
    WeekSummary,
  ],
  providers: [AppointmentSettingsStore],
  host: { class: 'page', '(window:focus)': 'reload()' },
  styleUrl: './agenda-page.scss',
  templateUrl: './agenda-page.html',
})
export class AgendaPage {
  private readonly app = inject(ApplicationRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);
  private readonly auth = inject(AuthStore);
  protected readonly store = inject(AppointmentSettingsStore);

  /** `?dia=2027-01-11` (the link in the emails) and `?nueva=1` (the palette). */
  readonly dia = input<string>();
  readonly nueva = input<string>();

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
  /** A phone always opens on the day; its week is only a summary. */
  private readonly phoneView = signal<AgendaView>('day');
  protected readonly view = computed<AgendaView>(() =>
    this.isPhone() ? this.phoneView() : this.chosenView(),
  );

  /** Whose agenda is on screen in a team: one of its people, or `null` for everybody. */
  private readonly personId = signal('');
  protected readonly person = computed(() => this.store.personOf(this.personId()) ?? null);
  protected readonly everyone = computed(() => this.store.team() && !this.person());
  /** The account is of a team, and nobody has been added to it. */
  protected readonly canAddPeople = computed(
    () => this.auth.can(TEAM_SECTION) && this.store.value().staff.length === 0,
  );
  private readonly people = computed<readonly AppointmentStaff[]>(() => {
    const person = this.person();
    return person ? [person] : this.store.people();
  });

  /** Everything in the week, whoever it is of: a form looks there for room. */
  protected readonly items = signal<readonly Appointment[]>([]);
  /** The Monday of the week `items` are of; another one until the week on screen is read. */
  private readonly readWeek = signal('');
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly showCancelled = signal(false);

  /** What is open over the agenda. */
  protected readonly dialog = signal<AppointmentDraft | null>(null);
  /** An appointment pressed on a phone. */
  protected readonly sheet = signal<Appointment | null>(null);
  /** The hour of the week of a team that is open. */
  protected readonly hourOpen = signal<{ day: string; hour: number } | null>(null);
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
  protected readonly pickerLabel = computed(() => weekLabel(this.week()));
  /** Of whoever is on screen. */
  private readonly own = computed(() => {
    const person = this.person();
    return person ? this.items().filter((a) => a.staffId === person.id) : this.items();
  });
  private readonly visible = computed(() => this.itemsOn(this.days()));
  /** The days of `items`, once they are read. */
  protected readonly readDays = computed(() =>
    this.readWeek() === this.week()[0] ? this.week() : [],
  );
  protected readonly cancelledCount = computed(
    () => this.visible().filter((a) => a.status === 'cancelled').length,
  );
  /** The row of chips keeps its place on the days of the week that have none. */
  protected readonly cancelledInWeek = computed(() =>
    this.itemsOn(this.isPhone() ? this.days() : this.week()).some((a) => a.status === 'cancelled'),
  );
  protected readonly pending = computed(() => this.own().filter((a) => a.status === 'pending'));
  /** Each day of the week, with the agendas of whoever is on screen. */
  protected readonly weekAgendas = computed(() => {
    const settings = this.store.value();
    const items = this.unlessCancelled(this.items());
    return this.week().map((day) => ({
      day,
      agendas: dayAgendas({
        settings,
        people: this.people(),
        whole: this.everyone(),
        items,
        day,
      }),
    }));
  });
  protected readonly dayAgendas = computed(
    () => this.weekAgendas().find((d) => d.day === this.date())!.agendas,
  );
  /**
   * The hours drawn, with room for the appointment being written. They are those of the week in either
   * view, so an hour is at the same height in a day as in its week.
   */
  protected readonly hours = computed(
    () => {
      const slot = this.slot();
      const agendas = this.weekAgendas().flatMap((d) => d.agendas);
      return agendaHours(
        agendas.flatMap((a) => a.ranges),
        [...agendas.flatMap((a) => a.items), ...(slot ? [slot] : [])],
      );
    },
    // Most changes leave them as they were, and with them the whole grid.
    { equal: (a, b) => a.from === b.from && a.to === b.to },
  );
  /** The columns of the grid: the days, or the people of the day in a team. */
  private readonly layout = computed<Column[]>(() => {
    if (this.view() === 'week') {
      const everyone = this.everyone();
      const least = this.store.least();
      return this.weekAgendas().map(({ day, agendas }) => ({
        key: day,
        day,
        agenda: null,
        agendas,
        cells: everyone
          ? hourCells({ agendas, hours: this.hours(), day, now: this.now(), least })
          : null,
      }));
    }
    const day = this.date();
    const agendas = this.dayAgendas();
    if (!this.store.team()) return [{ key: day, day, agenda: null, agendas, cells: null }];
    return agendas
      .filter((a) => a.ranges.length > 0 || a.items.length > 0)
      .map((agenda) => ({
        key: agenda.person?.id ?? '',
        day,
        agenda,
        agendas: [agenda],
        cells: null,
      }));
  });
  protected readonly marks = computed(() => {
    const { from, to } = this.hours();
    // The last one says when the day ends.
    return Array.from({ length: (to - from) / 60 + 1 }, (_, i) => ({
      label: fromMinutes(from + i * 60),
      top: percentOf(this.hours(), from + i * 60),
    }));
  });
  protected readonly columns = computed(() => {
    const hours = this.hours();
    const settings = this.store.value();
    return this.layout().map(({ key, day, agenda, agendas, cells }) => {
      const from = gone(day, this.now());
      const person = agenda?.person;
      return {
        key,
        day,
        person: agenda && { person, name: person?.name ?? 'Otros' },
        hours: agenda && person ? dayHoursLabel(settings, day, person) : 'Ya no están',
        name: weekDayLabel(day),
        label: agenda ? `${person?.name ?? 'Otros'}, ${longDayLabel(day)}` : longDayLabel(day),
        open: mergeRanges(agendas.flatMap((a) => a.ranges)).map((stay) => span(hours, stay)),
        placed: cells
          ? []
          : placeAppointments(agendas.flatMap((a) => a.items)).map((p) => ({
              ...p,
              ...span(hours, p.stay),
              past: p.stay.end <= from,
              side: this.sideOf(p.item),
            })),
        cells: cells?.map((cell) => ({
          ...cell,
          ...span(hours, { start: cell.hour, end: cell.hour + 60 }),
        })),
      };
    });
  });
  /** Why a day has nothing to draw: it is closed, or it is nobody's turn. */
  protected readonly shut = computed(() => {
    if (this.view() !== 'day' || this.slot()) return '';
    if (this.dayAgendas().some((a) => a.ranges.length > 0 || a.items.length > 0)) return '';
    return openingHours(this.store.value(), this.date()).length === 0 ? 'closed' : 'nobody';
  });
  /** How tall an hour is drawn, for the names that fit in it. */
  protected readonly hourHeight = signal(72);
  /** The days over the day on screen. */
  protected readonly cards = computed(() =>
    this.weekAgendas().map(({ day, agendas }) => {
      const { weekdayShort, day: number } = dayParts(day);
      return {
        day,
        number,
        weekday: day === this.today() ? `${weekdayShort} · hoy` : weekdayShort,
        note: daySummary(agendas).title,
      };
    }),
  );
  /** The appointment being written, on the grid. */
  protected readonly ghost = computed(() => {
    const slot = this.slot();
    if (!slot || this.isPhone()) return null;
    const columns = this.layout();
    const here = columns.filter((c) => c.day === slot.date && !c.cells);
    const column = here.find((c) => !c.agenda || c.agenda.person?.id === slot.staffId) ?? here[0];
    // The hours of a whole team have no place for one appointment.
    if (!column) return null;
    const hours = this.hours();
    const { start, end } = stayAt(slot.time, slot.minutes);
    return {
      column: `${columns.indexOf(column) + 2} / span 1`,
      ...span(hours, { start, end: Math.min(hours.to, end) }),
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
    return minutes < from || minutes > to ? null : percentOf(this.hours(), minutes);
  });

  /** Who takes a walk-in: whoever is picked, or the first with nobody now, of those at work if any. */
  protected readonly walkInWith = signal('');
  protected readonly walkInPerson = computed(() => {
    const picked = this.store.personOf(this.walkInWith()) ?? this.person();
    if (picked) return picked;
    const { minutes } = this.now();
    const now = { start: minutes, end: minutes + 1 };
    const states = dayAgendas({
      settings: this.store.value(),
      people: this.store.people(),
      whole: false,
      items: this.items(),
      day: this.today(),
    }).map((agenda) => ({ person: agenda.person, state: staffState(agenda, true, now) }));
    const first = (state: StaffState) => states.find((s) => s.state === state)?.person;
    return first('free') ?? first('off') ?? this.store.people()[0] ?? null;
  });

  // A phone: the day in a button, and its week in a strip that says how full each day is.
  protected readonly dayName = computed(() => {
    const name = dayInWeek(this.date());
    return this.date() === this.today() ? `Hoy, ${name.toLowerCase()}` : name;
  });
  protected readonly dayHours = computed(() =>
    dayHoursLabel(this.store.value(), this.date(), this.person() ?? undefined),
  );
  protected readonly strip = computed(() =>
    this.weekAgendas().map(({ day, agendas }, i) => ({
      day,
      letter: WEEKDAY_HEADS[i]!.short,
      number: +day.slice(8),
      full: fullness(agendas),
    })),
  );
  protected readonly weekTitle = computed(() => {
    const [first, last] = [dayParts(this.week()[0]!), dayParts(this.week().at(-1)!)];
    const from = first.month === last.month ? first.day : `${first.day} de ${first.month}`;
    return `${from} – ${last.day} de ${last.month}`;
  });
  protected readonly weekNote = computed(() => {
    const days = this.weekAgendas();
    const count = countAppointments(days.flatMap((d) => d.agendas.flatMap((a) => a.items)));
    const free = days.reduce(
      (sum, d) => sum + freeMinutes(d.agendas, gone(d.day, this.now()), this.store.least()),
      0,
    );
    return [
      countLabel(count, 'cita', 'citas'),
      free > 0 && !this.everyone() && `${durationLabel(free)} libres`,
    ]
      .filter(Boolean)
      .join(' · ');
  });

  private readonly grid = viewChild<ElementRef<HTMLElement>>('grid');

  constructor() {
    // The names an hour has room for go by its height, which is that of the window.
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(([entry]) => {
        const { from, to } = untracked(this.hours);
        this.hourHeight.set((entry!.contentRect.height * 60) / (to - from));
      });
      effect((onCleanup) => {
        const grid = this.grid()?.nativeElement;
        if (!grid || !this.everyone()) return;
        // With other hours the same height is another for each.
        this.hours();
        observer.observe(grid);
        onCleanup(() => observer.unobserve(grid));
      });
      inject(DestroyRef).onDestroy(() => observer.disconnect());
    }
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

  private itemsOn(days: readonly string[]): readonly Appointment[] {
    return this.own().filter((a) => days.includes(a.date));
  }

  private unlessCancelled(items: readonly Appointment[]): readonly Appointment[] {
    return this.showCancelled() ? items : items.filter((a) => a.status !== 'cancelled');
  }

  /** A day opens from its column of the week, and folds back into it. */
  protected setView(view: AgendaView, day = this.date()): void {
    if (this.isPhone()) {
      this.phoneView.set(view);
      this.date.set(day);
      return;
    }
    if (view === this.view()) return;
    writeStored(AGENDA_VIEW_KEY, view);
    this.move(`agenda-${view}`, () => {
      if (view === 'day') this.markColumn(day);
      this.date.set(day);
      this.chosenView.set(view);
      this.app.tick();
      if (view === 'week') this.markColumn(day);
    });
  }

  protected openDay(day: string): void {
    this.setView('day', day);
  }

  /** Another day or week, which comes in from the side it is on. */
  protected goTo(date: string): void {
    const from = this.days()[0]!;
    if (this.days().includes(date)) this.date.set(date);
    else
      this.move(date > from ? 'agenda-next' : 'agenda-previous', () => {
        this.date.set(date);
        this.app.tick();
      });
  }

  /** On a phone the day is a list under its strip, which changes at once. */
  private move(moves: string, change: () => void): void {
    if (this.isPhone()) change();
    else viewTransition(change, moves);
  }

  /** Where the column of `day` is on the grid of the week, for the animation (`agenda-open`). */
  private markColumn(day: string): void {
    const column = this.host.querySelectorAll('.week .column')[this.week().indexOf(day)];
    const agenda = column?.closest('.agenda');
    if (!column || !agenda) return;
    const whole = agenda.getBoundingClientRect();
    const { left, right } = column.getBoundingClientRect();
    const { style } = document.documentElement;
    style.setProperty('--column-left', `${left - whole.left}px`);
    style.setProperty('--column-right', `${whole.right - right}px`);
  }

  protected turnWeek(weeks: number): void {
    this.date.update((date) => addDays(date, 7 * weeks));
  }

  protected openNew(): void {
    this.slot.set(null);
    this.quick.set(true);
  }

  protected pickPerson(id: string): void {
    this.personId.set(id);
    // Whoever was picked for a walk-in was so among everybody.
    this.walkInWith.set('');
    this.leaveQuick();
  }

  protected takeSlot(date: string, time: string, staffId = this.person()?.id): void {
    const minutes = this.store.value().services[0]?.minutes ?? 30;
    this.slot.set({ date, time, minutes, ...(staffId && { staffId }) });
  }

  /** What is chosen in the quick form, drawn on the grid as it changes. */
  protected setSlotStay(stay: SpotStay): void {
    this.slot.update((slot) => slot && { ...slot, ...stay });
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
    this.dismissing = this.slot() !== null || this.menuDay() !== '' || this.hourOpen() !== null;
  }

  /** A press on the free part of a column: an appointment at that slot. */
  protected pressColumn(event: MouseEvent, day: string, staffId?: string): void {
    if (this.dismissing) return;
    const column = event.currentTarget as HTMLElement;
    const { top, height } = column.getBoundingClientRect();
    const { from, to } = this.hours();
    const minutes = from + ((event.clientY - top) / height) * (to - from);
    this.takeSlot(day, slotAt(minutes, this.store.value().rules.slotMinutes), staffId);
  }

  /** An hour of the week of a team opens to be read; a second press closes it. */
  protected pressHour(event: Event, day: string, hour: number): void {
    event.stopPropagation();
    if (this.dismissing && event instanceof MouseEvent && event.detail > 0) return;
    this.hourOpen.set({ day, hour });
  }

  protected openItem(event: Event, item: Appointment): void {
    event.stopPropagation();
    this.dialog.set({ item });
  }

  /** On a phone, what is done most is at one press; the rest is in the dialog. */
  protected tapItem(item: Appointment): void {
    if (item.kind === 'appointment' && item.status !== 'cancelled') this.sheet.set(item);
    else this.dialog.set({ item });
  }

  protected editSheet(item: Appointment): void {
    this.sheet.set(null);
    this.dialog.set({ item });
  }

  /** At the usual hours of its weekday, or in the morning when it has none. */
  protected openShut(day: string): void {
    this.store.save((settings) => {
      const usual = settings.week[weekdayIndex(day)]!;
      return { exceptions: setDay(settings, day, usual.length > 0 ? [...usual] : [MORNING]) };
    });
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
    if (this.readDays().length === 0 || this.of(day).some((a) => isAhead(a, this.now()))) {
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
    const person = this.walkInPerson();
    this.api
      .createAppointment({
        kind: 'block',
        ...(person && { staffId: person.id }),
        date: now.date,
        time: fromMinutes(start),
        minutes,
        name: 'Sin cita',
      })
      .subscribe({
        next: () => {
          const until = fromMinutes(start + minutes);
          this.walkInWith.set('');
          this.notices.done(
            person
              ? `${person.name}, con alguien hasta las ${until}.`
              : `Ocupado hasta las ${until}.`,
          );
          this.reloadOn(now.date);
        },
        error: (error: unknown) => this.error.set(apiErrorMessage(error)),
      });
  }

  protected saved(day: string | null): void {
    this.dialog.set(null);
    this.sheet.set(null);
    this.leaveQuick();
    this.reloadOn(day && !this.days().includes(day) ? day : this.date());
  }

  /** What the only column of a day has room to say at the end of an appointment. */
  private sideOf(item: Appointment): string {
    if (this.view() !== 'day' || this.store.team()) return '';
    const price = item.priceCents === undefined ? '' : formatCents(item.priceCents);
    return [item.phone, price].filter(Boolean).join('  ·  ');
  }
}

/** «Jueves 7», for a day whose month is already on screen. */
function dayInWeek(date: string): string {
  const { weekday, day } = dayParts(date);
  return `${capital(weekday)} ${day}`;
}
