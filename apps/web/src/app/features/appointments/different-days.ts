import { Component, computed, input, output } from '@angular/core';
import type { ScheduleException } from '@rayrecords/shared';
import { hoursLabel, spanLabel } from '../../core/day-labels';
import { Icon } from '../../core/ui/icon';

/** «Días distintos»: those to come with other hours than the usual ones, which can be taken back. */
@Component({
  selector: 'app-different-days',
  imports: [Icon],
  styles: `
    @use '../../core/ui/breakpoints' as bp;
    @use '../../core/ui/surface';

    :host {
      display: block;
    }

    h3 {
      margin: var(--space-5) 0 var(--space-1);
      font-size: var(--text-lg);
      font-weight: 600;
    }

    .different {
      @include surface.rule-between;

      margin: 0;
      padding: 0;
      list-style: none;

      li {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        min-height: 52px;
      }

      span:first-child {
        flex: 1 1 auto;
        min-width: 0;
      }
    }

    /* A phone: a block of rows, as the hours over it. */
    @include bp.below(tablet) {
      h3 {
        margin: var(--space-5) var(--space-4) var(--space-2);
        font-size: var(--text-sm);
      }

      .different {
        @include surface.form-block(var(--space-4));

        li {
          min-height: 60px;
          font-size: var(--text-lg);
          line-height: 20px;
        }

        .muted {
          font-size: var(--text-sm);
        }

        .btn {
          margin-right: calc(-1 * var(--space-2));
        }
      }
    }
  `,
  template: `
    @if (different().length > 0) {
      <h3>Días distintos</h3>
      <ul class="different">
        @for (e of different(); track e.from) {
          <li>
            <span
              >{{ span(e.from, e.to) }}<br /><span class="muted">{{
                e.label || (e.ranges.length > 0 ? 'Otro horario' : none())
              }}</span></span
            >
            <span class="muted num">{{ e.ranges.length > 0 ? hours(e.ranges) : none() }}</span>
            <button
              type="button"
              class="btn ghost icon sm"
              [attr.aria-label]="'Volver al horario habitual: ' + span(e.from, e.to)"
              title="Volver al horario habitual"
              (click)="removed.emit(e)"
            >
              <app-icon name="x" />
            </button>
          </li>
        }
      </ul>
    }
  `,
})
export class DifferentDays {
  readonly exceptions = input.required<readonly ScheduleException[]>();
  /** The days already gone are not listed. */
  readonly today = input.required<string>();
  /** What a day with no hours is: the business is closed, a person is off. */
  readonly none = input('Cerrado');
  readonly removed = output<ScheduleException>();

  protected readonly span = spanLabel;
  protected readonly hours = hoursLabel;
  protected readonly different = computed(() =>
    this.exceptions()
      .filter((e) => e.to >= this.today())
      .sort((a, b) => a.from.localeCompare(b.from)),
  );
}
