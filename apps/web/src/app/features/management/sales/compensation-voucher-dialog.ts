import { Component, effect, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAX_COMPENSATION_CENTS, type CreateCompensationVoucher } from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { eurosToCents, formatCents } from '../../../core/format';

/**
 * Makes a compensation voucher: one given to a customer at no charge (an apology, a courtesy), so
 * what it pays for is not a sale in the cash close. It asks for the amount and, optionally, why it
 * is given; the host creates and prints it and reports back through `saving` and `error`.
 */
@Component({
  selector: 'app-compensation-voucher-dialog',
  imports: [DialogModule, FormsModule],
  styles: `
    form {
      display: grid;
      gap: var(--space-4);
    }
  `,
  template: `
    <p-dialog
      header="Vale de compensación"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: 'min(420px, 94vw)' }"
    >
      <form id="compensation-voucher-form" novalidate (submit)="submit($event)">
        <p class="muted">
          El vale se entrega sin cobrar nada. Lo que se pague con él no cuenta como venta en el
          cierre de caja.
        </p>
        <label class="field">
          <span>Importe (€)</span>
          <input
            id="compensation-voucher-amount"
            class="input num"
            type="text"
            name="amount"
            inputmode="decimal"
            autocomplete="off"
            spellcheck="false"
            maxlength="12"
            placeholder="0,00"
            [attr.aria-invalid]="invalid() ? 'true' : null"
            [ngModel]="amount()"
            (ngModelChange)="amount.set($event ?? '')"
          />
        </label>
        <label class="field">
          <span>Motivo (opcional)</span>
          <input
            id="compensation-voucher-reason"
            class="input"
            type="text"
            name="reason"
            autocomplete="off"
            maxlength="200"
            placeholder="Por ejemplo, un disco que llegó rayado"
            [ngModel]="reason()"
            (ngModelChange)="reason.set($event ?? '')"
          />
        </label>
      </form>

      <ng-template #footer>
        <div class="dialog-foot">
          @if (message() || error(); as text) {
            <p class="alert" role="alert">{{ text }}</p>
          }
          <button type="button" class="btn" (click)="closed.emit()">Cancelar</button>
          <button
            type="submit"
            form="compensation-voucher-form"
            class="btn primary"
            [disabled]="saving()"
          >
            {{ saving() ? 'Creando…' : 'Crear e imprimir' }}
          </button>
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class CompensationVoucherDialog {
  readonly open = input(false);
  /** The host is creating it: the button waits. */
  readonly saving = input(false);
  /** What went wrong when the host created it. */
  readonly error = input('');

  readonly confirmed = output<CreateCompensationVoucher>();
  readonly closed = output<void>();

  protected readonly amount = signal('');
  protected readonly reason = signal('');
  protected readonly invalid = signal(false);
  protected readonly message = signal('');

  constructor() {
    // Every opening starts empty.
    effect(() => {
      if (!this.open()) return;
      this.amount.set('');
      this.reason.set('');
      this.invalid.set(false);
      this.message.set('');
    });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (this.saving()) return;
    const cents = eurosToCents(this.amount());
    const problem =
      cents === null || cents <= 0
        ? 'Escribe un importe mayor que cero'
        : cents > MAX_COMPENSATION_CENTS
          ? `El importe no puede pasar de ${formatCents(MAX_COMPENSATION_CENTS)}`
          : '';
    if (problem || cents === null) {
      this.invalid.set(true);
      this.message.set(problem);
      document.getElementById('compensation-voucher-amount')?.focus();
      return;
    }
    this.invalid.set(false);
    this.message.set('');
    const reason = this.reason().trim();
    this.confirmed.emit({ amountCents: cents, ...(reason && { reason }) });
  }
}
