import {
  Component,
  ElementRef,
  computed,
  effect,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { cashSuggestions, changeCents, type PaymentMethod } from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { centsToField, eurosToCents, formatCents } from '../../../core/format';
import { readStored, writeStored } from '../../../core/storage';
import { Icon } from '../../../core/ui/icon';
import { NumericInput } from '../../../core/ui/numeric-input';

/** The browser remembers whether the cashier works the change out: it is how they work. */
const CHANGE_KEY = 'rayrecords.cashChange';

/** What the cashier chose: how the customer paid and, in cash with the change, what they gave. */
export interface PaymentChoice {
  method: PaymentMethod;
  givenCents?: number;
}

/**
 * «Cobrar» (or «Devolver», for a rectifying invoice that gives money back): what is due, in large,
 * over two large buttons, Efectivo and Tarjeta. With «Calcular el cambio» on, cash asks for what the
 * customer hands over (typed, or one of the usual notes) and shows the change before it is taken;
 * the ticket prints it.
 */
@Component({
  selector: 'app-payment-dialog',
  imports: [DialogModule, FormsModule, Icon, NumericInput],
  styles: `
    @use '../../../core/ui/breakpoints' as bp;
    @use '../../../core/ui/surface';

    .refund-hint {
      margin-bottom: var(--space-3);
      color: var(--muted);
      text-align: center;
    }

    .due {
      display: grid;
      justify-items: center;
      gap: var(--space-1);
      margin-bottom: var(--space-5);
      color: var(--muted);

      strong {
        color: var(--text);
        font-size: var(--text-3xl);
        font-weight: 700;
        letter-spacing: -0.02em;
        line-height: 1.18;
      }
    }

    .change-switch {
      @include surface.inset(var(--space-3) var(--space-4));

      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      margin-bottom: var(--space-3);
      cursor: pointer;
    }

    .cash-box {
      display: grid;
      gap: var(--space-3);
      margin-bottom: var(--space-4);
    }

    .given {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: end;
      gap: var(--space-4);
    }

    .given input {
      min-height: var(--control-height-lg);
      font-size: var(--text-xl);
      font-weight: 600;
    }

    .change {
      display: grid;
      justify-items: end;
      gap: 6px;
      color: var(--muted);
      font-size: var(--text-sm);
      line-height: 18px;

      strong {
        color: var(--text);
        font-size: var(--text-2xl);
        font-weight: 700;
        letter-spacing: -0.02em;
        line-height: var(--control-height-lg);
      }

      &.short strong {
        color: var(--warning);
      }
    }

    /* The two ways to pay: large, side by side, neither ahead of the other. */
    .methods {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-3);
    }

    .method {
      display: grid;
      justify-items: center;
      align-content: center;
      gap: var(--space-2);
      min-height: 136px;
      padding: var(--space-4);
      border: 0;
      border-radius: var(--radius-lg);
      background: var(--control);
      color: var(--text);
      font-size: var(--text-lg);
      font-weight: 600;
      cursor: pointer;
      transition: background-color var(--motion-fast);

      app-icon {
        font-size: 36px;
      }

      small {
        color: var(--muted);
        font-size: var(--text-sm);
        font-weight: 400;
      }

      &:hover:not(:disabled) {
        background: var(--control-hover);
      }

      &:active:not(:disabled) {
        background: var(--control-press);
      }

      &:disabled {
        opacity: 0.4;
        cursor: not-allowed;
      }
    }

    @include bp.below(tablet) {
      .method {
        min-height: 120px;
      }
    }
  `,
  template: `
    <p-dialog
      [header]="refund() ? 'Devolver' : 'Cobrar'"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      [modal]="true"
      [draggable]="false"
      [closable]="!busy()"
      [closeOnEscape]="!busy()"
      [style]="{ width: 'min(560px, 96vw)' }"
      [breakpoints]="{ '767px': '100vw' }"
    >
      <p class="due">
        <span>{{ refund() ? 'A devolver' : 'A cobrar' }}</span>
        <strong class="num">{{ money(dueCents()) }}</strong>
      </p>

      @if (refund()) {
        <p class="refund-hint">¿Cómo se le devuelve al cliente?</p>
      } @else {
        <label class="change-switch">
          <span>Calcular el cambio en efectivo</span>
          <input
            type="checkbox"
            role="switch"
            [checked]="changeOn()"
            (change)="setChangeOn($any($event.target).checked)"
          />
        </label>

        @if (changeOn()) {
          <div class="cash-box">
            <div class="given">
              <label class="field">
                <span>Entregado</span>
                <input
                  #givenInput
                  class="input num"
                  appNumeric="decimal"
                  inputmode="decimal"
                  autocomplete="off"
                  placeholder="0,00"
                  [ngModel]="givenText()"
                  (ngModelChange)="givenText.set($event)"
                  (keydown.enter)="payCash()"
                />
              </label>
              <p class="change" [class.short]="shortCents() > 0" aria-live="polite">
                @if (shortCents() > 0) {
                  <span>Falta</span>
                  <strong class="num">{{ money(shortCents()) }}</strong>
                } @else {
                  <span>Cambio</span>
                  <strong class="num">{{ money(change()) }}</strong>
                }
              </p>
            </div>
            <div class="row chips" role="group" aria-label="Importes habituales">
              @for (cents of suggestions(); track cents) {
                <button
                  type="button"
                  class="btn sm"
                  [attr.aria-pressed]="givenCents() === cents"
                  (click)="pick(cents)"
                >
                  {{ $first ? 'Exacto · ' : '' }}{{ money(cents) }}
                </button>
              }
            </div>
          </div>
        }
      }

      <div class="methods">
        <button
          type="button"
          class="method"
          [disabled]="busy() || (!refund() && changeOn() && !cashReady())"
          (click)="payCash()"
        >
          <app-icon name="cash" />
          Efectivo
          @if (!refund() && changeOn() && cashReady()) {
            <small class="num">Cambio {{ money(change()) }}</small>
          }
        </button>
        <button
          type="button"
          class="method"
          [disabled]="busy()"
          (click)="paid.emit({ method: 'card' })"
        >
          <app-icon name="credit-card" />
          Tarjeta
        </button>
      </div>
    </p-dialog>
  `,
})
export class PaymentDialog {
  readonly open = input(false);
  /** What the till takes: the total minus any voucher. */
  readonly dueCents = input(0);
  /**
   * A rectifying invoice that gives money back: `dueCents` is what goes back, and the dialog only
   * asks how (no change to work out).
   */
  readonly refund = input(false);
  /** The ticket is being made: the buttons wait. */
  readonly busy = input(false);
  readonly paid = output<PaymentChoice>();
  readonly closed = output<void>();

  protected readonly money = formatCents;
  protected readonly changeOn = signal(readStored(CHANGE_KEY) === 'on');
  protected readonly givenText = signal('');
  private readonly givenInput = viewChild<ElementRef<HTMLInputElement>>('givenInput');

  protected readonly givenCents = computed(() => eurosToCents(this.givenText()));
  protected readonly suggestions = computed(() => cashSuggestions(this.dueCents()));
  protected readonly cashReady = computed(() => {
    const given = this.givenCents();
    return given !== null && given >= this.dueCents();
  });
  protected readonly change = computed(() => changeCents(this.givenCents() ?? 0, this.dueCents()));
  /** What is still missing from what was handed over; 0 once it covers what is due. */
  protected readonly shortCents = computed(() => {
    const given = this.givenCents();
    return given === null ? 0 : Math.max(0, this.dueCents() - given);
  });

  constructor() {
    // Every time it opens it starts empty, with the focus on the amount when the change is on.
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.givenText.set('');
        if (this.changeOn() && !this.refund()) this.focusGiven();
      });
    });
  }

  protected setChangeOn(on: boolean): void {
    this.changeOn.set(on);
    writeStored(CHANGE_KEY, on ? 'on' : 'off');
    if (on) this.focusGiven();
  }

  protected pick(cents: number): void {
    this.givenText.set(centsToField(cents));
  }

  protected payCash(): void {
    if (this.busy()) return;
    if (this.refund() || !this.changeOn()) {
      this.paid.emit({ method: 'cash' });
      return;
    }
    const given = this.givenCents();
    if (given === null || given < this.dueCents()) return;
    this.paid.emit({ method: 'cash', givenCents: given });
  }

  private focusGiven(): void {
    setTimeout(() => this.givenInput()?.nativeElement.focus());
  }
}
