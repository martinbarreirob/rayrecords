import { Component, computed, input, output } from '@angular/core';
import type { PublicBookingPage } from '@rayrecords/shared';
import { serviceDetail } from './booking-logic';

export type OfferedService = PublicBookingPage['services'][number];

/** What can be booked, a card for each, with the chosen one marked. */
@Component({
  selector: 'app-service-offers',
  styles: `
    @use '../../core/ui/glide';

    ul {
      @include glide.group(24px);

      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 210px), 1fr));
      gap: var(--space-2);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    button {
      @include glide.card(24px);

      display: flex;
      flex-direction: column;
      gap: 2px;
      width: 100%;
      height: 100%;
      min-height: 72px;
      justify-content: center;
      padding: var(--space-3) var(--card-pad);
      text-align: left;
    }

    strong {
      font-weight: 600;
    }
  `,
  template: `
    <ul>
      @for (row of rows(); track row.service.id) {
        <li>
          <button
            type="button"
            [attr.aria-pressed]="row.service.id === value()"
            (click)="picked.emit(row.service.id)"
          >
            <strong>{{ row.service.name }}</strong>
            <span class="num">{{ row.detail }}</span>
          </button>
        </li>
      }
    </ul>
  `,
})
export class ServiceOffers {
  readonly services = input.required<readonly OfferedService[]>();
  /** The id of the chosen one. */
  readonly value = input('');
  readonly picked = output<string>();

  protected readonly rows = computed(() =>
    this.services().map((service) => ({ service, detail: serviceDetail(service) })),
  );
}
