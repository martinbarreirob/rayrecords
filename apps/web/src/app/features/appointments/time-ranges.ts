import { Component, computed, input, linkedSignal, output, untracked } from '@angular/core';
import {
  MAX_DAY_RANGES,
  MORNING,
  floorToStep,
  fromMinutes,
  toMinutes,
  type TimeRange,
} from '@rayrecords/shared';
import { durationLabel } from '../../core/day-labels';
import { Icon } from '../../core/ui/icon';
import { TimeField } from '../../core/ui/time-field';

const LAST = 23 * 60 + 55;
const NOON = 12 * 60;

/**
 * The opening stretches of a day; none means closed. Each is a row that says its hours, as in iOS:
 * pressing it opens under it the two times and the way to take it out, one row at a time.
 */
@Component({
  selector: 'app-time-ranges',
  imports: [Icon, TimeField],
  styles: `
    @use '../../core/ui/breakpoints' as bp;
    @use '../../core/ui/surface';

    :host {
      @include surface.form-block;
      @include surface.rule-between(var(--text-start), var(--space-4));

      /* Where the text of a row starts, past its icon: the lines between the rows start there too. */
      --text-start: calc(var(--space-4) + 22px + var(--space-3));

      display: block;
    }

    .row,
    .add,
    .remove {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      width: 100%;
      min-height: var(--form-row);
      padding: var(--space-2) var(--space-4);
      border: 0;
      border-radius: var(--radius-xl);
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }

    .row > app-icon,
    .add > app-icon {
      flex: none;
      width: 22px;
      color: var(--muted);
      font-size: 22px;
    }

    .hours {
      flex: 1 1 auto;
      min-width: 0;
      line-height: 20px;

      strong,
      small {
        display: block;
      }

      strong {
        font-weight: 500;
      }

      small {
        color: var(--muted);
        font-size: var(--text-sm);
      }
    }

    .row > .more {
      width: auto;
      font-size: 18px;
      transition: transform var(--motion) var(--ease);
    }

    .row[aria-expanded='true'] > .more {
      transform: rotate(90deg);
    }

    .add {
      color: var(--accent-text);
      font-weight: 500;

      > app-icon {
        color: inherit;
      }
    }

    .edit {
      padding: 0 var(--space-4) var(--space-2) var(--text-start);
      animation: rise-in var(--motion) var(--ease);
      --from-y: -6px;
    }

    .ends {
      --control: var(--surface);

      display: grid;
      grid-template-columns: repeat(2, minmax(0, 9rem));
      gap: var(--space-2);
    }

    .remove {
      width: auto;
      min-height: var(--control-height);
      padding-inline: 0;
      color: var(--danger);
    }

    /* A phone: the two times are rows of the same block, in line with the hours above. */
    @include bp.below(tablet) {
      .row,
      .add,
      .remove {
        font-size: var(--text-lg);
      }

      .edit {
        @include surface.rule-between(var(--space-4), var(--space-4));

        padding: 0 0 var(--space-1) calc(var(--text-start) - var(--space-4));
      }

      /* The pill says which one is being changed: its row does not light up inside the block. */
      .ends {
        --control: transparent;
        --control-hover: transparent;
      }

      .remove {
        width: 100%;
        min-height: 48px;
        padding-inline: var(--space-4);
      }
    }
  `,
  template: `
    @for (r of ranges(); track $index; let i = $index) {
      <div class="range">
        <button
          type="button"
          class="row"
          [attr.aria-expanded]="open() === i"
          [attr.aria-controls]="open() === i ? idPrefix() + '-edit-' + i : null"
          (click)="open.set(open() === i ? -1 : i)"
        >
          <app-icon name="clock" />
          <span class="hours">
            <strong class="num">{{ r.start }}–{{ r.end }}</strong>
            @if (r.end > r.start) {
              <small>{{ lasts(r) }}</small>
            }
          </span>
          <app-icon class="more" name="chevron-right" />
        </button>
        @if (open() === i) {
          <div class="edit" [id]="idPrefix() + '-edit-' + i">
            <div class="ends field-rows">
              <div class="field">
                <label [for]="idPrefix() + '-start-' + i">De</label>
                <app-time-field
                  [inputId]="idPrefix() + '-start-' + i"
                  [required]="true"
                  [value]="r.start"
                  (valueChange)="set(i, { start: $event })"
                />
              </div>
              <div class="field">
                <label [for]="idPrefix() + '-end-' + i">A</label>
                <app-time-field
                  [inputId]="idPrefix() + '-end-' + i"
                  [required]="true"
                  [value]="r.end"
                  (valueChange)="set(i, { end: $event })"
                />
              </div>
            </div>
            <!-- The only one stays: to close the day is asked for by its name. -->
            @if (ranges().length > 1) {
              <button
                type="button"
                class="remove"
                [attr.aria-label]="'Quitar de ' + r.start + ' a ' + r.end"
                (click)="remove(i)"
              >
                Quitar
              </button>
            }
          </div>
        }
      </div>
    }
    @if (ranges().length < most && room()) {
      <button type="button" class="add" (click)="add()">
        <app-icon name="plus" /> Añadir horario
      </button>
    }
  `,
})
export class TimeRanges {
  readonly ranges = input.required<readonly TimeRange[]>();
  readonly idPrefix = input.required<string>();
  /** The hours were already read outside and pressed to change them: with only one, it is open. */
  readonly startOpen = input(false);
  readonly rangesChange = output<TimeRange[]>();

  protected readonly most = MAX_DAY_RANGES;
  private readonly from = computed(() => Math.min(...this.ranges().map((r) => toMinutes(r.start))));
  private readonly to = computed(() => Math.max(...this.ranges().map((r) => toMinutes(r.end))));
  /** An hour at least, before the first stretch or after the last one. */
  protected readonly room = computed(() => this.from() >= 60 || LAST - this.to() >= 60);
  /** The stretch being changed; -1 for none. */
  protected readonly open = linkedSignal<number>(() =>
    this.startOpen() && untracked(this.ranges).length === 1 ? 0 : -1,
  );

  protected lasts({ start, end }: TimeRange): string {
    return durationLabel(toMinutes(end) - toMinutes(start));
  }

  /** An emptied field keeps its time; one off the five-minute grid goes to the step before. */
  protected set(index: number, patch: Partial<TimeRange>): void {
    const [key, value] = Object.entries(patch)[0] as [keyof TimeRange, string];
    if (!value) return;
    const time = fromMinutes(floorToStep(toMinutes(value)));
    this.rangesChange.emit(
      this.ranges().map((r, i) => (i === index ? { ...r, [key]: time } : { ...r })),
    );
  }

  /**
   * Four hours long, two after the last stretch. It goes before the first one when there is no room
   * left after it, or when the whole morning is free; a closed day gets a morning.
   */
  protected add(): void {
    const ranges = this.ranges();
    const from = this.from();
    const to = this.to();
    const before = LAST - to < (from >= NOON ? 360 : 60);
    const start = before ? Math.max(0, from - 360) : Math.min(LAST - 60, to + 120);
    const end = before ? Math.max(60, from - 120) : Math.min(LAST, start + 240);
    const range = ranges.length ? { start: fromMinutes(start), end: fromMinutes(end) } : MORNING;
    this.open.set(before ? 0 : ranges.length);
    this.rangesChange.emit(before ? [range, ...ranges] : [...ranges, range]);
  }

  protected remove(index: number): void {
    this.open.set(-1);
    this.rangesChange.emit(this.ranges().filter((_, i) => i !== index));
  }
}
