import {
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import {
  exceptionOn,
  isAhead,
  openingHours,
  rangesProblem,
  setDay,
  setWeekday,
  weekdayIndex,
  type Appointment,
  type Now,
  type TimeRange,
  MORNING,
} from '@rayrecords/shared';
import { Icon } from '../../core/ui/icon';
import { DateField } from '../../core/ui/date-field';
import { dayTitle, weekdayName } from '../../core/day-labels';
import { outsideHours } from './agenda-logic';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { TimeRanges } from './time-ranges';
import { countLabel } from '../../core/format';

/** How long after the last change the hours are saved. */
const SAVE_MS = 400;

/**
 * The hours of a day, changed from the agenda: for that day only or for every week. It saves by
 * itself, always from the hours there were when it opened, so changing one's mind about which of the
 * two leaves no trace. Goes in a popover under the day, or in a sheet on a phone (`sheet`).
 */
@Component({
  selector: 'app-day-hours',
  imports: [DateField, Icon, TimeRanges],
  styles: `
    :host {
      display: block;
      width: 100%;
    }

    .body {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
      padding: 20px 20px var(--space-4);
    }

    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-4);

      h2 {
        font-size: var(--text-lg);
        font-weight: 600;
      }
    }

    .muted {
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .scope {
      display: grid;
      gap: 6px;
    }

    .alert {
      margin: 0;
      font-size: var(--text-sm);
      line-height: 18px;
    }

    .dd-menu {
      border-top: 1px solid var(--line);
    }

    .go {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-4);
      padding: var(--space-2) 20px;
      border-top: 1px solid var(--line);

      app-date-field {
        width: 10.5rem;
      }
    }

    :host(.sheet) {
      .body {
        padding: 0 var(--space-4) var(--space-4);
      }

      h2 {
        font-size: var(--text-xl);
        font-weight: 700;
      }

      .go {
        padding-inline: var(--space-4);
      }
    }
  `,
  host: { '[class.sheet]': 'sheet()' },
  template: `
    <div class="body">
      <div class="head">
        <div>
          <h2>{{ title() }}</h2>
          <p class="muted">{{ summary() }}</p>
        </div>
        <input
          type="checkbox"
          role="switch"
          [attr.aria-label]="'Abierto el ' + title()"
          [checked]="open()"
          (change)="toggle($any($event.target).checked)"
        />
      </div>

      @if (open()) {
        <app-time-ranges
          [idPrefix]="'hours-' + day()"
          [ranges]="ranges()"
          (rangesChange)="change($event)"
        />
      }

      @if (problem(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }

      <div class="scope">
        <span class="muted" id="hours-scope">Este cambio vale para</span>
        <div class="segmented fill" role="group" aria-labelledby="hours-scope">
          <button type="button" [attr.aria-pressed]="!everyWeek()" (click)="setScope(false)">
            Solo este día
          </button>
          <button type="button" [attr.aria-pressed]="everyWeek()" (click)="setScope(true)">
            Todos {{ weekday().every }}
          </button>
        </div>
      </div>

      @if (warning(); as text) {
        <p class="alert warning" role="status">{{ text }}</p>
      }
      @if (store.error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }
    </div>

    @if (sheet()) {
      <div class="go">
        <label for="hours-go">Ir a otra fecha</label>
        <app-date-field
          inputId="hours-go"
          [value]="day()"
          (valueChange)="$event && $event !== day() && goTo.emit($event)"
        />
      </div>
    }

    <div class="dd-menu">
      @if (canShowDay()) {
        <button type="button" class="dd-opt" (click)="showDay.emit()">
          <app-icon name="calendar" /> Ver solo este día
        </button>
      }
      @if (open()) {
        <button type="button" class="dd-opt" (click)="close()">
          <app-icon name="calendar-off" /> Cerrar el {{ weekday().one }}
        </button>
      }
      <button type="button" class="dd-opt" (click)="closeSeveral.emit()">
        <app-icon name="beach" /> Cerrar varios días…
      </button>
      @if (sheet()) {
        <button type="button" class="dd-opt" (click)="usualWeek.emit()">
          <app-icon name="calendar-cog" /> Horario habitual
        </button>
      }
    </div>
  `,
})
export class DayHours {
  protected readonly store = inject(AppointmentSettingsStore);

  readonly day = input.required<string>();
  /** The appointments of the day. */
  readonly items = input.required<readonly Appointment[]>();
  readonly now = input.required<Now>();
  readonly sheet = input(false);
  readonly canShowDay = input(false);

  /** To close this day only: whoever listens asks first about its appointments. */
  readonly closeDay = output<void>();
  readonly closeSeveral = output<void>();
  readonly usualWeek = output<void>();
  readonly showDay = output<void>();
  readonly goTo = output<string>();

  /** The hours when it opened. */
  private readonly before = this.store.value();
  protected readonly ranges = linkedSignal<TimeRange[]>(() => [
    ...openingHours(this.before, this.day()),
  ]);
  protected readonly everyWeek = signal(false);
  /** The weekday was given these hours a moment ago: back to «Solo este día», it gets its own back. */
  private wasEveryWeek = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  protected readonly title = computed(() => dayTitle(this.day()));
  protected readonly weekday = computed(() => weekdayName(this.day()));
  protected readonly open = computed(() => this.ranges().length > 0);
  protected readonly problem = computed(() => rangesProblem(this.ranges()));
  private readonly ahead = computed(() => this.items().filter((a) => isAhead(a, this.now())));

  protected readonly summary = computed(() => {
    const count = this.items().filter(
      (a) => a.kind === 'appointment' && a.status !== 'cancelled',
    ).length;
    const appointments = count > 0 ? countLabel(count, 'cita', 'citas') : 'Sin citas';
    if (this.open()) return appointments;
    const label = exceptionOn(this.store.value(), this.day())?.label;
    return ['Cerrado', label, count > 0 && appointments].filter(Boolean).join(' · ');
  });

  protected readonly warning = computed(() => {
    if (this.problem()) return '';
    const out = outsideHours(this.ahead(), this.ranges());
    if (out.length > 1) return `${out.length} citas quedan fuera del horario.`;
    const [one] = out;
    return one ? `${one.name} tiene cita a las ${one.time}, fuera del horario.` : '';
  });

  constructor() {
    // Closed with a change still waiting: it is saved.
    inject(DestroyRef).onDestroy(() => {
      if (this.timer !== undefined) this.save();
    });
  }

  protected change(ranges: TimeRange[]): void {
    this.ranges.set(ranges);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), SAVE_MS);
  }

  protected setScope(everyWeek: boolean): void {
    if (this.everyWeek() === everyWeek) return;
    this.everyWeek.set(everyWeek);
    this.change(this.ranges());
  }

  /** Opens with the usual hours of the weekday, or a morning when it has none. */
  protected toggle(open: boolean): void {
    if (open) {
      const usual = this.before.week[weekdayIndex(this.day())]!;
      this.change(usual.length > 0 ? [...usual] : [MORNING]);
    } else if (this.everyWeek()) this.change([]);
    else this.close();
  }

  protected close(): void {
    this.forget();
    this.closeDay.emit();
  }

  private forget(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private save(): void {
    this.forget();
    if (this.problem()) return;
    const day = this.day();
    const ranges = this.ranges();
    if (this.everyWeek()) {
      this.wasEveryWeek = true;
      this.store.save((settings) => setWeekday(settings, day, ranges));
      return;
    }
    if (!this.wasEveryWeek) {
      this.store.save((settings) => ({ exceptions: setDay(settings, day, ranges) }));
      return;
    }
    this.wasEveryWeek = false;
    const usual = this.before.week[weekdayIndex(day)]!;
    this.store.save((settings) => {
      const { week, exceptions } = setWeekday(settings, day, usual);
      return { week, exceptions: setDay({ week, exceptions }, day, ranges) };
    });
  }
}
