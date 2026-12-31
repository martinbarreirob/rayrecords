import { Component, input, linkedSignal, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { CashClose } from '@rayrecords/shared';
import { CardModal } from '../../../core/ui/card-modal';
import { formatCents } from '../../../core/format';

/**
 * «Reabrir cierre»: says what reopening the last close does and asks, optionally, why. Its tickets
 * and movements are open again until the till is closed again, which saves it under its number.
 */
@Component({
  selector: 'app-cash-reopen-dialog',
  imports: [CardModal, FormsModule],
  styleUrl: './cash-dialogs.scss',
  template: `
    <app-card-modal
      [heading]="close() ? 'Reabrir el cierre n.º ' + close()!.number : 'Reabrir cierre'"
      [open]="!!close()"
      [width]="460"
      [saveLabel]="busy() ? 'Reabriendo…' : 'Reabrir'"
      [saveDisabled]="busy()"
      saveWide
      saveIcon="lock-open"
      (confirmed)="confirm()"
      (closed)="closed.emit()"
    >
      @if (close(); as c) {
        <div class="close-body">
          <p class="lead">
            @if (c.totals.tickets === 1) {
              Su ticket vuelve a estar abierto: podrás editarlo, anularlo o dejarlo para el
              siguiente cierre, y lo que vendas ahora se suma a él.
            } @else {
              Sus {{ c.totals.tickets }} tickets vuelven a estar abiertos: podrás editarlos,
              anularlos o dejarlos para el siguiente cierre, y lo que vendas ahora se suma a ellos.
            }
            Al cerrar la caja se guarda otra vez como el n.º {{ c.number }}, con un Z nuevo.
          </p>
          @if (c.withdrawnCents) {
            <p class="hint">
              Los {{ money(c.withdrawnCents) }} que se llevaron al banco ya no están en la caja: se
              apuntan como una salida para que el recuento cuadre.
            </p>
          }
          <div class="field-rows">
            <label class="field">
              <span>Motivo</span>
              <textarea
                class="textarea"
                rows="2"
                maxlength="500"
                placeholder="Opcional: faltaba un ticket, un pago mal marcado…"
                [ngModel]="reason()"
                (ngModelChange)="reason.set($event)"
              ></textarea>
            </label>
          </div>
          @if (error(); as message) {
            <p class="alert" role="alert">{{ message }}</p>
          }
        </div>
      }
    </app-card-modal>
  `,
})
export class CashReopenDialog {
  readonly close = input<CashClose | null>(null);
  readonly busy = input(false);
  readonly error = input('');
  readonly confirmed = output<string>();
  readonly closed = output<void>();

  protected readonly money = formatCents;
  /** A new close to reopen starts with no reason. */
  protected readonly reason = linkedSignal({ source: this.close, computation: () => '' });

  protected confirm(): void {
    if (this.busy() || !this.close()) return;
    this.confirmed.emit(this.reason().trim());
  }
}
