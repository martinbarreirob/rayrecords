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
      grid-template-columns: minmax(0, 1fr);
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
      flex: 0 1 40px;
      min-width: 0;
      aspect-ratio: 1;
      padding: 0;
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

    /* The block is the group: its rows go from side to side. */
    app-time-ranges {
      margin: 0 calc(-1 * var(--space-4)) calc(-1 * var(--space-2));
      background: none;

      @include bp.below(tablet) {
        margin: 0;
      }
    }

    .add {
      margin-left: calc(-1 * var(--space-2));
    }

    /* A phone: one block, with the hours as its first rows and the days as the last one. */
    @include bp.below(tablet) {
      .group {
        gap: 0;
        padding: 0;
        border-radius: var(--radius-xl);
      }

      .days {
        order: 1;
        justify-content: space-between;
        margin-inline: var(--space-4);
        padding-block: var(--space-3);
        border-top: 1px solid var(--line);
      }

      .day:not([aria-pressed='true']) {
        background: var(--surface-3);
      }

      .total {
        display: none;
      }

      /* In line with the rows of the blocks. */
      .add {
        margin-left: 0;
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
              class="day tap"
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
