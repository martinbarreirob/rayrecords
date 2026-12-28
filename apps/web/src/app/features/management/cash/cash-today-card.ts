import { Component, computed, input, output } from '@angular/core';
import type { CurrentCash } from '@rayrecords/shared';
import { formatCents } from '../../../core/format';
import { Icon } from '../../../core/ui/icon';
import { CashExpectedSums } from './cash-expected-sums';
import { sinceLine, ticketsRangeLine } from './cash-logic';
import { CashSalesFigures } from './cash-sales-figures';

/**
 * «Ventas de hoy»: what the till holds since the last close. Its head says which tickets and since
 * when; under it, the four figures in one box (cash, card, vouchers and the total), what
 * compensation vouchers paid when there was some (apart: not a sale), what the drawer
 * should hold, and the button that closes the till. It only shows what it is given and says when
 * the close is asked for, so its layout can be swapped without touching the page.
 */
@Component({
  selector: 'app-cash-today-card',
  imports: [Icon, CashSalesFigures, CashExpectedSums],
  styles: `
    @use '../../../core/ui/surface';

    :host {
      display: block;
      min-width: 0;
    }

    /* Tight, so that its blocks sit close to its edges and follow its corners. */
    .today {
      @include surface.card(var(--space-3));

      display: grid;
      gap: var(--space-3);
    }

    .head {
      padding: var(--space-2) var(--space-2) 0;
      color: var(--muted);
      font-size: var(--text-sm);

      h2 {
        margin-bottom: var(--space-1);
        color: var(--text);
        font-size: var(--text-xl);
        font-weight: 700;
        letter-spacing: -0.02em;
      }
    }

    .actions {
      display: grid;
      gap: var(--space-2);
    }

    .skel {
      display: grid;
      gap: var(--space-2);
      padding: var(--space-2);
    }
  `,
  template: `
    <section class="today" aria-labelledby="today-title" [attr.aria-busy]="loading()">
      <header class="head">
        <h2 id="today-title">
          {{
            cash()?.reopened
              ? 'Cierre n.º ' + cash()!.reopened!.number + ' reabierto'
              : 'Ventas de hoy'
          }}
        </h2>
        @if (cash(); as c) {
          @if (c.totals.tickets) {
            <p>{{ ticketsLine() }}</p>
          }
          <p>{{ sinceLine() }}</p>
        }
      </header>

      @if (cash(); as c) {
        @if (open()) {
          <app-cash-sales-figures [totals]="c.totals" />

          <app-cash-expected-sums [figures]="c" [first]="!c.lastClose" />

          <div class="actions">
            <button
              type="button"
              class="btn primary lg"
              [disabled]="busy()"
              (click)="closeRequested.emit()"
            >
              <app-icon name="lock" />
              {{ c.reopened ? 'Volver a cerrar' : 'Cerrar caja' }}
            </button>
            @if (c.reopened) {
              <button
                type="button"
                class="btn lg"
                [disabled]="busy()"
                (click)="undoReopenRequested.emit()"
              >
                Deshacer reapertura
              </button>
            }
          </div>
        } @else {
          <p class="empty">
            Ningún ticket desde el último cierre. En caja quedan
            {{ money(c.openingCents) }} de fondo.
          </p>
        }
      } @else if (loading()) {
        <p class="sr-only" role="status">Cargando la caja…</p>
        <div class="skel" aria-hidden="true">
          @for (width of [60, 90, 75]; track $index) {
            <span class="skeleton line" [style.width.%]="width"></span>
          }
        </div>
      }
    </section>
  `,
})
export class CashTodayCard {
  readonly cash = input<CurrentCash | null>(null);
  readonly loading = input(false);
  /** A close is on its way: the button waits. */
  readonly busy = input(false);
  readonly closeRequested = output<void>();
  /** «Deshacer reapertura»: the reopened close is to go back to how it was. */
  readonly undoReopenRequested = output<void>();

  /** Something to close: a ticket or a movement since the last close. */
  protected readonly open = computed(() => {
    const cash = this.cash();
    return !!cash && (cash.totals.tickets > 0 || cash.movements.count > 0 || !!cash.reopened);
  });

  protected readonly money = formatCents;

  protected readonly ticketsLine = computed(() => {
    const totals = this.cash()?.totals;
    return totals ? ticketsRangeLine(totals) : '';
  });

  protected readonly sinceLine = computed(() => sinceLine(this.cash()?.lastClose ?? null));
}
