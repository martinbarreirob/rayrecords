import { Component, computed, input } from '@angular/core';
import type { CashClose } from '@rayrecords/shared';
import { formatCents, formatSignedCents } from '../../../core/format';
import { movementsNetCents } from './cash-logic';

/** What a period of the till adds up to: the open one (`CurrentCash`) or a close made. */
export type ExpectedCashFigures = Pick<
  CashClose,
  'openingCents' | 'carriedCents' | 'totals' | 'movements' | 'expectedCents' | 'deferredCents'
>;

/**
 * What the drawer should hold, and how: the float it started with (and what the previous close
 * left, when the float was set to something else), the cash of the sales, what was
 * put in or taken out by hand (when there was some), the cash of the tickets left for the next
 * close (when there were some) and the sum. The card of the open till and a close's detail show it
 * alike.
 */
@Component({
  selector: 'app-cash-expected-sums',
  styles: `
    :host {
      display: block;
    }

    .carried {
      color: var(--muted);
      font-size: var(--text-sm);
    }
  `,
  template: `
    @let f = figures();
    <dl class="sum-list" [attr.aria-label]="label()">
      <div>
        <dt title="Lo que había en la caja al empezar">Fondo inicial</dt>
        <dd>{{ money(f.openingCents) }}</dd>
      </div>
      @if (carried(); as carried) {
        <div class="carried">
          <dt>Cambiado: el cierre anterior dejó</dt>
          <dd>{{ money(carried.cents) }}</dd>
        </div>
      }
      <div>
        <dt>Efectivo de ventas</dt>
        <dd>{{ money(f.totals.cashCents) }}</dd>
      </div>
      @if (f.movements.count) {
        <div>
          <dt>Entradas y salidas</dt>
          <dd>{{ signed(net()) }}</dd>
        </div>
      }
      @if (f.deferredCents) {
        <div>
          <dt>Tickets al siguiente cierre</dt>
          <dd>{{ signed(f.deferredCents) }}</dd>
        </div>
      }
      <div class="sum">
        <dt>Debería haber en caja</dt>
        <dd>{{ money(f.expectedCents) }}</dd>
      </div>
    </dl>
  `,
})
export class CashExpectedSums {
  readonly figures = input.required<ExpectedCashFigures>();
  /** The name the list is read aloud with, if any. */
  readonly label = input<string | null>(null);
  /** The first close: no previous one left anything to compare the float with. */
  readonly first = input(false);

  protected readonly money = formatCents;
  protected readonly signed = formatSignedCents;
  protected readonly net = computed(() => movementsNetCents(this.figures().movements));
  /** What the previous close left, when the float is not that. */
  protected readonly carried = computed(() => {
    const { carriedCents, openingCents } = this.figures();
    return !this.first() && carriedCents !== undefined && carriedCents !== openingCents
      ? { cents: carriedCents }
      : null;
  });
}
