import { Component, computed, input, linkedSignal, output } from '@angular/core';
import { capital, dayParts, longDayLabel } from '../../core/day-labels';
import { stripDays } from './booking-logic';

/** A few days in a row, the ones with free time ready to be picked. Other days come in from their side. */
@Component({
  selector: 'app-day-strip',
  styles: `
    @use '../../core/ui/glide';

    :host {
      @include glide.group(24px);

      display: grid;
      grid-auto-columns: minmax(0, 1fr);
      grid-auto-flow: column;
      gap: var(--space-1);
    }

    button {
      @include glide.card(24px);

      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      height: 76px;
      padding: 0;

      > span {
        line-height: 16px;
      }
    }

    /* Its parts come in and not the button, which would lift its surface over the mark. */
    button::after,
    span,
    strong {
      animation: rise-in var(--motion-glide) var(--ease-glide) backwards;
      animation-delay: calc(var(--i) * 28ms);
      --from-y: 0;
    }

    strong {
      font-size: 20px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      line-height: 24px;
    }

    :disabled strong {
      font-weight: 400;
    }
  `,
  host: {
    role: 'group',
    'aria-label': 'Día',
    '[style.--from-x]': 'back() ? "-30px" : "30px"',
  },
  template: `
    @for (day of days(); track day.date; let i = $index) {
      <button
        type="button"
        [style.--i]="i"
        [attr.data-date]="day.date"
        [attr.aria-label]="day.label"
        [attr.aria-pressed]="day.date === value()"
        [disabled]="!day.free"
        (click)="picked.emit(day.date)"
      >
        <span>{{ day.head }}</span>
        <strong>{{ day.number }}</strong>
      </button>
    }
  `,
})
export class DayStrip {
  /** Its first day. */
  readonly start = input.required<string>();
  readonly today = input.required<string>();
  readonly free = input.required<ReadonlySet<string>>();
  readonly value = input('');
  readonly picked = output<string>();

  /** It was turned back: its days come in from the left. */
  protected readonly back = linkedSignal<string, boolean>({
    source: this.start,
    computation: (start, last) => !!last && start < last.source,
  });
  protected readonly days = computed(() =>
    stripDays(this.start()).map((date) => {
      const { weekdayShort, day } = dayParts(date);
      const free = this.free().has(date);
      return {
        date,
        free,
        number: day,
        head: date === this.today() ? 'Hoy' : weekdayShort,
        label: capital(longDayLabel(date)) + (free ? '' : ', sin horas libres'),
      };
    }),
  );
}
