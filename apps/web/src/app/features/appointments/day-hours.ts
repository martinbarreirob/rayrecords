import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import {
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
import { dayTitle, hoursLabel, weekdayName } from '../../core/day-labels';
import { dayLine, outsideHours } from './agenda-logic';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { DayStaff } from './day-staff';
import { injectDelayedSave } from './delayed-save';
import { TimeRanges } from './time-ranges';

/**
 * The hours of a day, changed from the agenda: for that day only or for every week. It saves by
 * itself, always from the hours there were when it opened, so changing one's mind about which of the
 * two leaves no trace. Goes in a popover under the day, or in a sheet on a phone (`sheet`), which says the day itself. In a team
 * it says who comes and when, and the hours of the business are one more line.
 */
@Component({
  selector: 'app-day-hours',
  imports: [DateField, DayStaff, Icon, NgTemplateOutlet, TimeRanges],
  styles: `
    @use '../../core/ui/surface';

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
      grid-template-columns: minmax(0, 1fr);
      gap: 6px;
    }

    .business {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      min-height: 44px;
      padding: 0 9px 0 0;
      border: 0;
      border-top: 1px solid var(--line);
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;

      span:first-child {
        flex: 1 1 auto;
      }

      app-icon {
        font-size: 18px;
      }
    }

    .alert {
      margin: 0;
      font-size: var(--text-sm);
      line-height: 18px;
    }

    .dd-menu {
      border-top: 1px solid var(--line);
    }

    /* A phone: the hours, the date and the options are blocks of rows, as in any form. */
    :host(.sheet) {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-4);

      .body {
        padding: 0;
      }

      .scope {
        gap: var(--space-2);
      }

      /* The name of a block, in line with the text of its rows. */
      .scope > .muted {
        padding-inline: var(--space-4);
        color: var(--text);
        font-weight: 600;
      }

      .line,
      .business {
        @include surface.form-block(var(--space-4));

        display: flex;
        align-items: center;
        gap: var(--space-3);
        min-height: var(--form-row);
        border-top: 0;
        font-size: var(--text-lg);
      }

      .line {
        justify-content: space-between;
      }
    }
  `,
  host: { '[class.sheet]': 'sheet()' },
  template: `
    <ng-template #onOff>
      <input
        type="checkbox"
        role="switch"
        [attr.aria-label]="'Abierto el ' + title()"
        [checked]="open()"
        (change)="toggle($any($event.target).checked)"
      />
    </ng-template>
    <div class="body">
      @if (sheet()) {
        <label class="line">
          <span>Abierto</span>
          <ng-container [ngTemplateOutlet]="onOff" />
        </label>
      } @else {
        <div class="head">
          <div>
            <h2>{{ title() }}</h2>
            <p class="muted">{{ summary() }}</p>
          </div>
          <ng-container [ngTemplateOutlet]="onOff" />
        </div>
      }

      @if (open() && store.team()) {
        <div class="scope" role="group" aria-labelledby="hours-staff">
          <span class="muted" id="hours-staff">Quién viene y a qué horas</span>
          <app-day-staff [day]="day()" [items]="items()" [now]="now()" [everyWeek]="everyWeek()" />
        </div>
        <div class="scope">
          <button
            type="button"
            class="business"
            [attr.aria-expanded]="ofBusiness()"
            (click)="ofBusiness.set(!ofBusiness())"
          >
            <span>Horario del negocio</span>
            <span class="muted num">{{ hours(ranges()) }}</span>
            <app-icon name="pencil" />
          </button>
          @if (ofBusiness()) {
            <app-time-ranges
              [startOpen]="true"
              [idPrefix]="'hours-' + day()"
              [ranges]="ranges()"
              (rangesChange)="change($event)"
            />
          }
        </div>
      } @else if (open()) {
        <div class="scope" role="group" aria-labelledby="hours-online">
          <span class="muted" id="hours-online">Horas disponibles para citas online</span>
          <app-time-ranges
            [idPrefix]="'hours-' + day()"
            [ranges]="ranges()"
            (rangesChange)="change($event)"
          />
        </div>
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
      <div class="field-rows">
        <div class="field">
          <label for="hours-go">Ir a otra fecha</label>
          <app-date-field
            inputId="hours-go"
            [required]="true"
            [value]="day()"
            (valueChange)="$event && $event !== day() && goTo.emit($event)"
          />
        </div>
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
  /** In a team, whether the hours of the business are open to be changed. */
  protected readonly ofBusiness = signal(false);
  protected readonly hours = hoursLabel;
  /** The hours of the business were changed here, and not only those of somebody. */
  private touched = false;
  /** The weekday was given these hours a moment ago: back to «Solo este día», it gets its own back. */
  private wasEveryWeek = false;
  private readonly saving = injectDelayedSave(() => this.save());

  protected readonly title = computed(() => dayTitle(this.day()));
  protected readonly weekday = computed(() => weekdayName(this.day()));
  protected readonly open = computed(() => this.ranges().length > 0);
  protected readonly problem = computed(() => rangesProblem(this.ranges()));
  private readonly ahead = computed(() => this.items().filter((a) => isAhead(a, this.now())));

  protected readonly summary = computed(() =>
    dayLine(this.store.value(), this.day(), this.items(), !this.open()),
  );

  protected readonly warning = computed(() => {
    // In a team it is said of each person.
    if (this.problem() || this.store.team()) return '';
    const out = outsideHours(this.ahead(), this.ranges());
    if (out.length > 1) return `${out.length} citas quedan fuera del horario.`;
    const [one] = out;
    return one ? `${one.name} tiene cita a las ${one.time}, fuera del horario.` : '';
  });

  protected change(ranges: TimeRange[]): void {
    this.ranges.set(ranges);
    this.touched = true;
    this.saving.later();
  }

  protected setScope(everyWeek: boolean): void {
    if (this.everyWeek() === everyWeek) return;
    this.everyWeek.set(everyWeek);
    if (this.touched || !this.store.team()) this.change(this.ranges());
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
    this.saving.forget();
    this.closeDay.emit();
  }

  private save(): void {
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
