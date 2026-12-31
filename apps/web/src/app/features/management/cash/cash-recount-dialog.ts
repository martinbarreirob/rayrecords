import { Component, computed, input, linkedSignal, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  DIFFERENCE_NOTE_THRESHOLD_CENTS,
  closeFigures,
  type CashClose,
  type RecountCashClose,
} from '@rayrecords/shared';
import { CardModal } from '../../../core/ui/card-modal';
import { centsToField, eurosToCents, formatCents } from '../../../core/format';
import { NumericInput } from '../../../core/ui/numeric-input';
import { CashBalance } from './cash-balance';
import { CashCountGrid } from './cash-count-grid';
import { countBody, countStateOf, countedOf, type CountState } from './cash-logic';
import { CashOpeningField } from './cash-opening-field';

/**
 * «Corregir arqueo»: the count of the last close done again without reopening it. It starts from
 * what the close says (its notes and coins or its total, the float it started from, what stayed and
 * its note), shows the new difference as
 * it is typed and asks the same as the close: no more kept than counted, enough kept for the
 * tickets left for the next close, and a reason for a difference over the threshold. What the close
 * took in does not change; what it said before is kept as a revision.
 */
@Component({
  selector: 'app-cash-recount-dialog',
  imports: [CardModal, FormsModule, NumericInput, CashBalance, CashCountGrid, CashOpeningField],
  styleUrl: './cash-dialogs.scss',
  template: `
    <app-card-modal
      [heading]="
        close() ? 'Corregir el arqueo del cierre n.º ' + close()!.number : 'Corregir arqueo'
      "
      [open]="!!close()"
      [width]="620"
      [saveLabel]="busy() ? 'Guardando…' : 'Guardar corrección'"
      [saveDisabled]="!canSave()"
      saveIcon="check"
      (confirmed)="confirm()"
      (closed)="closed.emit()"
    >
      @if (close(); as c) {
        <div class="close-body">
          <p class="lead">
            Corrige el recuento, el fondo inicial, lo que se deja en caja y la nota. Sus tickets y
            sus movimientos no cambian; lo que decía antes queda como revisión.
          </p>

          <app-cash-count-grid
            idPrefix="cash-recount"
            doneId="cash-kept-again"
            [counts]="counts()"
            (countsChange)="counts.set($event)"
            [total]="total()"
            (totalChange)="total.set($event)"
          />

          <app-cash-opening-field
            inputId="cash-recount-opening"
            [opening]="opening()"
            [carried]="carried()"
            (openingChange)="opening.set($event)"
          />

          <app-cash-balance [expected]="expected()" [counted]="counted()" />

          <div class="keep field-rows">
            <div class="field">
              <label for="cash-kept-again">Se deja en caja</label>
              <input
                id="cash-kept-again"
                class="input num big"
                appNumeric="decimal"
                inputmode="decimal"
                autocomplete="off"
                [attr.aria-invalid]="!keptValid() || null"
                [ngModel]="keptText()"
                (ngModelChange)="keptText.set($event)"
              />
            </div>
            <div class="field">
              <span>Al banco</span>
              <output class="bank num" for="cash-kept-again">
                {{ keptValid() ? money(figures().withdrawnCents) : '—' }}
              </output>
            </div>
          </div>
          @if (!keptValid()) {
            <p class="hint danger" role="alert">No se puede dejar más de lo contado.</p>
          } @else if (!figures().deferredCovered) {
            <p class="hint danger" role="alert">
              Deja al menos {{ money(c.deferredCents ?? 0) }}: es el efectivo de los tickets que
              pasaron al siguiente cierre.
            </p>
          }

          <div class="texts field-rows">
            <label class="field">
              <span>
                @if (figures().noteNeeded) {
                  Motivo del descuadre (obligatorio por encima de {{ money(threshold) }})
                } @else {
                  Nota
                }
              </span>
              <textarea
                class="textarea"
                rows="2"
                maxlength="500"
                placeholder="Opcional: un descuadre explicado, una incidencia…"
                [ngModel]="note()"
                (ngModelChange)="note.set($event)"
              ></textarea>
            </label>

            <label class="field">
              <span>Por qué se corrige</span>
              <input
                id="cash-recount-reason"
                class="input"
                maxlength="500"
                autocomplete="off"
                placeholder="Opcional"
                [ngModel]="reason()"
                (ngModelChange)="reason.set($event)"
              />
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
export class CashRecountDialog {
  /** The close whose count is corrected; `null` keeps the dialog shut. */
  readonly close = input<CashClose | null>(null);
  readonly busy = input(false);
  readonly error = input('');
  readonly confirmed = output<RecountCashClose>();
  readonly closed = output<void>();

  protected readonly money = formatCents;
  protected readonly threshold = DIFFERENCE_NOTE_THRESHOLD_CENTS;

  /** Each close opened starts from what it says. */
  protected readonly counts = linkedSignal<CountState>(() =>
    countStateOf(this.close()?.counts ?? []),
  );
  /** A close counted as a total (no notes or coins, something counted) opens as one. */
  protected readonly total = linkedSignal<number | null>(() => {
    const close = this.close();
    return close && !close.counts.length && close.countedCents > 0 ? close.countedCents : null;
  });
  protected readonly opening = linkedSignal(() => this.close()?.openingCents ?? 0);
  /** What the close before it left: the float unless it was set to something else. */
  protected readonly carried = computed(() => {
    const close = this.close();
    // The first close has no previous one to go back to.
    return close && close.since !== null ? (close.carriedCents ?? close.openingCents) : null;
  });
  /** What the drawer should have held with the float as it is now. */
  protected readonly expected = computed(() => {
    const close = this.close();
    return close ? close.expectedCents - close.openingCents + this.opening() : 0;
  });
  protected readonly keptText = linkedSignal(() => centsToField(this.close()?.keptCents ?? 0));
  protected readonly note = linkedSignal(() => this.close()?.note ?? '');
  protected readonly reason = linkedSignal({ source: this.close, computation: () => '' });

  protected readonly counted = computed(() => countedOf(this.counts(), this.total()));
  private readonly kept = computed(() => {
    const cents = eurosToCents(this.keptText() || '0');
    return cents !== null && cents >= 0 ? cents : null;
  });
  /** The arithmetic of the close with the new count: the same rules as closing. */
  protected readonly figures = computed(() =>
    closeFigures({
      expectedCents: this.expected(),
      countedCents: this.counted(),
      keptCents: this.kept() ?? 0,
      deferredCents: this.close()?.deferredCents ?? 0,
    }),
  );
  protected readonly keptValid = computed(() => this.kept() !== null && this.figures().keptValid);
  protected readonly canSave = computed(
    () =>
      !this.busy() &&
      !!this.close() &&
      this.keptValid() &&
      this.figures().deferredCovered &&
      (!this.figures().noteNeeded || !!this.note().trim()),
  );

  protected confirm(): void {
    const kept = this.kept();
    if (!this.canSave() || kept === null) return;
    const note = this.note().trim();
    const reason = this.reason().trim();
    const opening = this.opening();
    this.confirmed.emit({
      ...countBody(this.counts(), this.total()),
      keptCents: kept,
      ...(opening !== this.close()!.openingCents && { openingCents: opening }),
      ...(note && { note }),
      ...(reason && { reason }),
    });
  }
}
