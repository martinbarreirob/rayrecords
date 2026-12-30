import { Component, computed, effect, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { normalizeCode } from '@rayrecords/shared';
import { CardModal } from '../../../core/ui/card-modal';
import { formatCents } from '../../../core/format';

/**
 * Confirms that a voucher is voided: it shows its code and asks for it to be typed again, so one is
 * never voided by a slip of the finger. It only collects the confirmation: the host voids it and
 * reports back through `saving` and `error`.
 */
@Component({
  selector: 'app-voucher-void-dialog',
  imports: [CardModal, FormsModule],
  styles: `
    @use './dialogs';

    @include dialogs.void;
  `,
  template: `
    <app-card-modal
      heading="Anular vale"
      [open]="open()"
      [width]="440"
      [error]="error()"
      [saveLabel]="saving() ? 'Anulando…' : 'Anular vale'"
      saveForm="voucher-void-form"
      [saveDisabled]="!matches() || saving()"
      saveTone="danger"
      (closed)="closed.emit()"
    >
      <form class="field-rows" id="voucher-void-form" novalidate (submit)="submit($event)">
        <div class="code">
          <span class="muted">Le quedan {{ money(balanceCents()) }}</span>
          <strong>{{ code() }}</strong>
        </div>
        <p class="muted">
          El vale dejará de funcionar y el cliente perderá lo que le queda. Seguirá en la lista
          marcado como anulado; las ventas que ya pagó no cambian. No se puede deshacer.
        </p>
        <label class="field">
          <span>Escribe el código del vale para confirmarlo</span>
          <input
            id="voucher-void-code"
            class="input"
            type="text"
            name="code"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            maxlength="20"
            [placeholder]="code()"
            [ngModel]="typed()"
            (ngModelChange)="typed.set($event ?? '')"
          />
        </label>
      </form>
    </app-card-modal>
  `,
})
export class VoucherVoidDialog {
  readonly open = input(false);
  readonly code = input.required<string>();
  /** What the customer loses. */
  readonly balanceCents = input.required<number>();
  /** The host is voiding it: the button waits. */
  readonly saving = input(false);
  /** What went wrong when the host voided it. */
  readonly error = input('');

  /** The code as it was typed. */
  readonly confirmed = output<string>();
  readonly closed = output<void>();

  protected readonly money = formatCents;
  protected readonly typed = signal('');
  /** Upper or lower case, with or without the dash: «vl7k3q9x» is VL-7K3Q9X. */
  protected readonly matches = computed(() => normalizeCode(this.typed(), 'VL') === this.code());

  constructor() {
    // Every opening starts empty.
    effect(() => {
      if (this.open()) this.typed.set('');
    });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (this.matches() && !this.saving()) this.confirmed.emit(this.typed());
  }
}
