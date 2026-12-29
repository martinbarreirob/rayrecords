import { Component, input, model } from '@angular/core';
import { MORNING, openMinutes, type TimeRange } from '@rayrecords/shared';
import { durationLabel } from '../../core/day-labels';
import { WEEKDAY_HEADS } from '../../core/month-grid';
import { Icon } from '../../core/ui/icon';
import { TimeRanges } from './time-ranges';
import { toggleDay, weekOf, type WeekGroup } from './week-groups';

/** A usual week, written by groups of days that have the same hours. */
@Component({
  selector: 'app-week-editor',
  imports: [Icon, TimeRanges],
  styles: `
    @use '../../core/ui/surface';
    @use '../../core/ui/breakpoints' as bp;

    :host {
      display: block;
    }

    .group {
      @include surface.inset;

      display: grid;
      gap: 14px;
      margin-bottom: var(--space-2);
    }

    .days {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .day {
      display: grid;
      place-items: center;
      flex: none;
      width: 40px;
      height: 40px;
      border: 0;
      border-radius: 50%;
      background: var(--control);
      color: var(--text);
      font: inherit;
      font-weight: 500;
      cursor: pointer;

      &:hover {
        background: var(--control-hover);
      }

      &[aria-pressed='true'] {
        background: var(--accent);
        color: var(--on-accent);
        font-weight: 700;
      }
    }

    .total {
      margin-left: auto;
      color: var(--muted);
      font-size: var(--text-sm);
      white-space: nowrap;
    }

    .add {
      margin-left: calc(-1 * var(--space-2));
    }

    @include bp.below(tablet) {
      .days {
        justify-content: space-between;
      }

      .total {
        display: none;
      }
    }
  `,
  template: `
    @for (group of groups(); track $index; let i = $index) {
      <div class="group" role="group" [attr.aria-label]="'Horario ' + (i + 1)">
        <div class="days">
          @for (weekday of weekdays; track weekday.long; let d = $index) {
            <button
              type="button"
              class="day"
              [attr.aria-label]="weekday.long"
              [title]="weekday.long"
              [attr.aria-pressed]="group.days.includes(d)"
              (click)="toggle(i, d)"
            >
              {{ weekday.short }}
            </button>
          }
          <span class="total">{{ hoursOf(group) }}</span>
        </div>
        <app-time-ranges
          [idPrefix]="idPrefix() + '-' + i"
          [ranges]="group.ranges"
          (rangesChange)="setRanges(i, $event)"
        />
      </div>
    }
    <button type="button" class="btn ghost add" (click)="add()">
      <app-icon name="plus" /> Otras horas para otros días
    </button>
  `,
})
export class WeekEditor {
  readonly groups = model.required<WeekGroup[]>();
  /** Of the ids of its fields, unique on the page. */
  readonly idPrefix = input('group');

  protected readonly weekdays = WEEKDAY_HEADS;

  protected hoursOf(group: WeekGroup): string {
    return durationLabel(group.days.length * openMinutes(group.ranges));
  }

  protected toggle(index: number, day: number): void {
    this.groups.update((groups) => toggleDay(groups, index, day));
  }

  protected setRanges(index: number, ranges: TimeRange[]): void {
    this.groups.update((groups) => groups.map((g, i) => (i === index ? { ...g, ranges } : g)));
  }

  /** For the days still closed, to be corrected; with none left, the user picks which to move. */
  protected add(): void {
    const closed = weekOf(this.groups()).flatMap((ranges, day) =>
      ranges.length === 0 ? [day] : [],
    );
    this.groups.update((groups) => [...groups, { days: closed.slice(0, 1), ranges: [MORNING] }]);
  }
}
