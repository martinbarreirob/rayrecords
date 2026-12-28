import { Component, input, output } from '@angular/core';
import {
  MAX_DAY_RANGES,
  floorToStep,
  fromMinutes,
  toMinutes,
  type TimeRange,
} from '@rayrecords/shared';
import { Icon } from '../../core/ui/icon';
import { TimeField } from '../../core/ui/time-field';

const LAST = 23 * 60 + 55;

/** The opening stretches of a day; none means closed. */
@Component({
  selector: 'app-time-ranges',
  imports: [Icon, TimeField],
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-4);
    }

    .range {
      display: flex;
      align-items: center;
      gap: var(--space-1);
    }

    app-time-field {
      display: block;
      width: 5.5rem;
    }

    /* The system's own time field, with its clock. */
    @media (width <= 767px), (pointer: coarse) {
      app-time-field {
        width: 7rem;
      }
    }

    .closed {
      color: var(--muted);
      line-height: var(--control-height);
    }
  `,
  template: `
    @for (r of ranges(); track $index; let i = $index) {
      <div class="range">
        <app-time-field
          [inputId]="idPrefix() + '-start-' + i"
          ariaLabel="Desde"
          [value]="r.start"
          (valueChange)="set(i, { start: $event })"
        />
        <span aria-hidden="true">–</span>
        <app-time-field
          [inputId]="idPrefix() + '-end-' + i"
          ariaLabel="Hasta"
          [value]="r.end"
          (valueChange)="set(i, { end: $event })"
        />
        <button
          type="button"
          class="btn ghost icon sm"
          [attr.aria-label]="'Quitar de ' + r.start + ' a ' + r.end"
          (click)="remove(i)"
        >
          <app-icon name="x" />
        </button>
      </div>
    } @empty {
      <span class="closed">Cerrado</span>
    }
    @if (ranges().length < most) {
      <button type="button" class="btn ghost sm" (click)="add()">
        <app-icon name="plus" /> {{ ranges().length ? 'Otro tramo' : 'Abrir' }}
      </button>
    }
  `,
})
export class TimeRanges {
  readonly ranges = input.required<readonly TimeRange[]>();
  readonly idPrefix = input.required<string>();
  readonly rangesChange = output<TimeRange[]>();

  protected readonly most = MAX_DAY_RANGES;

  /** An emptied field keeps its time; one off the five-minute grid goes to the step before. */
  protected set(index: number, patch: Partial<TimeRange>): void {
    const [key, value] = Object.entries(patch)[0] as [keyof TimeRange, string];
    if (!value) return;
    const time = fromMinutes(floorToStep(toMinutes(value)));
    this.rangesChange.emit(
      this.ranges().map((r, i) => (i === index ? { ...r, [key]: time } : { ...r })),
    );
  }

  /** After the last stretch: two hours later and four long, or a morning for a closed day. */
  protected add(): void {
    const last = this.ranges().at(-1);
    const start = last ? Math.min(LAST - 60, toMinutes(last.end) + 120) : 600;
    const range = { start: fromMinutes(start), end: fromMinutes(Math.min(LAST, start + 240)) };
    this.rangesChange.emit([...this.ranges(), range]);
  }

  protected remove(index: number): void {
    this.rangesChange.emit(this.ranges().filter((_, i) => i !== index));
  }
}
