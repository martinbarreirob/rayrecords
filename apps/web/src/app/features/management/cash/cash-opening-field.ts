import { Component, input, linkedSignal, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { formatCents } from '../../../core/format';
import { NumericInput } from '../../../core/ui/numeric-input';
import { drawerCentsFrom, followField } from './cash-logic';

/**
 * «Fondo inicial»: the cash the drawer started the period with. It starts from what the previous
 * close left (`carried`), and it can be set to something else when the drawer changed in between
 * (an invoice paid from it, cash taken out). Under it, what the previous close left, with a link
 * back to it once it was changed. The count, the close and the correction of a close use it.
 */
@Component({
  selector: 'app-cash-opening-field',
  imports: [FormsModule, NumericInput],
  styles: `
    :host {
      display: block;
    }

    .opening {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 160px;
      align-items: center;
      gap: var(--space-1) var(--space-3);

      label {
        font-weight: 500;
      }

      .input {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }

      .hint {
        grid-column: 1 / -1;

        &.danger {
          color: var(--danger);
        }
      }

      .link {
        margin-left: var(--space-1);
        font-size: inherit;
      }
    }
  `,
  template: `
    <div class="opening">
      <label [for]="inputId()">Fondo inicial</label>
      <input
        class="input num"
        appNumeric="decimal"
        inputmode="decimal"
        autocomplete="off"
        [id]="inputId()"
        [attr.aria-invalid]="invalid() || null"
        [attr.aria-describedby]="inputId() + '-hint'"
        [ngModel]="text()"
        (ngModelChange)="type($event)"
      />
      <p class="hint" [class.danger]="invalid()" [id]="inputId() + '-hint'">
        @if (invalid()) {
          Escribe una cantidad en euros.
        } @else if (carried() === null) {
          Lo que había en la caja al empezar.
        } @else if (carried() === opening()) {
          Lo que dejó el cierre anterior. Cámbialo si la caja se usó entre medias.
        } @else {
          El cierre anterior dejó {{ money(carried()!) }}.
          <button type="button" class="link" (click)="openingChange.emit(carried()!)">
            Usar ese
          </button>
        }
      </p>
    </div>
  `,
})
export class CashOpeningField {
  /** The float now. */
  readonly opening = input.required<number>();
  /** What the previous close left; `null` when there is nothing to compare with. */
  readonly carried = input<number | null>(null);
  readonly inputId = input('cash-opening');
  /** A valid amount was typed (or «Usar ese» pressed). */
  readonly openingChange = output<number>();

  protected readonly money = formatCents;
  protected readonly text = linkedSignal<number, string>({
    source: this.opening,
    computation: (cents, previous) => followField(cents, previous),
  });
  protected readonly invalid = linkedSignal({ source: this.opening, computation: () => false });

  protected type(text: string): void {
    this.text.set(text);
    const cents = drawerCentsFrom(text || '0');
    this.invalid.set(cents === null);
    if (cents !== null && cents !== this.opening()) this.openingChange.emit(cents);
  }
}
