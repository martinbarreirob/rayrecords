import { Component, input } from '@angular/core';
import { documentNumberLabel, ticketAmountCents, type Ticket } from '@rayrecords/shared';
import { formatCents, formatSignedCents } from '../../../core/format';
import { formatTicketDate, voidSummary } from '../tickets/tickets-logic';
import { ticketPayLabel } from './cash-logic';

/**
 * A ticket in the lists of the till, in one line: number, date, how it was paid and its total. The
 * confirmation of a close lists the open tickets with it, and a close made its own. A rectifying
 * invoice shows «R-000003» and its difference with its sign (below zero, what was given back).
 */
@Component({
  selector: 'app-cash-ticket-cells',
  host: { '[class.out]': 'out()', '[class.hide-pay]': 'hidePayOnPhone()' },
  styles: `
    @use '../../../core/ui/breakpoints' as bp;

    :host {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto auto;
      align-items: center;
      gap: var(--space-3);
    }

    .num {
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .muted {
      color: var(--muted);
    }

    .when {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    .amount {
      font-weight: 500;
      text-align: right;
    }

    .when .badge {
      margin-left: var(--space-1);
    }

    /* Left out of the close, or voided after it: greyed, its total struck through. */
    :host(.out) .num {
      color: var(--muted);
    }

    :host(.out) .amount {
      text-decoration: line-through;
    }

    @include bp.below(tablet) {
      :host(.hide-pay) {
        grid-template-columns: auto minmax(0, 1fr) auto;

        .pay {
          display: none;
        }
      }
    }
  `,
  template: `
    @let t = ticket();
    <span class="num">{{ numberLabel(t) }}</span>
    <span class="muted when">
      {{ when(t.createdAt) }}
      @if (t.voidedAt) {
        <span class="badge danger" [title]="voided(t)">Anulado</span>
      }
    </span>
    <span class="muted pay">{{ payLabel(t) }}</span>
    <span class="num amount">{{ t.series ? signed(t.totalCents) : money(amount(t)) }}</span>
  `,
})
export class CashTicketCells {
  readonly ticket = input.required<Ticket>();
  /** With the gift vouchers it sold: what the customer took is worth that. */
  protected readonly amount = ticketAmountCents;
  /** Left out of the close, or voided after it. */
  readonly out = input(false);
  /** A phone leaves out how it was paid, for room. */
  readonly hidePayOnPhone = input(false);

  protected readonly money = formatCents;
  protected readonly signed = formatSignedCents;
  protected readonly numberLabel = documentNumberLabel;
  protected readonly when = (iso: string) => formatTicketDate(iso);
  protected readonly payLabel = ticketPayLabel;
  protected readonly voided = (ticket: Ticket) => voidSummary(ticket);
}
