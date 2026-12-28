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
} from '@angular/core';
import { WEEKDAY_HEADS, arrowTarget, buildMonthGrid, shiftMonth } from '../month-grid';
import { Icon } from './icon';
import { longDayLabel, monthTitle } from '../day-labels';

/**
 * A month where only the days with free time can be picked, or any from `from` to `to` without
 * `free`. With `until` it shows a stretch of days, from `value`. The arrows move over every day.
 */
@Component({
  selector: 'app-month-calendar',
  imports: [Icon],
  styles: `
    @use './month';

    :host {
      display: block;
    }

    @include month.table(2px);

    .day {
      width: 100%;
      max-width: var(--touch-target);
      height: var(--touch-target);
      padding: 0;
      border: 0;
      border-radius: var(--radius-pill);
      background: var(--control);
      color: var(--text);
      font: inherit;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      cursor: pointer;

      &:hover {
        background: var(--control-hover);
      }

      &[aria-disabled='true'] {
        background: none;
        color: var(--muted);
        font-weight: 400;
        cursor: default;
      }

      &[aria-pressed='true'] {
        background: var(--accent);
        color: var(--on-accent);
      }
    }

    /* With no free days to mark, a day is only its number until it is chosen. */
    .any .day:not([aria-pressed='true'], :hover) {
      background: none;
      font-weight: 400;
    }

    .any td {
      padding-inline: 0;
    }

    /* The stretch is one band under its days, round at both ends and at the ends of a week. */
    .within {
      background: var(--accent-soft) content-box;

      .day:not([aria-pressed='true']) {
        color: var(--accent-text);
      }

      &:is(:first-child, .first) {
        border-radius: var(--radius-pill) 0 0 var(--radius-pill);
      }

      &:is(:last-child, .last) {
        border-radius: 0 var(--radius-pill) var(--radius-pill) 0;
      }

      &.first:is(:last-child, .last),
      &.last:first-child {
        border-radius: var(--radius-pill);
      }
    }
  `,
  template: `
    <div class="head">
      <button
        type="button"
        class="btn ghost icon"
        aria-label="Mes anterior"
        [disabled]="month() <= from().slice(0, 7)"
        (click)="monthChange.emit(shift(-1))"
      >
        <app-icon name="chevron-left" />
      </button>
      <strong aria-live="polite">{{ title() }}</strong>
      <button
        type="button"
        class="btn ghost icon"
        aria-label="Mes siguiente"
        [disabled]="month() >= to().slice(0, 7)"
        (click)="monthChange.emit(shift(1))"
      >
        <app-icon name="chevron-right" />
      </button>
    </div>
    <table [class.any]="!free()" [attr.aria-label]="title()" (keydown)="onKeydown($event)">
      <thead>
        <tr>
          @for (head of heads; track head.long) {
            <th scope="col" [attr.abbr]="head.long">{{ head.short }}</th>
          }
        </tr>
      </thead>
      <tbody>
        @for (week of weeks(); track week[0]!.date) {
          <tr>
            @for (day of week; track day.date) {
              <td
                [class.within]="day.inMonth && isWithin(day.date)"
                [class.first]="day.date === value()"
                [class.last]="day.date === until()"
              >
                @if (day.inMonth) {
                  <button
                    type="button"
                    class="day"
                    [attr.data-date]="day.date"
                    [attr.aria-label]="label(day.date)"
                    [attr.aria-pressed]="day.date === value() || day.date === until()"
                    [attr.aria-disabled]="!can(day.date)"
                    [tabIndex]="day.date === focusDate() ? 0 : -1"
                    (click)="pick(day.date)"
                  >
                    {{ +day.date.slice(8) }}
                  </button>
                }
              </td>
            }
          </tr>
        }
      </tbody>
    </table>
  `,
})
export class MonthCalendar {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** The month on screen, `YYYY-MM`. */
  readonly month = input.required<string>();
  /** The first and last day that can be booked: they bound the months. */
  readonly from = input.required<string>();
  readonly to = input.required<string>();
  readonly free = input<ReadonlySet<string> | null>(null);
  readonly value = input('');
  /** The last day of the stretch that starts on `value`. */
  readonly until = input('');
  readonly picked = output<string>();
  readonly monthChange = output<string>();

  protected readonly heads = WEEKDAY_HEADS;
  protected readonly weeks = computed(() => buildMonthGrid(this.month()));
  protected readonly title = computed(() => monthTitle(this.month()));
  private readonly moved = signal('');
  /** The one day the Tab key reaches: where the arrows went, the picked one or the first free. */
  protected readonly focusDate = computed(() => {
    const here = (date: string) => date.startsWith(this.month());
    if (here(this.moved())) return this.moved();
    if (here(this.value())) return this.value();
    const free = [...(this.free() ?? [])].filter(here).sort()[0];
    return free ?? (here(this.from()) ? this.from() : `${this.month()}-01`);
  });

  protected shift(n: number): string {
    return shiftMonth(this.month(), n);
  }

  protected label(date: string): string {
    return `${longDayLabel(date)}${!this.free() || this.can(date) ? '' : ', sin horas libres'}`;
  }

  protected can(date: string): boolean {
    return this.free()?.has(date) ?? (this.from() <= date && date <= this.to());
  }

  protected isWithin(date: string): boolean {
    return this.until() !== '' && this.value() <= date && date <= this.until();
  }

  protected pick(date: string): void {
    if (this.can(date)) this.picked.emit(date);
  }

  protected onKeydown(event: KeyboardEvent): void {
    const next = arrowTarget(this.focusDate(), event.key);
    if (!next) return;
    event.preventDefault();
    // The months are turned with their buttons: each one has to be read first.
    if (!next.startsWith(this.month())) return;
    this.moved.set(next);
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector<HTMLButtonElement>(`.day[data-date="${next}"]`)
          ?.focus(),
      { injector: this.injector },
    );
  }
}
