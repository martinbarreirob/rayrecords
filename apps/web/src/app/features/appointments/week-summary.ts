import { Component, computed, input, output } from '@angular/core';
import { toMinutes, type Now, type Stay } from '@rayrecords/shared';
import { capital, dayParts, durationLabel, longDayLabel } from '../../core/day-labels';
import { Icon } from '../../core/ui/icon';
import { busyStays, daySummary, freeMinutes, gone, span, type DayAgenda } from './agenda-logic';

/** The week on a phone: how many appointments each day has and what is still free. A day opens. */
@Component({
  selector: 'app-week-summary',
  imports: [Icon],
  styles: `
    @use '../../core/ui/surface';

    ul {
      @include surface.card(0);
      @include surface.rule-between;

      overflow: hidden;
      margin: 0;
      list-style: none;
    }

    button {
      display: grid;
      grid-template-columns: 54px minmax(0, 1fr) 20px;
      align-items: center;
      gap: var(--space-3);
      width: 100%;
      min-height: 78px;
      padding: 10px var(--space-4);
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;

      &:focus-visible {
        outline-offset: -2px;
      }

      > app-icon {
        color: var(--muted);
      }
    }

    .date {
      display: grid;
      place-content: center;
      justify-items: center;
      width: 54px;
      height: 54px;
      border-radius: 18px;
      font-size: var(--text-sm);
      line-height: 16px;

      strong {
        font-size: var(--text-lg);
        font-weight: 600;
        line-height: 22px;
      }

      &.today {
        background: var(--accent);
        color: var(--on-accent);
      }
    }

    .past {
      color: var(--muted);

      .bars {
        opacity: 0.5;
      }
    }

    .line {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--space-3);

      strong {
        font-weight: 600;
      }

      span {
        color: var(--accent-text);
        font-size: var(--text-sm);
      }

      .none {
        color: var(--muted);
      }
    }

    .bars {
      position: relative;
      display: block;
      height: 8px;
      margin-top: 10px;
    }

    s,
    i {
      position: absolute;
      inset-block: 0;
      border-radius: 4px;
    }

    s {
      background: var(--surface-3);
    }

    i {
      background: var(--accent);
    }
  `,
  template: `
    <ul>
      @for (d of rows(); track d.day) {
        <li>
          <button
            type="button"
            [class.past]="d.past || !d.open"
            [attr.aria-label]="d.label"
            (click)="pick.emit(d.day)"
          >
            <span class="date" [class.today]="d.day === now().date">
              {{ d.weekday }}<strong class="num">{{ d.number }}</strong>
            </span>
            <span>
              <span class="line">
                <strong class="num">{{ d.title }}</strong>
                @if (d.free) {
                  <span class="num" [class.none]="d.free === 'Lleno'">{{ d.free }}</span>
                }
              </span>
              @if (d.bars; as bars) {
                <span class="bars" aria-hidden="true">
                  @for (b of bars.open; track $index) {
                    <s [style.left.%]="b.left" [style.width.%]="b.width"></s>
                  }
                  @for (b of bars.taken; track $index) {
                    <i [style.left.%]="b.left" [style.width.%]="b.width"></i>
                  }
                </span>
              }
            </span>
            <app-icon name="chevron-right" />
          </button>
        </li>
      }
    </ul>
  `,
})
export class WeekSummary {
  readonly week = input.required<readonly { day: string; agendas: readonly DayAgenda[] }[]>();
  /** The hours the bars go from and to. */
  readonly hours = input.required<{ from: number; to: number }>();
  readonly now = input.required<Now>();
  /** The minutes that are of some use: those of the shortest service. */
  readonly least = input(0);
  readonly pick = output<string>();

  protected readonly rows = computed(() => {
    const bar = (stay: Stay) => {
      const { top, height } = span(this.hours(), stay);
      return { left: top, width: height };
    };
    return this.week().map(({ day, agendas }) => {
      const { weekdayShort, day: number } = dayParts(day);
      const { open, title } = daySummary(agendas);
      const past = day < this.now().date;
      const left = freeMinutes(agendas, gone(day, this.now()), this.least());
      const free = past || !open ? '' : left > 0 ? `Libre ${durationLabel(left)}` : 'Lleno';
      const [one] = agendas;
      return {
        day,
        weekday: weekdayShort,
        number,
        open,
        past,
        title,
        free,
        label: [capital(longDayLabel(day)), title, free].filter(Boolean).join(', '),
        // Several people at once do not go on one bar.
        bars:
          one && agendas.length === 1 && open
            ? {
                open: one.ranges.map((r) =>
                  bar({ start: toMinutes(r.start), end: toMinutes(r.end) }),
                ),
                taken: busyStays(one.items).map(bar),
              }
            : null,
      };
    });
  });
}
