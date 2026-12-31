import { Component, computed, input, model, output } from '@angular/core';
import { DISC_PAIRS, isPalettePair } from './disc';
import { Icon } from './icon';

/**
 * Chooses the two colours of a mark (a category, a supplier): the pairs of the palette and, at the
 * end of the row, the button that opens the pickers for colours of one's own. `--pair-size` and
 * `--pair-text` set how big each pair gets and its letters.
 */
@Component({
  selector: 'app-color-pairs',
  imports: [Icon],
  styles: `
    @use './breakpoints' as bp;

    :host {
      display: block;
    }

    /* One row of eleven equal columns that shrink with the dialog; on a phone two, for the finger. */
    .pairs {
      display: grid;
      grid-template-columns: repeat(11, minmax(0, 1fr));
      gap: var(--space-2);

      @include bp.below(tablet) {
        grid-template-columns: repeat(6, minmax(0, 1fr));
        justify-items: center;
      }
    }

    .pair {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      aspect-ratio: 1;
      width: 100%;
      max-width: var(--pair-size, 34px);
      padding: 0;
      border: 0;
      border-radius: 50%;
      font-size: var(--pair-text, var(--text-sm));
      font-weight: 700;
      cursor: pointer;

      @include bp.below(tablet) {
        max-width: 40px;
      }

      &[aria-pressed='true'] {
        outline: 2px solid var(--accent-text);
        outline-offset: 2px;
      }
    }

    .custom-toggle {
      background: var(--control);
      color: var(--text);
      font-size: 18px;

      &:hover,
      &[aria-expanded='true'] {
        background: var(--control-hover);
      }
    }

    .custom {
      display: flex;
      gap: var(--space-4);
      margin-top: var(--space-3);

      &[hidden] {
        display: none;
      }

      label {
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
        cursor: pointer;
      }

      input {
        width: 30px;
        height: 30px;
        padding: 0;
        border: 0;
        background: none;
        cursor: pointer;
      }
    }
  `,
  template: `
    <div class="pairs">
      @for (pair of pairs; track pair.color) {
        <button
          type="button"
          class="pair"
          [style.background-color]="pair.disc.background"
          [style.color]="pair.disc.color"
          [attr.aria-label]="'Combinación ' + ($index + 1)"
          [attr.aria-pressed]="pair.color === color() && pair.iconColor === ink()"
          (click)="color.set(pair.color); ink.set(pair.iconColor); picked.emit()"
        >
          {{ sample() }}
        </button>
      }
      <button
        type="button"
        class="pair custom-toggle"
        aria-label="Colores propios"
        title="Colores propios"
        [attr.aria-controls]="customId()"
        [attr.aria-expanded]="customOpen()"
        [attr.aria-pressed]="isCustom()"
        (click)="customOpen.set(!customOpen())"
      >
        <app-icon name="palette" />
      </button>
    </div>
    <div class="custom" [id]="customId()" [hidden]="!customOpen()">
      <label>
        <input
          #bg
          type="color"
          [value]="color()"
          (input)="color.set(bg.value)"
          (change)="picked.emit()"
        />
        Fondo
      </label>
      <label>
        <input
          #fg
          type="color"
          [value]="ink()"
          (input)="ink.set(fg.value)"
          (change)="picked.emit()"
        />
        {{ inkLabel() }}
      </label>
    </div>
  `,
})
export class ColorPairs {
  /** They follow the system picker while it is dragged; `picked` says a choice is final. */
  readonly color = model.required<string>();
  readonly ink = model.required<string>();
  readonly customOpen = model.required<boolean>();
  /** What each pair is shown with: a letter, the initials of the supplier. */
  readonly sample = input('A');
  /** What the second colour paints. */
  readonly inkLabel = input.required<string>();
  /** Id of the block with the own colours. */
  readonly customId = input.required<string>();
  readonly picked = output<void>();

  protected readonly pairs = DISC_PAIRS;
  protected readonly isCustom = computed(() => !isPalettePair(this.color(), this.ink()));
}
