import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  DEFAULT_TIME_ZONE,
  normalizeCode,
  voucherHasCredit,
  voucherState,
  type PaymentMethod,
  type Voucher,
} from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { formatCents } from '../../../core/format';
import { voucherCorrection } from './tickets-logic';

const DAY = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: DEFAULT_TIME_ZONE,
});

/** What «Aplicar vale» sends: the voucher's code and whether the cashier took it past its date. */
export interface VoucherToApply {
  code: string;
  acceptExpired: boolean;
}

/**
 * «Aplicar vale»: a voucher the customer had and was not used at the till pays part of a ticket
 * already charged. The code is looked up first, so the cashier sees its balance, what it pays and
 * how much to give back (in cash, or to the card) before applying it. The ticket keeps its number
 * and its lines: only how it was paid changes. It only collects the voucher: the host saves and
 * reports back through `saving` and `error`.
 */
@Component({
  selector: 'app-ticket-voucher-dialog',
  imports: [DialogModule, FormsModule],
  styles: `
    .hint {
      margin: 0 0 var(--space-2);
      color: var(--muted);
      font-size: var(--text-sm);
    }

    form {
      display: flex;
      gap: var(--space-2);
    }

    form .input {
      flex: 1;
      min-width: 0;
    }

    .alert {
      margin: var(--space-3) 0 0;
    }

    .preview {
      display: grid;
      gap: var(--space-2);
      margin-top: var(--space-4);
      padding: var(--space-3) var(--space-4);
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
      background: var(--surface-2);
      font-size: var(--text-sm);
    }

    .preview h3 {
      display: flex;
      justify-content: space-between;
      gap: var(--space-2);
      margin: 0;
      font-size: var(--text-base);
    }

    dl {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: var(--space-1) var(--space-4);
      margin: 0;
    }

    dt {
      color: var(--muted);
    }

    dd {
      margin: 0;
      text-align: right;
    }

    .give-back {
      margin: var(--space-3) 0 0;
      font-size: var(--text-base);
      font-weight: 600;
    }

    .foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: var(--space-2);
      width: 100%;
    }

    .foot .alert {
      flex: 1 1 100%;
      margin: 0;
    }

    @media (width <= 767px) {
      .input {
        min-height: var(--touch-target);
        font-size: max(16px, var(--text-base));
      }

      .foot .btn {
        min-height: var(--touch-target);
      }
    }
  `,
  template: `
    <p-dialog
      header="Aplicar vale"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      (onShow)="focusCode()"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: 'min(480px, 94vw)' }"
      [breakpoints]="{ '767px': '100vw' }"
    >
      <p class="hint">
        Un vale que el cliente traía y no se aplicó al cobrar. El ticket no cambia: el vale paga
        parte de lo cobrado y esa parte se le devuelve.
      </p>
      <form novalidate (submit)="search($event)">
        <input
          id="ticket-voucher-code"
          class="input"
          name="code"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          aria-label="Código del vale"
          placeholder="VL-7Q3K2M"
          [ngModel]="query()"
          (ngModelChange)="query.set($event ?? '')"
        />
        <button type="submit" class="btn" [disabled]="searching() || !query().trim()">
          {{ searching() ? 'Buscando…' : 'Buscar' }}
        </button>
      </form>

      @if (lookupError(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }

      @if (found(); as voucher) {
        <section class="preview" aria-label="Vale encontrado">
          <h3>
            <span>Vale {{ voucher.code }}</span>
            <span class="num">{{ money(voucher.balanceCents) }}</span>
          </h3>
          <dl>
            <dt>Saldo</dt>
            <dd class="num">{{ money(voucher.balanceCents) }}</dd>
            <dt>{{ status() === 'expired' ? 'Caducó el' : 'Caduca el' }}</dt>
            <dd>{{ voucher.expiresAt ? day(voucher.expiresAt) : 'Sin caducidad' }}</dd>
            <dt>Paga de este ticket</dt>
            <dd class="num">{{ money(correction()?.paysCents ?? 0) }}</dd>
          </dl>
        </section>
        @switch (status()) {
          @case ('voided') {
            <p class="alert" role="status">Este vale está anulado: no se puede usar.</p>
          }
          @case ('spent') {
            <p class="alert" role="status">Este vale ya está gastado: no se puede usar.</p>
          }
          @case ('expired') {
            <p class="alert warning" role="status">
              Este vale está caducado. Puedes aceptarlo si es un caso especial.
            </p>
          }
        }
        @if (payable() && correction(); as fix) {
          <p class="give-back" role="status">{{ fix.message }}</p>
        }
      }

      <ng-template #footer>
        <div class="foot">
          @if (error(); as text) {
            <p class="alert" role="alert">{{ text }}</p>
          }
          <button type="button" class="btn" (click)="closed.emit()">Cancelar</button>
          <button
            type="button"
            class="btn primary"
            [disabled]="!usable() || saving()"
            (click)="apply()"
          >
            {{
              saving()
                ? 'Aplicando…'
                : status() === 'expired'
                  ? 'Aplicar vale caducado'
                  : 'Aplicar vale'
            }}
          </button>
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class TicketVoucherDialog {
  private readonly api = inject(ApiClient);

  readonly open = input(false);
  /** What the ticket's customer paid in the till: what the voucher can pay at most. */
  readonly dueCents = input.required<number>();
  /** How they paid it: how the money goes back. */
  readonly method = input.required<PaymentMethod>();
  /** The host is applying it: the button waits. */
  readonly saving = input(false);
  /** What went wrong when the host applied it. */
  readonly error = input('');

  readonly applied = output<VoucherToApply>();
  readonly closed = output<void>();

  protected readonly money = formatCents;
  protected readonly query = signal('');
  protected readonly searching = signal(false);
  protected readonly lookupError = signal('');
  protected readonly found = signal<Voucher | null>(null);

  protected readonly status = computed(() => {
    const voucher = this.found();
    return voucher ? voucherState(voucher, Date.now()) : null;
  });
  protected readonly correction = computed(() => {
    const voucher = this.found();
    return voucher ? voucherCorrection(this.dueCents(), voucher.balanceCents, this.method()) : null;
  });
  protected readonly payable = computed(() => voucherHasCredit(this.status()));
  protected readonly usable = computed(
    () => this.payable() && (this.correction()?.paysCents ?? 0) > 0,
  );

  constructor() {
    // Every opening starts clean.
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.query.set('');
        this.lookupError.set('');
        this.found.set(null);
      });
    });
  }

  protected focusCode(): void {
    document.getElementById('ticket-voucher-code')?.focus();
  }

  protected day(iso: string): string {
    return DAY.format(new Date(iso));
  }

  protected search(event: Event): void {
    event.preventDefault();
    const text = this.query().trim();
    if (!text || this.searching()) return;
    this.lookupError.set('');
    this.found.set(null);
    this.searching.set(true);
    this.api.voucher(normalizeCode(text, 'VL')).subscribe({
      next: (voucher) => {
        this.searching.set(false);
        this.found.set(voucher);
      },
      error: (error: unknown) => {
        this.searching.set(false);
        this.lookupError.set(apiErrorMessage(error));
      },
    });
  }

  protected apply(): void {
    const voucher = this.found();
    if (!voucher || !this.usable() || this.saving()) return;
    this.applied.emit({ code: voucher.code, acceptExpired: this.status() === 'expired' });
  }
}
