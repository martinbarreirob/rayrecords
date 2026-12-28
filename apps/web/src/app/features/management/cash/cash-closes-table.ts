import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  effect,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import { salesCents, deferredRefs, voidedLaterRefs, type CashClose } from '@rayrecords/shared';
import { formatCents, formatDateTime, formatSignedCents } from '../../../core/format';
import { SortButton } from '../../../core/ui/data-table/sort-button';
import { createTable, type TableSort } from '../../../core/ui/data-table/table-model';
import { Icon } from '../../../core/ui/icon';
import { CashCloseTickets, CloseTicketsCache } from './cash-close-tickets';
import { CashExpectedSums } from './cash-expected-sums';
import { CashSalesFigures } from './cash-sales-figures';
import {
  BALANCE_BADGES,
  BALANCE_LABELS,
  CLOSES_PAGE,
  CLOSE_COLUMNS,
  balanceChip,
  balanceOf,
  closesSummary,
  correctionLine,
  revisionLine,
  sinceLine,
  ticketsRangeLine,
} from './cash-logic';

const NEWEST_FIRST: TableSort = { id: 'number', direction: 'desc' };

/**
 * The closes made as the table of the screen: number, date, tickets, total and whether the count
 * matched. They go newest first until a header is pressed; any other order needs all of them, so it
 * asks for the ones still to load. A row opens under it with the close laid out as the card of the open
 * till (which tickets, what was sold, the float and how the cash moved up to what should have been
 * there, then the count, what stayed and what went to the bank), its note, its tickets, what it
 * said before a reopening or a correction, and the buttons that print its Z again and (the last one
 * only) correct its count or reopen it.
 */
