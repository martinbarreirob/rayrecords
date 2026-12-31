import {
  Component,
  Injector,
  afterNextRender,
  inject,
  input,
  linkedSignal,
  model,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { denominationLabel, formatCents } from '../../../core/format';
import { NumericInput } from '../../../core/ui/numeric-input';
import {
  COINS,
  NOTES,
  countedOf,
  drawerCentsFrom,
  followField,
  nextDenomination,
  quantityFrom,
  type CountState,
} from './cash-logic';

/**
 * The drawer note by note and coin by coin: a box per note and coin with what it adds up to, notes
 * on one side and coins on the other. Enter goes to the next one, and from the last one to the
 * element `doneId` names (the button that saves the count). Or, with «Solo el total», one box for
 * the whole drawer (`total`), with the notes and coins kept aside in case it goes back. «Contar
 * efectivo» and «Corregir arqueo» both use it.
 */
@Component({
  selector: 'app-cash-count-grid',
  imports: [FormsModule, NumericInput],
  styles: `
    @use '../../../core/ui/breakpoints' as bp;

    .mode {
      margin-bottom: var(--space-4);
    }

    .total {
      display: grid;
      margin-bottom: var(--space-4);

      .input {
        min-height: var(--control-height-lg);
        font-size: var(--text-xl);
        font-weight: 600;
      }
    }

    .denoms {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-2) var(--space-5);
      margin-bottom: var(--space-4);
    }

    .denom-group {
      display: grid;
      align-content: start;
      gap: 6px;
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }

    .denom {
      display: grid;
      grid-template-columns: 52px 72px minmax(0, 1fr);
      align-items: center;
      gap: var(--space-3);

      .input {
        min-height: var(--control-height-sm);
        text-align: right;
      }
    }

    .num,
    .denom-value {
      font-variant-numeric: tabular-nums;
    }

    .denom-value {
      font-weight: 500;
    }

    .denom-sum {
      text-align: right;

      &.muted {
        color: var(--muted);
      }
    }

    @include bp.below(tablet) {
      .denoms {
        grid-template-columns: minmax(0, 1fr);
      }

      .denom .input {
        min-height: var(--touch-target);
      }
    }
  `,
  template: `
    <div class="segmented mode" role="group" aria-label="Cómo se cuenta">
      <button type="button" [attr.aria-pressed]="total() === null" (click)="byDenomination()">
        Billetes y monedas
      </button>
      <button type="button" [attr.aria-pressed]="total() !== null" (click)="byTotal()">
        Solo el total
      </button>
    </div>

    @if (total() !== null) {
      <div class="total field-rows">
        <div class="field">
          <label [for]="idPrefix() + '-total'">Total contado</label>
          <input
            class="input num"
            appNumeric="decimal"
            inputmode="decimal"
            autocomplete="off"
            [id]="idPrefix() + '-total'"
            [ngModel]="totalText()"
            (ngModelChange)="setTotal($event)"
            (focus)="select($event)"
            (keydown.enter)="done($event)"
          />
        </div>
      </div>
    } @else {
      <div class="denoms">
        @for (group of groups; track group.label) {
          <fieldset class="denom-group">
            <legend>{{ group.label }}</legend>
            @for (cents of group.values; track cents) {
              <label class="denom">
                <span class="denom-value">{{ denomination(cents) }}</span>
                <input
                  class="input num"
                  appNumeric="integer"
                  inputmode="numeric"
                  autocomplete="off"
                  [id]="idPrefix() + '-' + cents"
                  [attr.aria-label]="'Cantidad de ' + denomination(cents)"
                  [ngModel]="counts()[cents] || null"
                  (ngModelChange)="setCount(cents, $event)"
                  (focus)="select($event)"
                  (keydown.enter)="next($event, cents)"
                />
                <span class="denom-sum num" [class.muted]="!counts()[cents]">
                  {{ money((counts()[cents] ?? 0) * cents) }}
                </span>
              </label>
            }
          </fieldset>
        }
      </div>
    }
  `,
})
export class CashCountGrid {
  /** How many of each note and coin, edited here. */
  readonly counts = model<CountState>({});
  /** The drawer counted as a whole, in cents; `null` while it is counted note by note. */
  readonly total = model<number | null>(null);
  /** The start of each box's id: «cash-count-500» for the 5 € note. */
  readonly idPrefix = input('cash-count');
  /** Where Enter goes from the last coin. */
  readonly doneId = input('cash-count-save');

  private readonly injector = inject(Injector);
  protected readonly money = formatCents;
  protected readonly denomination = denominationLabel;
  protected readonly groups = [
    { label: 'Billetes', values: NOTES },
    { label: 'Monedas', values: COINS },
  ];

  /** The total as typed: it follows `total`, but keeps «15,» while it is being typed. */
  protected readonly totalText = linkedSignal<number | null, string>({
    source: this.total,
    computation: (cents, previous) => followField(cents, previous),
  });

  /** «Solo el total»: one box, starting from what the notes and coins add up to. */
  protected byTotal(): void {
    if (this.total() !== null) return;
    this.total.set(countedOf(this.counts(), null));
    // After the box is drawn and after ngModel writes its value (a task later), which would
    // otherwise leave the caret after «0,00» and refuse what is typed.
    afterNextRender(
      () =>
        setTimeout(() => {
          const box = document.getElementById(this.idPrefix() + '-total') as HTMLInputElement;
          box?.focus();
          box?.select();
        }),
      { injector: this.injector },
    );
  }

  /** «Billetes y monedas»: back to the boxes, as they were left. */
  protected byDenomination(): void {
    this.total.set(null);
  }

  /** What is not an amount counts as nothing; the box keeps what was typed. */
  protected setTotal(text: string): void {
    this.totalText.set(text);
    this.total.set(drawerCentsFrom(text || '0') ?? 0);
  }

  /** Enter in the total goes to `doneId`. */
  protected done(event: Event): void {
    event.preventDefault();
    document.getElementById(this.doneId())?.focus();
  }

  protected setCount(cents: number, value: unknown): void {
    const quantity = quantityFrom(value);
    this.counts.update((counts) => ({ ...counts, [cents]: quantity }));
  }

  /** A quantity box selects what it holds on focus, so typing replaces it. */
  protected select(event: FocusEvent): void {
    (event.target as HTMLInputElement).select();
  }

  /** Enter goes to the next note or coin, and from the last one to `doneId`. */
  protected next(event: Event, cents: number): void {
    event.preventDefault();
    const following = nextDenomination(cents);
    const id = following === null ? this.doneId() : `${this.idPrefix()}-${following}`;
    document.getElementById(id)?.focus();
  }
}
