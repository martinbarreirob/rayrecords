import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  CASH_MOVEMENT_REASONS,
  CASH_MOVEMENT_REASON_LABELS,
  CASH_MOVEMENT_TYPE_LABELS,
  MAX_CASH_MOVEMENT_CENTS,
  type CashMovement,
  type CashMovementReason,
  type CashMovementType,
} from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { eurosToCents, formatCents, formatSignedCents } from '../../../core/format';
import { Icon } from '../../../core/ui/icon';
import { NumericInput } from '../../../core/ui/numeric-input';
import { NoticeService } from '../../../core/ui/notice.service';
import { closeTime } from './cash-logic';

/**
 * «Entradas y salidas»: cash taken out of the drawer (a supplier, the post) or put in (change from
 * the bank) since the last close. They change what the drawer should hold; a movement can be
 * removed until the till is closed.
 */
@Component({
  selector: 'app-cash-movements-dialog',
  imports: [DialogModule, FormsModule, SelectModule, Icon, NumericInput],
  styleUrl: './cash-dialogs.scss',
  template: `
    <p-dialog
      header="Entradas y salidas"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: 'min(620px, 96vw)' }"
      [breakpoints]="{ '767px': '100vw' }"
    >
      @if (movements().length) {
        <ul class="moves" aria-label="Movimientos desde el último cierre">
          @for (move of movements(); track move.id) {
            <li>
              <span class="muted">{{ time(move.createdAt) }}</span>
              <span>
                {{ reasonLabels[move.reason] }}
                @if (move.note) {
                  <small class="note">{{ move.note }}</small>
                }
              </span>
              <span class="amt" [class.in]="move.type === 'in'">
                {{ signed(move.type === 'in' ? move.amountCents : -move.amountCents) }}
              </span>
              <button
                type="button"
                class="btn ghost icon sm"
                [attr.aria-label]="
                  'Quitar ' + reasonLabels[move.reason] + ' de ' + money(move.amountCents)
                "
                [disabled]="busy()"
                (click)="remove(move)"
              >
                <app-icon name="x" />
              </button>
            </li>
          }
        </ul>
      } @else if (!loading()) {
        <p class="empty none">Ningún movimiento desde el último cierre.</p>
      }

      <form class="add" (submit)="$event.preventDefault(); add()">
        <div class="segmented" role="group" aria-label="Tipo de movimiento">
          @for (option of types; track option) {
            <button
              type="button"
              [attr.aria-pressed]="type() === option"
              (click)="type.set(option)"
            >
              {{ typeLabels[option] }}
            </button>
          }
        </div>
        <div class="field">
          <span id="cash-move-reason">Motivo</span>
          <p-select
            [options]="reasons"
            optionLabel="label"
            optionValue="id"
            [ngModel]="reason()"
            (ngModelChange)="reason.set($event)"
            [ngModelOptions]="{ standalone: true }"
            ariaLabelledBy="cash-move-reason"
            appendTo="body"
            styleClass="w-full"
          />
        </div>
        <label class="field">
          <span>Importe</span>
          <input
            class="input amount"
            appNumeric="decimal"
            inputmode="decimal"
            autocomplete="off"
            placeholder="0,00"
            name="amount"
            [attr.aria-invalid]="invalid() || null"
            [ngModel]="amountText()"
            (ngModelChange)="amountText.set($event); invalid.set(false)"
          />
        </label>
        <button type="submit" class="btn" [disabled]="busy()">Añadir</button>
        @if (error(); as message) {
          <p class="alert" role="alert">{{ message }}</p>
        }
        <p class="hint">
          Cada movimiento cambia el efectivo que debería haber en caja y sale en el Z.
        </p>
      </form>

      <ng-template #footer>
        <button type="button" class="btn primary" (click)="closed.emit()">Hecho</button>
      </ng-template>
    </p-dialog>
  `,
})
export class CashMovementsDialog {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);

  readonly open = input(false);
  /** A movement was added or removed: what the drawer should hold has changed. */
  readonly changed = output<CashMovement[]>();
  readonly closed = output<void>();

  protected readonly money = formatCents;
  protected readonly signed = formatSignedCents;
  protected readonly time = closeTime;
  /** «Salida» first: taking cash out is the usual one. */
  protected readonly types: readonly CashMovementType[] = ['out', 'in'];
  protected readonly typeLabels = CASH_MOVEMENT_TYPE_LABELS;
  protected readonly reasonLabels = CASH_MOVEMENT_REASON_LABELS;
  protected readonly reasons = CASH_MOVEMENT_REASONS.map((id) => ({
    id,
    label: CASH_MOVEMENT_REASON_LABELS[id],
  }));

  protected readonly movements = signal<CashMovement[]>([]);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly type = signal<CashMovementType>('out');
  protected readonly reason = signal<CashMovementReason>('supplier');
  protected readonly amountText = signal('');
  protected readonly invalid = signal(false);

  constructor() {
    // Every time it opens it asks for the open movements again and starts with an empty amount.
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.amountText.set('');
        this.invalid.set(false);
        this.error.set('');
        this.load();
      });
    });
  }

  protected add(): void {
    const cents = eurosToCents(this.amountText());
    if (cents === null || cents <= 0 || cents > MAX_CASH_MOVEMENT_CENTS) {
      this.invalid.set(true);
      return;
    }
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.api
      .createCashMovement({ type: this.type(), reason: this.reason(), amountCents: cents })
      .subscribe({
        next: (movement) => {
          this.busy.set(false);
          this.amountText.set('');
          this.movements.update((list) => [...list, movement]);
          this.notices.done(
            `${this.typeLabels[movement.type]} de ${this.money(movement.amountCents)} registrada.`,
          );
          this.changed.emit(this.movements());
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.error.set(apiErrorMessage(error));
        },
      });
  }

  protected remove(movement: CashMovement): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.api.deleteCashMovement(movement.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.movements.update((list) => list.filter((m) => m.id !== movement.id));
        this.notices.done(
          `${this.typeLabels[movement.type]} de ${this.money(movement.amountCents)} quitada.`,
        );
        this.changed.emit(this.movements());
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.error.set(apiErrorMessage(error));
      },
    });
  }

  private load(): void {
    this.loading.set(true);
    this.api.cashMovements().subscribe({
      next: (movements) => {
        this.loading.set(false);
        this.movements.set(movements);
      },
      error: (error: unknown) => {
        this.loading.set(false);
        this.error.set(apiErrorMessage(error));
      },
    });
  }
}
