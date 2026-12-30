import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { addDays, addMonths, mondayOf, monthOf } from '@rayrecords/shared';
import { WEEKDAY_HEADS, arrowTarget, buildMonthGrid } from '../month-grid';
import { Icon } from './icon';
import { longDayLabel, monthTitle, shortDayLabel } from '../day-labels';

/**
 * The day of a screen, in one pill: the date («Jue 10 dic»), which opens a month calendar under it,
 * between the chevrons for the day before and after. «Hoy» is next to it, off while that day is on
 * screen but always in its place, so nothing moves under the pointer from one day to the next; on a
 * tablet and a phone it is under the calendar. With `week` the chevrons move a week, the calendar picks whole weeks
 * and the screen says with `label` which one it is.
 *
 * The calendar is a small popover of our own (like the period picker of Gastos), not PrimeNG: the
 * arrows move a day or a week, Page Up and Page Down a month, Home and End to the start and end of
 * the week, Enter picks, Escape closes and gives the focus back to the button. A click outside closes.
 */
@Component({
  selector: 'app-day-picker',
  imports: [Icon],
  host: {
    class: 'day-picker',
    '[class.start]': "align() === 'start'",
    '[class.week]': 'week()',
    '(document:click)': 'onDocumentClick($event)',
  },
  styles: `
    @use './month';
    @use './breakpoints' as bp;
    @use './surface';

    :host {
      display: inline-flex;
      align-items: center;
    }

    .bar {
      position: relative;
      display: inline-flex;
      align-items: center;
      border-radius: var(--radius-pill);
      background: var(--control);
    }

    /* As wide as the longest day or week, so what is around it stays put from one to the next. */
    .trigger {
      min-width: 10rem;
      padding-inline: var(--space-2);
      color: var(--text);
      font-variant-numeric: tabular-nums;
    }

    .bar > .btn {
      &:hover {
        background: var(--control-hover);
      }

      &[aria-expanded='true'] {
        background: var(--tint);
        color: var(--tint-text);
      }
    }

    .foot {
      display: none;
    }

    .pop {
      position: absolute;
      --control-height: 44px;

      @include surface.menu;

      top: calc(100% + var(--space-2));
      right: 0;
      z-index: var(--z-popover);
      width: 20.5rem;
      max-width: calc(100vw - 2 * var(--page-gutter));
      padding: var(--space-4);
    }

    :host(.start) .pop {
      right: auto;
      left: 0;
    }

    @include month.table(1px);

    .day {
      width: 100%;
      aspect-ratio: 1;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: none;
      color: var(--text);
      font: inherit;
      font-variant-numeric: tabular-nums;
      cursor: pointer;

      &:hover {
        background: var(--row-hover);
      }

      &.out {
        color: var(--muted);
      }

      &[aria-current='date'] {
        background: var(--accent-soft);
        color: var(--accent-text);
        font-weight: 600;
      }

      &[aria-pressed='true'] {
        background: var(--accent);
        color: var(--on-accent);
        font-weight: 600;
      }
    }

    /* A week is one band. Today keeps its disc on it, as at the head of its column. */
    :host(.week) {
      table {
        border-collapse: separate;
        border-spacing: 0 2px;
      }

      td {
        padding: 0;

        &:first-child {
          border-radius: var(--radius-pill) 0 0 var(--radius-pill);
        }

        &:last-child {
          border-radius: 0 var(--radius-pill) var(--radius-pill) 0;
        }
      }

      tr:hover td {
        background: var(--row-hover);
      }

      tr.picked td {
        background: var(--accent-soft);
      }

      .day:not([aria-current='date']) {
        background: none;
      }

      .picked .day:not([aria-current='date']) {
        color: var(--accent-text);
        font-weight: 600;
      }

      .day[aria-current='date'] {
        background: var(--accent);
        color: var(--on-accent);
      }
    }

    @include bp.below(laptop) {
      .now {
        display: none;
      }

      .foot {
        display: block;
        width: 100%;
        margin-top: var(--space-3);
      }
    }

    @include bp.below(tablet) {
      .trigger {
        min-width: 7.5rem;
      }

      /* Under the plus button next to it, so the whole month fits in the window. */
      :host(:not(.start)) .pop {
        right: calc(-1 * (var(--touch-target) + var(--space-2)));
      }
    }
  `,
  template: `
    <div class="bar">
      <button
        type="button"
        class="btn ghost icon"
        [attr.aria-label]="week() ? 'Semana anterior' : 'Día anterior'"
        [title]="week() ? 'Semana anterior' : 'Día anterior'"
        (click)="step(-1)"
      >
        <app-icon name="chevron-left" />
      </button>
      <button
        #trigger
        type="button"
        class="btn ghost trigger"
        aria-haspopup="dialog"
        [attr.aria-expanded]="open()"
        [attr.aria-label]="'Elegir fecha: ' + longLabel()"
        (click)="toggle()"
      >
        <app-icon name="calendar" />
        <span>{{ shortLabel() }}</span>
      </button>
      <button
        type="button"
        class="btn ghost icon"
        [attr.aria-label]="week() ? 'Semana siguiente' : 'Día siguiente'"
        [title]="week() ? 'Semana siguiente' : 'Día siguiente'"
        (click)="step(1)"
      >
        <app-icon name="chevron-right" />
      </button>

      @if (open()) {
        <div class="pop" role="dialog" aria-label="Elegir fecha" (keydown)="onKeydown($event)">
          <div class="head">
            <button
              type="button"
              class="btn ghost icon sm"
              aria-label="Mes anterior"
              (click)="moveMonth(-1)"
            >
              <app-icon name="chevron-left" />
            </button>
            <strong aria-live="polite">{{ title() }}</strong>
            <button
              type="button"
              class="btn ghost icon sm"
              aria-label="Mes siguiente"
              (click)="moveMonth(1)"
            >
              <app-icon name="chevron-right" />
            </button>
          </div>
          <table [attr.aria-label]="title()">
            <thead>
              <tr>
                @for (head of weekdayHeads; track head.long) {
                  <th scope="col" [attr.abbr]="head.long">{{ head.short }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (row of weeks(); track row[0]!.date) {
                <tr [class.picked]="week() && picked(row[0]!.date)">
                  @for (day of row; track day.date) {
                    <td>
                      <button
                        type="button"
                        class="day"
                        [class.out]="!day.inMonth"
                        [attr.data-date]="day.date"
                        [attr.aria-label]="dayLabel(day.date)"
                        [attr.aria-pressed]="picked(day.date)"
                        [attr.aria-current]="day.date === today() ? 'date' : null"
                        [tabIndex]="day.date === focusDate() ? 0 : -1"
                        (click)="pick(day.date)"
                      >
                        {{ dayNumber(day.date) }}
                      </button>
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
          <button type="button" class="btn foot" [disabled]="showsToday()" (click)="pick(today())">
            Hoy
          </button>
        </div>
      }
    </div>
    <button type="button" class="btn ghost now" [disabled]="showsToday()" (click)="pick(today())">
      Hoy
    </button>
  `,
})
export class DayPicker {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');

