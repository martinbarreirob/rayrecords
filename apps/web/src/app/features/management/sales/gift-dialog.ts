import { Component, computed, effect, inject, input, output, untracked } from '@angular/core';
import { expiryAfter } from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { BusinessStore } from '../../../core/business/business.store';
import { formatLongDate } from '../../../core/format';
import type { CartRow } from './sales-logic';

/**
 * «Ticket regalo»: shows the copy without prices that will be printed with the ticket, with the
 * last day for exchanges, so the cashier adds it (or takes it off) knowing what the customer gets.
 * The gift code is only made when the ticket is printed.
 */
@Component({
  selector: 'app-gift-dialog',
  imports: [DialogModule],
  styles: `
    @use '../tickets/dialogs';

    @include dialogs.preview;

    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }

    li {
      padding: var(--space-2) 0;
      border-top: 1px solid var(--line);
    }

    .remove {
      margin-right: auto;
    }
  `,
  template: `
    <p-dialog
      header="Ticket regalo"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: 'min(440px, 94vw)' }"
      [breakpoints]="{ '767px': '100vw' }"
    >
      <p class="hint">Además del ticket normal se imprime esta copia, sin precios.</p>
      @if (rows().length) {
        <section class="preview" aria-label="Vista previa del ticket regalo">
          <h3>
            <span>Ticket regalo</span>
            <span class="muted">RG-······</span>
          </h3>
          <ul>
            @for (row of rows(); track row.productId) {
              <li>{{ row.quantity }} × {{ row.name }}</li>
            }
          </ul>
          <span class="muted">
            @if (until(); as last) {
              Cambios hasta el {{ last }}.
            }
            El código se genera al imprimir.
          </span>
        </section>
      } @else {
        <p class="alert warning" role="status">Añade antes los productos que se regalan.</p>
      }

      <ng-template #footer>
        <div class="dialog-foot">
          @if (on()) {
            <button type="button" class="btn ghost remove" (click)="removed.emit()">
              Quitar regalo
            </button>
          }
          <button type="button" class="btn" (click)="closed.emit()">Cancelar</button>
          <button
            type="button"
            class="btn primary"
            [disabled]="!rows().length"
            (click)="added.emit()"
          >
            {{ on() ? 'Mantener' : 'Añadir ticket regalo' }}
          </button>
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class GiftDialog {
  private readonly business = inject(BusinessStore);

  readonly open = input(false);
  /** What is being sold: the gift copy lists it without prices. */
  readonly rows = input<readonly CartRow[]>([]);
  /** The sale already carries a gift ticket. */
  readonly on = input(false);
  readonly added = output<void>();
  readonly removed = output<void>();
  readonly closed = output<void>();

  /** The last day for exchanges, as the gift copy prints it; none when the shop sets no period. */
  protected readonly until = computed(() => {
    const last = expiryAfter(new Date(), this.business.business().giftDays);
    return last ? formatLongDate(last) : '';
  });

  constructor() {
    effect(() => {
      if (this.open()) untracked(() => this.business.load());
    });
  }
}
