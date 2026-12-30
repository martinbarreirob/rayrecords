import { Component, computed, input, linkedSignal, output } from '@angular/core';
import type { FreeDay } from '@rayrecords/shared';
import { Icon } from '../../core/ui/icon';
import { SmoothHeight } from '../../core/ui/smooth-height';
import { fullDay, timesByPart } from './booking-logic';

/** The free times of a day, by morning and afternoon. Those of another day come in from its side. */
@Component({
  selector: 'app-free-times',
  imports: [Icon, SmoothHeight],
  styles: `
    @use '../../core/ui/surface';
    @use './booking' as booking;

    :host {
      @include surface.card;

      display: block;
    }

    .content {
      display: grid;
      gap: var(--card-pad);
    }

    h3 {
      font-size: var(--text-lg);
      font-weight: 600;
      line-height: 24px;
      animation: rise-in var(--motion-glide) var(--ease-glide);
      --from-x: 0;
      --from-y: 14px;
    }

    .part {
      display: grid;
      gap: 10px;
    }

    h4 {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin: 0;
      color: var(--muted);
      font-size: var(--text-sm);
      font-weight: 500;

      app-icon {
        font-size: 18px;
      }
    }

    .times {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(72px, 1fr));
      gap: var(--space-2);
    }

    .btn {
      @include booking.press;

      padding: 0;
      animation: rise-in 0.4s var(--ease-glide) backwards;
      animation-delay: calc(min(var(--i), 12) * 20ms);
      --from-y: 0;

      &.primary {
        animation: press-in var(--motion-glide) var(--ease-spring);
      }
    }
  `,
  host: { '[style.--from-x]': 'back() ? "-18px" : "18px"' },
  template: `
    <p class="sr-only" role="status">{{ title() }}</p>
    <div appSmoothHeight>
      <div class="content">
        @for (day of [shown()]; track day) {
          <h3>{{ title() }}</h3>
          @for (part of parts(); track part.icon) {
            <section class="part">
              <h4><app-icon [name]="part.icon" /> {{ part.title }}</h4>
              <div class="times" role="group" [attr.aria-label]="part.title">
                @for (t of part.times; track t; let i = $index) {
                  <button
                    type="button"
                    class="btn num"
                    [style.--i]="i"
                    [class.primary]="t === value()"
                    [attr.aria-pressed]="t === value()"
                    (click)="picked.emit(t)"
                  >
                    {{ t }}
                  </button>
                }
              </div>
            </section>
          }
        }
      </div>
    </div>
  `,
})
export class FreeTimes {
  /** Another object for each change of day or of service, even with the same times. */
  readonly shown = input.required<FreeDay>();
  readonly today = input.required<string>();
  readonly value = input('');
  readonly picked = output<string>();

  /** The day is before the last one: its times come in from the left. */
  protected readonly back = linkedSignal<FreeDay, boolean>({
    source: this.shown,
    computation: (day, last) => !!last && day.date < last.source.date,
  });
  protected readonly title = computed(() => fullDay(this.shown().date, this.today()));
  protected readonly parts = computed(() => timesByPart(this.shown().times));
}