@Component({
  selector: 'app-cash-closes-table',
  imports: [
    NgTemplateOutlet,
    Icon,
    SortButton,
    CashCloseTickets,
    CashExpectedSums,
    CashSalesFigures,
  ],
  // The tickets of each close, loaded once while the table lives.
  providers: [CloseTicketsCache],
  styles: `
    @use '../../../core/ui/breakpoints' as bp;
    @use '../../../core/ui/skeleton';
    @use '../../../core/ui/surface';

    :host {
      display: block;
      min-width: 0;
      --fold: var(--motion-slow) var(--ease);
    }

    /* Dimmed while the closes still to load come to take their place. */
    .frame {
      position: relative;

      @include skeleton.refreshing;
    }

    /* The rows go under the labels, which stay, inside the round corners of the card. */
    .corners {
      @include surface.corners;
    }

    th {
      @include surface.sticky-head;
    }

    .table {
      --cell-height: var(--row-height);
    }

    /* The row under the pointer is not filled: its date is underlined. */
    @media (hover: hover) {
      .close-row:hover {
        .when {
          text-decoration: underline;
          text-underline-offset: 3px;
        }

        .c-chev {
          color: var(--text);
        }
      }
    }

    /* Not «row»: that global utility is a flex box and would break the table row apart. */
    tr.close-row {
      cursor: pointer;
    }

    th {
      white-space: nowrap;
    }

    td.c-when {
      color: var(--muted);
      white-space: nowrap;
    }

    td.c-total {
      font-weight: 500;
      white-space: nowrap;
    }

    /* A long difference and «Rev. N» go one under the other rather than widen the table. */
    .c-balance .badge {
      margin-block: 1px;
    }

    .c-chev {
      width: 44px;
      color: var(--muted);

      app-icon {
        display: block;
        width: 1em;
        margin-left: auto;
        transition: transform var(--fold);
      }
    }

    tr.close-row.is-open {
      .c-chev app-icon {
        transform: rotate(90deg);
      }
    }

    /* The close just made, until it is opened. */
    .table tr.close-row.fresh td {
      background-color: var(--success-soft);
    }

    .table tr.detail-row td {
      @include surface.no-rule;

      /* Under the last close it keeps the air the row over it had. */
      height: 0;
      padding: 0 0 var(--pad-bottom);
    }

    /* What a row opens grows from nothing and goes back to it. */
    .fold {
      display: grid;
      grid-template-rows: 1fr;
      /* The columns are as wide as their figures, whatever is open. */
      contain: inline-size;

      > div {
        min-height: 0;
        overflow: hidden;
        contain: paint;
      }
    }

    /* The row has an animation of its own so that its removal waits for the fold. */
    :is(.opening, .closing) {
      animation: hold var(--fold);
    }

    .opening .fold {
      animation: unfold var(--fold);
    }

    .closing .fold {
      animation: unfold var(--fold) reverse forwards;
    }

    @keyframes hold {
      from,
      to {
        visibility: visible;
      }
    }

    @keyframes unfold {
      from {
        grid-template-rows: 0fr;
        opacity: 0;
      }
    }

    .detail {
      @include surface.on-card;

      display: grid;
      gap: var(--space-3);
      padding: 0 var(--space-3) var(--space-3);

      /* The close as the card of the open till: its tickets, what it sold and the sums. */
      .sheet {
        display: grid;
        gap: var(--space-3);
      }

      /* The close's tickets and dates on the left, its buttons on the right. */
      .sheet-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2) var(--space-3);
        padding-inline: var(--space-2);
        color: var(--muted);
        font-size: var(--text-sm);
      }

      .head-lines {
        min-width: 0;
      }

      /* What should have been there and the count: side by side when there is room. */
      .sums {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
        align-items: start;
        gap: var(--space-3);
      }

      .note,
      .history {
        padding-inline: var(--space-2);
        color: var(--muted);
        font-size: var(--text-sm);
        overflow-wrap: anywhere;
      }

      .history {
        margin: 0;
        list-style: none;
      }

      .buttons {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2);
      }
    }

    .foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
      min-height: var(--control-height-sm);
      margin-top: var(--space-1);
      padding-left: var(--space-4);
      color: var(--muted);
    }

    /*
     * Beside the day, the rows scroll in what is left of the window. Stacked under it, or on a phone,
     * it is the page that scrolls.
     */
    @include bp.from(laptop) {
      :host,
      section,
      .frame {
        display: flex;
        flex: 0 1 auto;
        flex-direction: column;
        min-height: 0;
        max-height: 100%;
      }

      .scroll {
        @include surface.scroll-rows;
      }

      .foot {
        flex: none;
      }
    }

    /* Beside the day in a narrow window: smaller figures, closer together. */
    @media (1024px <= width < 1240px) {
      .table {
        font-size: var(--text-sm);

        :is(th, td):not(:first-child, :last-child) {
          padding-inline: 6px;
        }
      }
    }

    /* The chip of the count at the head of the detail: only a phone, whose row has no room for it. */
    .sheet-chips {
      display: none;
    }

    /*
     * A phone: the row keeps the number, the date, the total and the chevron, so the table fits the
     * screen with no sideways scroll; the tickets count and the count's chip go to the detail.
     */
    @include bp.below(tablet) {
      .c-tickets,
      .c-balance {
        display: none;
      }

      td.c-when {
        white-space: normal;
      }

      .c-chev {
        width: var(--space-6);
        padding-left: 0;
      }

      .detail {
        .sheet-chips {
          display: flex;
          flex-wrap: wrap;
          gap: var(--space-1);
        }

        /* The buttons take a row of their own, sharing it, with their labels on one line. */
        .buttons {
          flex: 1 1 100%;
        }

        .buttons .btn {
          flex: 1 1 auto;
        }
      }
    }
  `,
  template: `
    <section aria-label="Cierres realizados" [attr.aria-busy]="loading() || completing()">
      @if (closes().length) {
        <div class="frame" [class.is-refreshing]="completing()">
          <div class="scroll">
            <table class="table ruled">
              <thead>
                <tr>
                  @for (column of table.columns; track column.id) {
                    <th
                      scope="col"
                      [class]="'c-' + column.id"
                      [class.num]="column.numeric"
                      [attr.aria-sort]="table.ariaSort(column)"
                    >
                      <app-sort-button [table]="table" [column]="column" />
                    </th>
                  }
                  <th scope="col" class="c-chev"><span class="sr-only">Detalle</span></th>
                </tr>
              </thead>
              <tbody>
                @for (row of rows(); track row.close.id) {
                  @let close = row.close;
                  @let isOpen = openNumber() === close.number;
                  <!-- The chips of the count: in the row, and at the head of the detail on a phone. -->
                  <ng-template #chips>
                    @if (close.reopenedAt) {
                      <span class="badge warning">Reabierto</span>
                    } @else {
                      <span class="badge" [class]="row.badge">{{ row.chip }}</span>
                      @if ((close.revision ?? 1) > 1) {
                        <span
                          class="badge"
                          title="Guardado de nuevo: reabierto o con el arqueo corregido"
                        >
                          Rev. {{ close.revision }}
                        </span>
                      }
                    }
                  </ng-template>
                  <tr
                    class="close-row"
                    [class.is-open]="isOpen"
                    [class.fresh]="fresh() === close.number && !isOpen"
                    (click)="toggle(close.number)"
                  >
                    <td>
                      <button
                        type="button"
                        class="row-key"
                        [attr.aria-expanded]="isOpen"
                        [attr.aria-label]="'Cierre n.º ' + close.number + ': ver el detalle'"
                        (click)="$event.stopPropagation(); toggle(close.number)"
                      >
                        #{{ close.number }}
                      </button>
                    </td>
                    <td class="c-when">
                      <span class="when">{{ row.date }}</span>
                    </td>
                    <td class="num c-tickets">{{ close.totals.tickets }}</td>
                    <td class="num c-total">{{ row.total }}</td>
                    <td class="c-balance"><ng-container [ngTemplateOutlet]="chips" /></td>
                    <td class="c-chev" aria-hidden="true"><app-icon name="chevron-right" /></td>
                  </tr>
                  @if (isOpen) {
                    <tr class="detail-row" animate.enter="opening" animate.leave="closing">
                      <td colspan="6">
                        <div class="fold">
                          <div>
                            <div class="detail">
                              <section
                                class="sheet"
                                [attr.aria-label]="'Cierre n.º ' + close.number"
                              >
                                <header class="sheet-head">
                                  @if (!close.reopenedAt) {
                                    <div class="sheet-chips">
                                      <ng-container [ngTemplateOutlet]="chips" />
                                    </div>
                                  }
                                  <div class="head-lines">
                                    @if (row.tickets) {
                                      <p>{{ row.tickets }}</p>
                                    }
                                    <p>{{ row.since }}</p>
                                    @if (row.correction) {
                                      <p>{{ row.correction }}</p>
                                    }
                                  </div>
                                  <div class="buttons">
                                    @if (!close.reopenedAt) {
                                      <button
                                        type="button"
                                        class="btn sm"
                                        [title]="'Imprimir otra vez el Z n.º ' + close.number"
                                        (click)="reprint.emit(close)"
                                      >
                                        <app-icon name="printer" />
                                        Imprimir Z
                                      </button>
                                    }
                                    @if (reopenable() === close.number) {
                                      <button
                                        type="button"
                                        class="btn sm"
                                        title="Corrige el recuento, lo que se deja en caja y la nota sin reabrirlo"
                                        (click)="recount.emit(close)"
                                      >
                                        <app-icon name="coins" />
                                        Corregir arqueo
                                      </button>
                                      <button
                                        type="button"
                                        class="btn sm primary"
                                        title="Vuelve a abrir este cierre para corregirlo o añadir tickets"
                                        (click)="reopen.emit(close)"
                                      >
                                        <app-icon name="lock-open" />
                                        Reabrir
                                      </button>
                                    }
                                  </div>
                                </header>
                                <app-cash-sales-figures [totals]="close.totals" />
                                <div class="sums">
                                  <app-cash-expected-sums
                                    [figures]="close"
                                    [first]="close.since === null"
                                    label="Lo que debía haber en caja"
                                  />
                                  <dl class="sum-list" aria-label="Arqueo">
                                    <div>
                                      <dt>Contado</dt>
                                      <dd>{{ money(close.countedCents) }}</dd>
                                    </div>
                                    <div class="diff" [attr.data-balance]="row.balance">
                                      <dt>{{ row.balanceLabel }}</dt>
                                      <dd>{{ signed(close.differenceCents) }}</dd>
                                    </div>
                                    <div>
                                      <dt>Se dejó en caja</dt>
                                      <dd>{{ money(close.keptCents) }}</dd>
                                    </div>
                                    <div class="sum">
                                      <dt>Al banco</dt>
                                      <dd>{{ money(close.withdrawnCents) }}</dd>
                                    </div>
                                  </dl>
                                </div>
                              </section>
                              @if (close.note) {
                                <p class="note">«{{ close.note }}»</p>
                              }
                              @if (close.reopenedAt) {
                                <p class="alert warning" role="status">
                                  Reabierto el {{ when(close.reopenedAt) }}
                                  @if (close.reopenReason) {
                                    («{{ close.reopenReason }}»)
                                  }
                                  : sus tickets están abiertos en «Ventas de hoy». Al cerrar la caja
                                  se guarda otra vez como el n.º {{ close.number }}.
                                </p>
                              } @else {
                                <app-cash-close-tickets [close]="close" />
                                @if (deferredLabel(close); as deferred) {
                                  <p class="note">
                                    Pasaron al siguiente cierre:
                                    {{ deferred }} ({{ money(close.deferredCents ?? 0) }}
                                    en efectivo, que se quedó en la caja).
                                  </p>
                                }
                                @if (row.voidedLater) {
                                  <p class="note voided-later">
                                    Anulados después del cierre: {{ row.voidedLater }}. Las cifras
                                    del cierre siguen como se contaron.
                                  </p>
                                }
                              }
                              @if (close.revisions?.length) {
                                <ul class="history" aria-label="Versiones anteriores">
                                  @for (old of close.revisions; track old.revision) {
                                    <li>{{ revisionLine(old, money) }}</li>
                                  }
                                </ul>
                              }
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  }
                }
              </tbody>
            </table>
          </div>
          <span class="corners" aria-hidden="true"></span>
        </div>
      } @else if (!loading()) {
        <p class="empty none">
          Todavía no hay cierres. El primero recoge todos los tickets hechos.
        </p>
      }
    </section>
    @if (closes().length) {
      <div class="foot">
        <span class="num">{{ summary() }}</span>
        @if (hasMore() || rows().length < closes().length) {
          <button
            type="button"
            class="btn ghost sm"
            [disabled]="loadingMore()"
            (click)="showMore()"
          >
            {{ loadingMore() ? 'Cargando…' : 'Ver más' }}
          </button>
        }
      </div>
    }
  `,
})
export class CashClosesTable {
  readonly closes = input<CashClose[]>([]);
  readonly loading = input(false);
  readonly hasMore = input(false);
  readonly loadingMore = input(false);
  /** The close just made: tinted, and opened once. */
  readonly fresh = input<number | null>(null);
  /**
   * The close that can be reopened or have its count corrected (the last one, unless the till is
   * reopened already).
   */
  readonly reopenable = input<number | null>(null);
  /** The next page is needed. */
  readonly more = output<void>();
  /** All the closes left are needed: the order chosen is not the one they are loaded in. */
  readonly all = output<void>();
  readonly reprint = output<CashClose>();
  readonly reopen = output<CashClose>();
  /** «Corregir arqueo» on the last close. */
  readonly recount = output<CashClose>();

