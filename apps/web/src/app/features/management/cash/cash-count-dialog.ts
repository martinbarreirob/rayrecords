import { Component, computed, input, model, output } from '@angular/core';
import { CardModal } from '../../../core/ui/card-modal';
import { CashBalance } from './cash-balance';
import { CashCountGrid } from './cash-count-grid';
import { countedOf, type CountState } from './cash-logic';
import { CashOpeningField } from './cash-opening-field';

/**
 * «Contar efectivo»: the drawer note by note and coin by coin (or its total alone), against what it
 * should hold, with the float it started from, which can be set here when it was not what the last
 * close left. The count and the float are the page's (it keeps them across a reload); this dialog
 * edits them and says when the count is taken as good with «Guardar recuento».
 */
@Component({
  selector: 'app-cash-count-dialog',
  imports: [CardModal, CashBalance, CashCountGrid, CashOpeningField],
  styleUrl: './cash-dialogs.scss',
  template: `
    <app-card-modal
      heading="Contar efectivo"
      [open]="open()"
      [width]="620"
      [guarded]="false"
      saveLabel="Guardar recuento"
      (confirmed)="saved.emit()"
      (closed)="closed.emit()"
    >
      <app-cash-count-grid
        [counts]="counts()"
        (countsChange)="counts.set($event)"
        [total]="total()"
        (totalChange)="total.set($event)"
      />

      <app-cash-opening-field
        class="opening-row"
        inputId="cash-count-opening"
        [opening]="openingCents()"
        [carried]="carriedCents()"
        (openingChange)="openingChange.emit($event)"
      />

      <app-cash-balance [expected]="expectedCents()" [counted]="counted()">
        <small expectedNote class="sum-hint">(fondo + efectivo ± movimientos)</small>
      </app-cash-balance>
      <button foot type="button" class="btn ghost start" [disabled]="!counted()" (click)="reset()">
        Poner a cero
      </button>
    </app-card-modal>
  `,
})
export class CashCountDialog {
  readonly open = input(false);
  /** What the drawer should hold: the float, the cash taken and the movements. */
  readonly expectedCents = input(0);
  /** How many of each note and coin: the page's count, edited here. */
  readonly counts = model<CountState>({});
  /** The drawer counted as a total; `null` while it is counted note by note. */
  readonly total = model<number | null>(null);
  /** The float the period started from, and what the last close left. */
  readonly openingCents = input(0);
  readonly carriedCents = input<number | null>(null);
  readonly openingChange = output<number>();
  /** «Guardar recuento»: the count stands. */
  readonly saved = output<void>();
  readonly closed = output<void>();

  protected readonly counted = computed(() => countedOf(this.counts(), this.total()));

  /** «Poner a cero»: nothing counted, in whichever way it is being counted. */
  protected reset(): void {
    this.counts.set({});
    if (this.total() !== null) this.total.set(0);
  }
}
