import { Component, computed, model } from '@angular/core';
import { DEFAULT_TIME_ZONE, todayIn } from '@rayrecords/shared';
import { DateField } from '../../core/ui/date-field';
import {
  RANGE_PRESETS,
  orderedRange,
  presetOf,
  presetRange,
  type DateRange,
} from './tickets/tickets-logic';

/** The days of a list, up to today, as fields of an `app-filter-menu`: the shortcuts and both ends. */
@Component({
  selector: 'app-date-range-filter',
  host: { class: 'field-rows' },
  imports: [DateField],
  styles: `
    :host,
    .ends {
      display: contents;
    }
  `,
  template: `
    <div class="field wide">
      <span id="range-label">Fecha</span>
      <div class="row presets" role="group" aria-labelledby="range-label">
        @for (preset of presets; track preset.id) {
          <button
            type="button"
            class="chip"
            [attr.aria-pressed]="active() === preset.id"
            (click)="set(rangeOf(preset.id, today))"
          >
            {{ preset.label }}
          </button>
        }
      </div>
    </div>
    <div class="ends field-rows">
      <div class="field">
        <label for="range-from">Desde</label>
        <app-date-field
          inputId="range-from"
          [value]="range().from"
          [max]="today"
          (valueChange)="set({ from: $event, to: range().to })"
        />
      </div>
      <div class="field">
        <label for="range-to">Hasta</label>
        <app-date-field
          inputId="range-to"
          [value]="range().to"
          [max]="today"
          (valueChange)="set({ from: range().from, to: $event })"
        />
      </div>
    </div>
  `,
})
export class DateRangeFilter {
  readonly range = model.required<DateRange>();

  protected readonly presets = RANGE_PRESETS;
  protected readonly rangeOf = presetRange;
  protected readonly today = todayIn(DEFAULT_TIME_ZONE);
  protected readonly active = computed(() => presetOf(this.range(), this.today));

  /** The same days again change nothing: the list is not asked for once more. */
  protected set(range: DateRange): void {
    const next = orderedRange(range);
    const { from, to } = this.range();
    if (next.from !== from || next.to !== to) this.range.set(next);
  }
}