  protected readonly money = formatCents;
  protected readonly signed = formatSignedCents;
  protected readonly revisionLine = revisionLine;
  protected readonly when = formatDateTime;
  protected readonly deferredLabel = deferredRefs;

  protected readonly openNumber = signal<number | null>(null);
  protected readonly summary = computed(() => closesSummary(this.closes(), formatCents));
  protected readonly table = createTable<CashClose>({
    id: 'cash-closes',
    sort: NEWEST_FIRST,
    columns: CLOSE_COLUMNS,
  });
  /** The order the closes are loaded in, a page at a time: the number and the date go together. */
  private readonly newestFirst = computed(() => {
    const sort = this.table.sort();
    return !sort || (sort.direction === 'desc' && ['number', 'when'].includes(sort.id));
  });
  /** On the way to have them all, to put them in order. */
  protected readonly completing = computed(() => !this.newestFirst() && this.loadingMore());
  /** How many rows are on the page; each order starts over. */
  private readonly drawn = linkedSignal({
    source: () => this.table.sort(),
    computation: () => CLOSES_PAGE,
  });
  /** What each row shows, worked out once per list instead of on every check. */
  protected readonly rows = computed(() =>
    this.table.sorted(this.closes()).slice(0, this.drawn()).map(closeRow),
  );

