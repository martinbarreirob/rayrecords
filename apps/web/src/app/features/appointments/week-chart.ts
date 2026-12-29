import { Component, computed, input } from '@angular/core';
import { toMinutes, type Stay, type TimeRange } from '@rayrecords/shared';
import { WEEKDAY_HEADS } from '../../core/month-grid';
import { span } from './agenda-logic';
import { weekSpan } from './week-groups';

/** A usual week at a glance: a bar for each day, filled where there are hours. */
@Component({
  selector: 'app-week-chart',
  host: { '[class]': "'hue-' + color()", 'aria-hidden': 'true' },
  styles: `
    :host {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 6px;
    }

    .day {
      display: grid;
      justify-items: center;
      gap: 6px;
      color: var(--muted);
      font-size: var(--text-xs);
      line-height: 16px;
    }

    .bar {
      position: relative;
      width: 100%;
      height: 72px;
      overflow: hidden;
      border-radius: 8px;
      background: var(--surface-2);

      i {
        position: absolute;
        inset-inline: 0;
        border-radius: 5px;
        background: var(--hue);
      }
    }
  `,
  template: `
    @for (day of days(); track day.name) {
      <span class="day">
        <span class="bar">
          @for (part of day.parts; track $index) {
            <i [style.top.%]="part.top" [style.height.%]="part.height"></i>
          }
        </span>
        {{ day.name }}
      </span>
    }
  `,
})
export class WeekChart {
  readonly week = input.required<readonly TimeRange[][]>();
  readonly color = input('blue');
  /** The hours a bar stands for; without it, those of the week. */
  readonly span = input<Stay>();

  protected readonly days = computed(() => {
    const { start: from, end: to } = this.span() ?? weekSpan([this.week()]);
    return this.week().map((ranges, i) => ({
      name: WEEKDAY_HEADS[i]!.short,
      parts: ranges.map((r) =>
        span({ from, to }, { start: toMinutes(r.start), end: toMinutes(r.end) }),
      ),
    }));
  });
}
