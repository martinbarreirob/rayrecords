import {
  Component,
  ElementRef,
  Injectable,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { CashClose, Ticket } from '@rayrecords/shared';
import { AuthStore } from '../../../core/auth/auth.store';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { SortButton } from '../../../core/ui/data-table/sort-button';
import { createTable } from '../../../core/ui/data-table/table-model';
import { ScrollFade } from '../../../core/ui/scroll-fade';
import { CLOSE_TICKET_COLUMNS, TICKETS_LIMIT } from './cash-logic';
import { CashTicketCells } from './cash-ticket-cells';

/**
 * The tickets of each close already loaded, so opening its row again does not ask for them again.
 * Keyed by the close as the list holds it: a close reopened or closed again is a new object, so
 * its old tickets are left behind.
 */
@Injectable()
export class CloseTicketsCache {
  readonly loaded = new WeakMap<CashClose, Ticket[]>();
}

/** Widths of the ghost dates, in percent, so they do not look like a grid. */
const GHOSTS = [72, 54, 80, 62, 76, 48, 68, 58];
/** Tickets drawn while the detail unfolds: more than fit in the box, few enough not to stutter. */
const FIRST_TICKETS = 10;

/**
 * The tickets a close took in, under its row in the closes table: number, date, how it was paid
 * and its total, each one a link to it in Tickets, in the order its headers say. One voided after
 * the close is still listed, struck through and marked. They are loaded the first time the row opens:
 * until then the box is as tall as it will be, so nothing around it moves.
 */
@Component({
  selector: 'app-cash-close-tickets',
  imports: [RouterLink, SortButton, CashTicketCells, ScrollFade],
  styles: `
    @use '../../../core/ui/breakpoints' as bp;
    @use '../../../core/ui/skeleton';
    @use '../../../core/ui/surface';

    :host {
      display: block;
      --ticket-columns: 108px minmax(0, 1fr) minmax(0, 0.8fr) 88px;
      /* Low enough for the figures of the close to stay in sight over it. */
      --list-height: min(320px, 28dvh);
    }

    .head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--space-2);
      margin-bottom: var(--space-2);
      padding-inline: var(--space-2);
      font-weight: 600;

      a {
        font-size: var(--text-sm);
        font-weight: 400;
      }
    }

    .box {
      @include surface.inset(0);

      overflow: clip;
    }

    /* The headers, over the columns of the rows. */
    .cols {
      display: grid;
      grid-template-columns: var(--ticket-columns);
      align-items: center;
      gap: var(--space-3);
      height: 36px;
      padding: 0 var(--space-4);
      border-bottom: 1px solid var(--line);
      color: var(--muted);
      font-size: var(--text-sm);
      white-space: nowrap;

      > * {
        min-width: 0;
      }
    }

    .end {
      text-align: right;
    }

    /* The rows keep the room of the bar whether it is there or not, and so do the headers. */
    @media (hover: hover) {
      .cols {
        padding-right: calc(var(--space-4) + var(--scrollbar-size));
      }

      :is(ul, .ghosts) {
        scrollbar-gutter: stable;
      }
    }

    :is(ul, .ghosts) {
      max-height: var(--list-height);
    }

    /* At its end the wheel goes on to the closes: nothing holds it here. */
    ul {
      @include surface.rule-between(var(--space-4), var(--space-4));

      --fade-gutter: var(--scrollbar-size);
      margin: 0;
      padding: 0;
      overflow: hidden auto;
      list-style: none;
      animation: fade-in var(--motion) var(--ease);

      /* The bar stays clear of the round corners. */
      &::-webkit-scrollbar-track {
        margin-block: var(--radius-md);
      }
    }

    /* A close takes in dozens: only the ones on screen are laid out. */
    li {
      content-visibility: auto;
      contain-intrinsic-height: 40px;
    }

    a.row {
      display: block;
      padding: 0 var(--space-4);
      color: inherit;
      text-decoration: none;

      &:hover {
        background: var(--row-hover);
      }
    }

    app-cash-ticket-cells {
      height: 40px;
    }

    .msg {
      padding-inline: var(--space-2);
      color: var(--muted);
    }

    /* As tall as the list it stands for. */
    .ghosts {
      overflow: hidden;

      @include skeleton.reveal;

      > div {
        display: grid;
        grid-template-columns: var(--ticket-columns);
        align-items: center;
        gap: var(--space-3);
        height: 40px;
        padding: 0 var(--space-4);
      }

      .end {
        margin-left: auto;
      }
    }

    /* A phone has no room for the four: it leaves out how it was paid. */
    @include bp.below(tablet) {
      :host {
        --ticket-columns: 88px minmax(0, 1fr) 78px;
      }

      .c-pay {
        display: none;
      }

      app-cash-ticket-cells {
        font-size: var(--text-sm);
      }

      :is(.cols, .ghosts > div, app-cash-ticket-cells) {
        gap: var(--space-2);
      }
    }
  `,
  template: `
    <p class="head">
      <span>Tickets del cierre</span>
      @if (link) {
        <a [routerLink]="link" [queryParams]="{ cierre: close().number }">Ver en Tickets</a>
      }
    </p>
    @if (error(); as message) {
      <p class="msg" role="alert">{{ message }}</p>
    } @else if (tickets()?.length === 0) {
      <p class="msg">Ningún ticket.</p>
    } @else {
      <div class="box" [attr.aria-busy]="!tickets()">
        <div class="cols" role="group" aria-label="Ordenar los tickets">
          @for (column of table.columns; track column.id) {
            <span [class]="'c-' + column.id" [class.end]="column.numeric">
              <app-sort-button [table]="table" [column]="column" />
            </span>
          }
        </div>
        @if (tickets()) {
          <ul appScrollFade>
            @for (ticket of shown(); track ticket.id) {
              <li>
                <a class="row" [routerLink]="link" [queryParams]="{ ticket: ticket.id }">
                  <app-cash-ticket-cells
                    [ticket]="ticket"
                    [out]="!!ticket.voidedAt"
                    [hidePayOnPhone]="true"
                  />
                </a>
              </li>
            }
          </ul>
        } @else {
          <p class="sr-only" role="status">Cargando los tickets…</p>
          <div
            class="ghosts"
            aria-hidden="true"
            [style.height.px]="close().totals.tickets * rowHeight"
          >
            @for (width of ghosts(); track $index) {
              <div>
                <span class="skeleton line"></span>
                <span class="skeleton line" [style.width.%]="width"></span>
                <span class="skeleton line c-pay" [style.width.%]="width - 10"></span>
                <span class="skeleton line end" [style.width.%]="70"></span>
              </div>
            }
          </div>
        }
      </div>
    }
  `,
})
export class CashCloseTickets {
  private readonly api = inject(ApiClient);
  /** The tickets, for who may open them; without them the rows are plain text. */
  protected readonly link = inject(AuthStore).link('/gestion/tickets');
  private readonly cache = inject(CloseTicketsCache);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly close = input.required<CashClose>();

  protected readonly table = createTable<Ticket>({
    id: 'cash-close-tickets',
    sort: { id: 'when', direction: 'asc' },
    columns: CLOSE_TICKET_COLUMNS,
  });
  protected readonly tickets = signal<Ticket[] | null>(null);
  /** The detail has finished unfolding: until then only the tickets in sight are drawn. */
  private readonly unfolded = signal(false);
  protected readonly shown = computed(() => {
    const sorted = this.table.sorted(this.tickets() ?? []);
    return this.unfolded() ? sorted : sorted.slice(0, FIRST_TICKETS);
  });
  protected readonly ghosts = computed(() => GHOSTS.slice(0, this.close().totals.tickets));
  protected readonly error = signal('');
  /** The height of a ticket, as the styles draw it. */
  protected readonly rowHeight = 40;

  constructor() {
    effect((onCleanup) => {
      const close = this.close();
      this.error.set('');
      const cached = this.cache.loaded.get(close);
      this.tickets.set(cached ?? null);
      if (cached) return;
      const request = this.api.tickets({ close: close.number, limit: TICKETS_LIMIT }).subscribe({
        next: (tickets) => {
          this.cache.loaded.set(close, tickets);
          this.tickets.set(tickets);
        },
        error: (error: unknown) => this.error.set(apiErrorMessage(error)),
      });
      onCleanup(() => request.unsubscribe());
    });
    afterNextRender(() => {
      const running = this.host.closest('.fold')?.getAnimations?.() ?? [];
      // One cut short is a row being shut: there is nothing left to draw.
      Promise.all(running.map((animation) => animation.finished)).then(
        () => this.unfolded.set(true),
        () => undefined,
      );
    });
  }
}