  /** The day shown, `YYYY-MM-DD`. */
  readonly value = input.required<string>();
  readonly today = input.required<string>();
  /** The side the calendar lines up with: the end in a header, the start at the left of a toolbar. */
  readonly align = input<'start' | 'end'>('end');
  readonly week = input(false);
  /** What the button reads in place of the day. */
  readonly label = input('');
  readonly valueChange = output<string>();

  protected readonly weekdayHeads = WEEKDAY_HEADS;
  protected readonly open = signal(false);
  /** The month on the calendar, `YYYY-MM`. */
  protected readonly month = signal('');
  /** The day that holds the keyboard focus inside the calendar. */
  protected readonly focusDate = signal('');

  protected readonly shortLabel = computed(() => this.label() || shortDayLabel(this.value()));
  protected readonly showsToday = computed(() => this.picked(this.today()));
  protected readonly longLabel = computed(() => longDayLabel(this.value()));
  protected readonly title = computed(() => (this.month() ? monthTitle(this.month()) : ''));
  protected readonly weeks = computed(() => (this.month() ? buildMonthGrid(this.month()) : []));

  /** The day on screen, or any of its week. */
  protected picked(date: string): boolean {
    return this.week() ? mondayOf(date) === mondayOf(this.value()) : date === this.value();
  }

  protected dayLabel(date: string): string {
    return longDayLabel(date);
  }

  protected dayNumber(date: string): number {
    return Number(date.slice(8));
  }

  /** The next day, or the Monday of the next week. */
  protected step(by: -1 | 1): void {
    const next = this.week() ? addDays(mondayOf(this.value()), 7 * by) : addDays(this.value(), by);
    this.valueChange.emit(next);
  }

  protected toggle(): void {
    if (this.open()) {
      this.close();
      return;
    }
    this.month.set(this.value().slice(0, 7));
    this.focusDate.set(this.value());
    this.open.set(true);
    this.focusDay();
  }

  protected pick(date: string): void {
    this.open.set(false);
    if (date !== this.value()) this.valueChange.emit(date);
    // What was pressed goes away, or turns off if it was «Hoy».
    this.trigger().nativeElement.focus();
  }

  protected moveMonth(n: number): void {
    // The focus follows to the same day of that month (or its last day).
    const next = addMonths(this.focusDate(), n);
    this.month.set(monthOf(next));
    this.focusDate.set(next);
  }

  private close(): void {
    this.open.set(false);
  }

  protected onDocumentClick(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close();
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      this.trigger().nativeElement.focus();
      return;
    }
    if (!(event.target as HTMLElement).classList.contains('day')) return;
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      this.moveMonth(event.key === 'PageUp' ? -1 : 1);
      this.focusDay();
      return;
    }
    const next = arrowTarget(this.focusDate(), event.key);
    if (!next) return;
    event.preventDefault();
    this.focusDate.set(next);
    if (!next.startsWith(this.month())) this.month.set(next.slice(0, 7));
    this.focusDay();
  }

  /** Puts the focus on the day that holds it, once the calendar is drawn. */
  private focusDay(): void {
    afterNextRender(
      () => {
        this.host.nativeElement
          .querySelector<HTMLButtonElement>(`.day[data-date="${this.focusDate()}"]`)
          ?.focus();
      },
      { injector: this.injector },
    );
  }
}
