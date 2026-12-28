import { Component, computed, input, output } from '@angular/core';
import { DEFAULT_TIME_ZONE, addDays, todayIn, type PublicBookingPage } from '@rayrecords/shared';
import { dayParts, durationLabel, relativeDayWord, shortDayLabel } from '../../core/day-labels';
import { servicePrice } from '../../core/format';
import { Icon } from '../../core/ui/icon';

export type OfferedService = PublicBookingPage['services'][number];

/** «hoy 18:15», «jue 12:30» within the week, «jue 14 ene 12:30» after it. */
export function nextLabel({ date, time }: { date: string; time: string }, today: string): string {
  const thisWeek = date < addDays(today, 7);
  const word =
    relativeDayWord(date, today) || (thisWeek ? dayParts(date).weekdayShort : shortDayLabel(date));
  return `${word.toLowerCase()} ${time}`;
}

/** What can be booked, each with its first free time. */
@Component({
  selector: 'app-service-offers',
  imports: [Icon],
  styles: `
    @use '../../core/ui/surface';

    ul {
      @include surface.card(0);

      overflow: hidden;
      margin: 0;
      list-style: none;
    }

    li + li {
      border-top: 1px solid var(--line);
    }

    button {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto auto;
      place-content: center stretch;
      align-items: center;
      gap: 2px var(--space-3);
      width: 100%;
      min-height: 72px;
      padding: var(--space-3) var(--card-pad);
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;

      &:hover {
        background: var(--row-hover);
      }

      &:focus-visible {
        outline-offset: -2px;
      }
    }

    strong {
      font-weight: 600;
    }

    .muted {
      grid-row: 2;
      color: var(--muted);
      font-size: var(--text-sm);
      line-height: 18px;
    }

    .price,
    app-icon {
      grid-row: 1 / span 2;
    }

    .price {
      grid-column: 2;
    }

    app-icon {
      grid-column: 3;
      color: var(--muted);
      font-size: 18px;
    }
  `,
  template: `
    <ul>
      @for (s of rows(); track s.service.id) {
        <li>
          <button type="button" (click)="picked.emit(s.service)">
            <strong>{{ s.service.name }}</strong>
            <span class="muted">{{ s.detail }}</span>
            <span class="num price">{{ s.price }}</span>
            <app-icon name="chevron-right" />
          </button>
        </li>
      }
    </ul>
  `,
})
export class ServiceOffers {
  readonly services = input.required<readonly OfferedService[]>();
  readonly picked = output<OfferedService>();

  private readonly today = todayIn(DEFAULT_TIME_ZONE);
  protected readonly rows = computed(() =>
    this.services().map((service) => ({
      service,
      price: servicePrice(service),
      detail:
        durationLabel(service.minutes) +
        (service.next ? ` · primer hueco ${nextLabel(service.next, this.today)}` : ''),
    })),
  );
}
