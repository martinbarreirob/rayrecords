import { Component, ElementRef, effect, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CardModal } from '../../../core/ui/card-modal';
import { centsToField, denominationLabel, eurosToCents, formatCents } from '../../../core/format';
import { NumericInput } from '../../../core/ui/numeric-input';

/**
 * Asks for an amount before something goes to the cart: the price of a product that has none of its
 * own, or what a gift voucher is worth. It only collects it; the host adds it.
 */
@Component({
  selector: 'app-amount-dialog',
  imports: [CardModal, FormsModule, NumericInput],
  styles: `
    form {
      display: grid;
      gap: var(--space-4);
    }
  `,
  template: `
    <app-card-modal
      [heading]="heading()"
      [open]="open()"
      [width]="420"
      (shown)="focusAmount()"
      [error]="message()"
      saveLabel="Añadir al carrito"
      saveForm="amount-form"
      (closed)="closed.emit()"
    >
      <form class="field-rows" id="amount-form" novalidate (submit)="submit($event)">
        <p class="muted">{{ hint() }}</p>
        <label class="field">
          <span>{{ label() }}</span>
          <input
            #amountInput
            id="amount-value"
            class="input num"
            type="text"
            name="amount"
            inputmode="decimal"
            appNumeric="decimal"
            autocomplete="off"
            maxlength="12"
            placeholder="0,00"
            [attr.aria-invalid]="message() ? 'true' : null"
            [ngModel]="amount()"
            (ngModelChange)="amount.set($event ?? '')"
          />
        </label>
        @if (presets().length) {
          <div class="row" role="group" aria-label="Importes habituales">
            @for (cents of presets(); track cents) {
              <button type="button" class="btn sm" (click)="confirm(cents)">
                {{ presetLabel(cents) }}
              </button>
            }
          </div>
        }
      </form>
    </app-card-modal>
  `,
})
export class AmountDialog {
  readonly open = input(false);
  readonly heading = input.required<string>();
  readonly hint = input('');
  readonly label = input('Importe (€)');
  /** The amount it opens with; 0 for an empty box. */
  readonly startCents = input(0);
  readonly maxCents = input(100_000_00);
  /** Usual amounts, each added with one press. */
  readonly presets = input<readonly number[]>([]);

  readonly confirmed = output<number>();
  readonly closed = output<void>();

  protected readonly presetLabel = denominationLabel;
  protected readonly amount = signal('');
  protected readonly message = signal('');
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('amountInput');

  constructor() {
    // Every opening starts over.
    effect(() => {
      if (!this.open()) return;
      this.amount.set(this.startCents() ? centsToField(this.startCents()) : '');
      this.message.set('');
    });
  }

  protected focusAmount(): void {
    const field = this.field()?.nativeElement;
    field?.focus();
    field?.select();
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.confirm(eurosToCents(this.amount()));
  }

  protected confirm(cents: number | null): void {
    if (cents === null || cents <= 0) this.message.set('Escribe un importe mayor que cero');
    else if (cents > this.maxCents())
      this.message.set(`El importe no puede pasar de ${formatCents(this.maxCents())}`);
    else {
      this.confirmed.emit(cents);
      return;
    }
    this.focusAmount();
  }
}
