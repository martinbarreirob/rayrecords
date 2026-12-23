import { Component, computed, input } from '@angular/core';
import { salesCents, type CashTotals } from '@rayrecords/shared';
import { formatCents } from '../../../core/format';
import { Icon } from '../../../core/ui/icon';

/**
 * What a period sold, as «Ventas de hoy» and the detail of a close show it alike: cash, card,
 * vouchers and the total two by two, and under them, apart, what compensation vouchers paid (it is
 * not a sale) when there was some.
 */
@Component({
  selector: 'app-cash-sales-figures',
  imports: [Icon],
  styles: `
    @use '../../../core/ui/breakpoints' as bp;

    :host {
      display: grid;
      gap: var(--space-3);
      min-width: 0;
    }

    .stat-strip {
      background: var(--surface);

      dt {
        display: flex;
        align-items: center;
        gap: 6px;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }

      dd {
        white-space: nowrap;
      }
    }

    .aside {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--space-3);
      margin: 0;
      padding: 0 var(--space-4);
      color: var(--muted);
      font-size: var(--text-sm);

      dt {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }

      dd {
        margin: 0;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
    }

    /* A phone: the four figures stay two by two, with slimmer cells so the amounts fit. */
    @include bp.below(tablet) {
      .stat-strip > div {
        padding: var(--space-2) var(--space-3);
      }

      .aside {
        padding: 0 var(--space-3);
      }
    }
  `,
  template: `
    @let t = totals();
    <dl class="stat-strip grid">
      <div>
        <dt><app-icon name="cash" />Efectivo</dt>
        <dd>{{ money(t.cashCents) }}</dd>
      </div>
      <div>
        <dt><app-icon name="credit-card" />Tarjeta</dt>
        <dd>{{ money(t.cardCents) }}</dd>
      </div>
      <div>
        <dt><app-icon name="gift" />Vales y regalo</dt>
        <dd>{{ money(t.voucherPaidCents) }}</dd>
      </div>
      <div class="total">
        <dt>Total ventas</dt>
        <dd>{{ money(sold()) }}</dd>
      </div>
    </dl>
    @if (t.giftVouchersCents) {
      <dl
        class="aside"
        title="Ya está cobrado, en el efectivo o la tarjeta, pero no es venta hasta que se gasta"
      >
        <dt><app-icon name="gift" />Cheques regalo vendidos (se restan de las ventas)</dt>
        <dd>−{{ money(t.giftVouchersCents) }}</dd>
      </dl>
    }
    @if (t.compensationCents) {
      <dl class="aside" title="Pagado con vales de compensación: no es venta">
        <dt><app-icon name="gift" />Compensaciones (no son ventas)</dt>
        <dd>{{ money(t.compensationCents) }}</dd>
      </dl>
    }
  `,
})
export class CashSalesFigures {
  readonly totals = input.required<CashTotals>();

  protected readonly money = formatCents;
  protected readonly sold = computed(() => salesCents(this.totals()));
}
