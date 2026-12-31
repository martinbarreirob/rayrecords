import { Component, input, model } from '@angular/core';
import {
  APPOINTMENT_COLORS,
  APPOINTMENT_COLOR_LABELS,
  type AppointmentColor,
} from '@rayrecords/shared';
import { Icon } from '../../core/ui/icon';

/** The colours of the agenda as discs, one of them chosen. */
@Component({
  selector: 'app-color-discs',
  imports: [Icon],
  host: { role: 'group', '[attr.aria-labelledby]': 'labelledBy()' },
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    :host {
      display: flex;
      justify-content: space-between;
      max-width: 300px;
      padding: 2px;
    }

    button {
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: var(--hue-text);
      color: var(--hue-soft);
      cursor: pointer;

      &[aria-pressed='true'] {
        outline: 2px solid var(--text);
        outline-offset: 2px;
      }
    }

    @include bp.below(tablet) {
      :host {
        max-width: none;
        padding: 0 4px;
      }
    }
  `,
  template: `
    @for (color of colors; track color) {
      <button
        type="button"
        [class]="'tap hue-' + color"
        [attr.aria-label]="labels[color]"
        [title]="labels[color]"
        [attr.aria-pressed]="color === value()"
        (click)="value.set(color)"
      >
        @if (color === value()) {
          <app-icon name="check" />
        }
      </button>
    }
  `,
})
export class ColorDiscs {
  readonly value = model.required<AppointmentColor>();
  /** The id of the text that names them. */
  readonly labelledBy = input.required<string>();

  protected readonly colors = APPOINTMENT_COLORS;
  protected readonly labels = APPOINTMENT_COLOR_LABELS;
}
