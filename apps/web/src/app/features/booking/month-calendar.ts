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
import { addDays, weekdayIndex } from '@rayrecords/shared';
import { Icon } from '../../core/ui/icon';
import { longDayLabel, monthGrid, monthTitle, shiftMonth } from '../restaurant/reservations-logic';

const HEADS = [
  { short: 'L', long: 'lunes' },
  { short: 'M', long: 'martes' },
  { short: 'X', long: 'miércoles' },
  { short: 'J', long: 'jueves' },
  { short: 'V', long: 'viernes' },
  { short: 'S', long: 'sábado' },
  { short: 'D', long: 'domingo' },
];

/** A month where only the days with free time can be picked. The arrows move over every day. */
@Component({
  selector: 'app-month-calendar',
  imports: [Icon],
  styles: `
    :host {
      display: block;
    }

    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: var(--space-2);

      strong::first-letter {
        text-transform: uppercase;
      }
    }

    .btn.icon {
      width: var(--touch-target);
      height: var(--touch-target);
    }

    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }

    th {
      padding-bottom: var(--space-1);
      color: var(--muted);
      font-size: var(--text-xs);
      font-weight: 500;
    }

    td {
      padding: 2px;
    }

    .day {
      width: 100%;
      height: var(--touch-target);
      padding: 0;
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
      background: var(--surface);
      color: var(--text);
      font: inherit;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      cursor: pointer;

      &:hover {
        background: var(--row-hover);
      }

      &[aria-disabled='true'] {
        border-color: transparent;
        background: none;
        color: var(--muted);
        font-weight: 400;
        text-decoration: line-through;
        cursor: default;
      }

      &[aria-pressed='true'] {
        border-color: var(--accent);
        background: var(--accent);
        color: var(--on-accent);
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
    <table [attr.aria-label]="title()" (keydown)="onKeydown($event)">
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
              <td>
                @if (day.inMonth) {
                  <button
                    type="button"
                    class="day"
                    [attr.data-date]="day.date"
                    [attr.aria-label]="label(day.date)"
                    [attr.aria-pressed]="day.date === value()"
                    [attr.aria-disabled]="!free().has(day.date)"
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
  readonly free = input.required<ReadonlySet<string>>();
  readonly value = input('');
  readonly picked = output<string>();
  readonly monthChange = output<string>();

  protected readonly heads = HEADS;
  protected readonly weeks = computed(() => monthGrid(this.month()));
  protected readonly title = computed(() => monthTitle(this.month()));
  private readonly moved = signal('');
  /** The one day the Tab key reaches: where the arrows went, the picked one or the first free. */
  protected readonly focusDate = computed(() => {
    const here = (date: string) => date.startsWith(this.month());
    if (here(this.moved())) return this.moved();
    if (here(this.value())) return this.value();
    return [...this.free()].filter(here).sort()[0] ?? `${this.month()}-01`;
  });

  protected shift(n: number): string {
    return shiftMonth(this.month(), n);
  }

  protected label(date: string): string {
    return `${longDayLabel(date)}${this.free().has(date) ? '' : ', sin horas libres'}`;
  }

  protected pick(date: string): void {
    if (this.free().has(date)) this.picked.emit(date);
  }

  protected onKeydown(event: KeyboardEvent): void {
    const focus = this.focusDate();
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -weekdayIndex(focus),
      End: 6 - weekdayIndex(focus),
    };
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = addDays(focus, step);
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