  constructor() {
    effect(() => {
      if (!this.newestFirst() && this.hasMore()) untracked(() => this.all.emit());
    });
    effect(() => {
      const fresh = this.fresh();
      if (fresh === null) return;
      untracked(() => {
        // The close just made heads the list, whatever the order was.
        this.table.sortForVisit(NEWEST_FIRST);
        this.openNumber.set(fresh);
      });
    });
  }

  protected showMore(): void {
    this.drawn.update((drawn) => drawn + CLOSES_PAGE);
    if (this.hasMore() && this.closes().length < this.drawn()) this.more.emit();
  }

  protected toggle(number: number): void {
    this.openNumber.update((open) => (open === number ? null : number));
  }
}

/**
 * A close as its row and its detail show it: date, total, the chip of the count, and which tickets
 * and since when.
 */
function closeRow(close: CashClose) {
  const balance = balanceOf(close.differenceCents);
  return {
    close,
    date: formatDateTime(close.createdAt),
    total: formatCents(salesCents(close.totals)),
    chip: balanceChip(close.differenceCents, formatCents),
    badge: BALANCE_BADGES[balance],
    balance,
    balanceLabel: BALANCE_LABELS[balance],
    tickets: ticketsRangeLine(close.totals),
    correction: correctionLine(close),
    /** «n.º 000124 (−18,90 €, Prueba)»: its tickets voided after it; empty with none. */
    voidedLater: voidedLaterRefs(close, formatCents),
    since: sinceLine(
      close.since && close.number > 1 ? { number: close.number - 1, createdAt: close.since } : null,
    ),
  };
}
