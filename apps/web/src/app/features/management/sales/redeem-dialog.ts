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
  ticketNumberLabel,
  unitsLeft,
  voucherHasCredit,
  voucherState,
  type Ticket,
  type Voucher,
} from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { BusinessStore } from '../../../core/business/business.store';
import { formatCents } from '../../../core/format';
import {
  isPastPeriod,
  parseRedeemCode,
  ticketAgeDays,
  type AppliedVoucher,
} from './exchange-logic';

const DAY = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: DEFAULT_TIME_ZONE,
});

/** What the code found: a ticket (by its number or its gift code) or a voucher. */
type Found = { kind: 'ticket'; ticket: Ticket } | { kind: 'voucher'; voucher: Voucher };

/**
 * «Canjear ticket o vale»: one box for whatever the customer brings. The whole code is typed (a
 * ticket number, `RG-XXXXXX` or `VL-XXXXXX`) and Buscar shows it read-only, so the cashier checks
 * it is the right one before loading it into the cart. A spent or voided voucher cannot be used; a late
 * ticket or an expired voucher only warns, the cashier decides.
 */
@Component({
  selector: 'app-redeem-dialog',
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

    .choices {
      display: grid;
      gap: var(--space-2);

      .btn {
        justify-content: space-between;
      }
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

    table {
      width: 100%;
      border-collapse: collapse;
    }

    td {
      padding: var(--space-1) 0;
      border-top: 1px solid var(--line);
      vertical-align: top;
    }

    td:last-child {
      padding-left: var(--space-3);
      text-align: right;
      white-space: nowrap;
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

    .foot {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-2);
      width: 100%;
    }
  `,
  template: `
    <p-dialog
      header="Canjear ticket o vale"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      (onShow)="focusCode()"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: 'min(520px, 94vw)' }"
      [breakpoints]="{ '767px': '100vw' }"
    >
      <p class="hint">
        Número de ticket, código del ticket regalo (RG-XXXXXX) o del vale (VL-XXXXXX), completo.
      </p>
      <form novalidate (submit)="search($event)">
        <input
          id="redeem-code"
          class="input"
          name="code"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          aria-label="Número de ticket o código"
          placeholder="142, RG-K3Q9XA o VL-7Q3K2M"
          [ngModel]="query()"
          (ngModelChange)="query.set($event)"
        />
        <button type="submit" class="btn primary" [disabled]="searching()">
          {{ searching() ? 'Buscando…' : 'Buscar' }}
        </button>
      </form>

      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }

      @if (choices().length) {
        <p class="hint">Hay un ticket con ese número en cada año. ¿Cuál es?</p>
        <div class="choices">
          @for (ticket of choices(); track ticket.id) {
            <button type="button" class="btn" (click)="choose(ticket)">
              <strong>{{ numberLabel(ticket.number) }}</strong>
              <span class="muted num"
                >{{ day(ticket.createdAt) }} · {{ money(ticket.totalCents) }}</span
              >
            </button>
          }
        </div>
      }

      @if (found(); as result) {
        @if (result.kind === 'ticket') {
          @let ticket = result.ticket;
          <section class="preview" aria-label="Ticket encontrado">
            <h3>
              <span>Ticket n.º {{ numberLabel(ticket.number) }}</span>
              <span class="muted num">{{ day(ticket.createdAt) }}</span>
            </h3>
            @if (ticket.giftCode) {
              <span class="muted">Ticket regalo {{ ticket.giftCode }}</span>
            }
            <table>
              <tbody>
                @for (line of ticket.lines; track line.productId) {
                  @let left = unitsLeft(line);
                  <tr>
                    <td>
                      {{ line.quantity }} × {{ line.name }}
                      @if (left === 0) {
                        <span class="muted">(ya devuelto)</span>
                      } @else if (left < line.quantity) {
                        <span class="muted">(quedan {{ left }})</span>
                      }
                    </td>
                    <td class="num">{{ money(line.quantity * line.unitPriceCents) }}</td>
                  </tr>
                }
                <tr>
                  <td><strong>Total</strong></td>
                  <td class="num">
                    <strong>{{ money(ticket.totalCents) }}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
          @if (ticket.voidedAt) {
            <p class="alert" role="status">Este ticket está anulado: no admite cambios.</p>
          } @else if (nothingLeft()) {
            <p class="alert" role="status">Ya se devolvió todo lo de este ticket.</p>
          } @else if (late()) {
            <p class="alert warning" role="status">
              Fuera de plazo: han pasado {{ age() }} días y el plazo de cambio es de
              {{ periodDays() }}.
            </p>
          }
        } @else {
          @let voucher = result.voucher;
          <section class="preview" aria-label="Vale encontrado">
            <h3>
              <span>{{ voucher.gift ? 'Cheque regalo' : 'Vale' }} {{ voucher.code }}</span>
              <span class="num">{{ money(voucher.balanceCents) }}</span>
            </h3>
            <dl>
              <dt>Importe inicial</dt>
              <dd class="num">{{ money(voucher.amountCents) }}</dd>
              <dt>Saldo</dt>
              <dd class="num">{{ money(voucher.balanceCents) }}</dd>
              <dt>
                {{
                  !voucher.expiresAt
                    ? 'Caducidad'
                    : voucherStatus() === 'expired'
                      ? 'Caducó el'
                      : 'Caduca el'
                }}
              </dt>
              <dd>{{ voucher.expiresAt ? day(voucher.expiresAt) : 'Sin caducidad' }}</dd>
              @if (voucher.issuedBy; as issued) {
                <dt>Emitido en</dt>
                <dd>
                  {{ voucher.gift ? 'ticket' : 'cambio' }} n.º {{ numberLabel(issued.number) }}
                </dd>
              } @else {
                <dt>Origen</dt>
                <dd>
                  Compensación
                  @if (voucher.compensation?.reason; as reason) {
                    · {{ reason }}
                  }
                </dd>
              }
            </dl>
          </section>
          @switch (voucherStatus()) {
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
        }
      }

      <ng-template #footer>
        <div class="foot">
          <button type="button" class="btn" (click)="closed.emit()">Cancelar</button>
          <button type="button" class="btn primary" [disabled]="!usable()" (click)="load()">
            {{ loadLabel() }}
          </button>
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class RedeemDialog {
  private readonly api = inject(ApiClient);
  private readonly business = inject(BusinessStore);

  readonly open = input(false);
  /** A code to look up as soon as it opens (from Tickets, «Cambio o devolución»). */
  readonly lookup = input('');
  readonly ticketLoaded = output<Ticket>();
  readonly voucherLoaded = output<AppliedVoucher>();
  readonly closed = output<void>();

  protected readonly money = formatCents;
  protected readonly numberLabel = ticketNumberLabel;
  protected readonly unitsLeft = unitsLeft;
  protected readonly query = signal('');
  protected readonly searching = signal(false);
  protected readonly error = signal('');
  protected readonly found = signal<Found | null>(null);
  /** The tickets with the number typed, one of each year, while none is chosen. */
  protected readonly choices = signal<readonly Ticket[]>([]);

  protected readonly periodDays = computed(() => this.business.business().giftDays);
  private readonly ticket = computed(() => {
    const found = this.found();
    return found?.kind === 'ticket' ? found.ticket : null;
  });
  protected readonly age = computed(() => {
    const ticket = this.ticket();
    return ticket ? ticketAgeDays(ticket, Date.now()) : 0;
  });
  protected readonly late = computed(() => {
    const ticket = this.ticket();
    return !!ticket && isPastPeriod(ticket, this.periodDays(), Date.now());
  });
  protected readonly nothingLeft = computed(
    () => !!this.ticket()?.lines.every((line) => unitsLeft(line) === 0),
  );
  protected readonly voucherStatus = computed(() => {
    const found = this.found();
    return found?.kind === 'voucher' ? voucherState(found.voucher, Date.now()) : null;
  });
  protected readonly usable = computed(() => {
    const found = this.found();
    if (!found) return false;
    return found.kind === 'ticket'
      ? !found.ticket.voidedAt && !this.nothingLeft()
      : voucherHasCredit(this.voucherStatus());
  });
  protected readonly loadLabel = computed(() => {
    const found = this.found();
    if (found?.kind === 'voucher') {
      return this.voucherStatus() === 'expired' ? 'Usar vale caducado' : 'Usar vale';
    }
    return 'Cargar ticket';
  });

  constructor() {
    // Every opening starts clean: nothing of the last customer stays.
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.business.load();
        this.query.set(this.lookup());
        this.error.set('');
        this.found.set(null);
        this.choices.set([]);
        if (this.lookup()) this.find();
      });
    });
  }

  /** Once the window is on screen the box takes the typing, unless a code came with it. */
  protected focusCode(): void {
    if (!this.lookup()) document.getElementById('redeem-code')?.focus();
  }

  protected day(iso: string): string {
    return DAY.format(new Date(iso));
  }

  protected search(event: Event): void {
    event.preventDefault();
    this.find();
  }

  private find(): void {
    if (this.searching()) return;
    const code = parseRedeemCode(this.query());
    if (!code) {
      this.error.set(
        'Escribe el número del ticket o el código completo: RG-XXXXXX para un regalo, VL-XXXXXX para un vale.',
      );
      return;
    }
    this.error.set('');
    this.found.set(null);
    this.choices.set([]);
    this.searching.set(true);
    const fail = (error: unknown) => {
      this.searching.set(false);
      this.error.set(apiErrorMessage(error));
    };
    if (code.kind === 'voucher') {
      this.api.voucher(code.code).subscribe({
        next: (voucher) => {
          this.searching.set(false);
          this.found.set({ kind: 'voucher', voucher });
        },
        error: fail,
      });
      return;
    }
    const query = code.kind === 'ticket' ? { number: code.numbers } : { giftCode: code.giftCode };
    this.api.tickets({ ...query, limit: 100 }).subscribe({
      next: (tickets) => {
        this.searching.set(false);
        const [ticket] = tickets;
        if (tickets.length > 1) this.choices.set(tickets);
        else if (ticket) this.found.set({ kind: 'ticket', ticket });
        else this.error.set('No hay ningún ticket con ese número o código.');
      },
      error: fail,
    });
  }

  protected choose(ticket: Ticket): void {
    this.choices.set([]);
    this.found.set({ kind: 'ticket', ticket });
  }

  protected load(): void {
    const found = this.found();
    if (!found || !this.usable()) return;
    if (found.kind === 'ticket') {
      this.ticketLoaded.emit(found.ticket);
      return;
    }
    const { voucher } = found;
    this.voucherLoaded.emit({
      code: voucher.code,
      balanceCents: voucher.balanceCents,
      expiresAt: voucher.expiresAt,
      acceptExpired: this.voucherStatus() === 'expired',
    });
  }
}
