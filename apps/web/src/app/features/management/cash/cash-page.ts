import { Component, ElementRef, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  cashMovementTotals,
  expectedCashCents,
  type CashClose,
  type CashMovement,
  type CurrentCash,
  type RecountCashClose,
  type Ticket,
} from '@rayrecords/shared';
import { forkJoin, type Subscription } from 'rxjs';
import { IfCan } from '../../../core/auth/if-can';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { BusinessStore } from '../../../core/business/business.store';
import { formatCents } from '../../../core/format';
import { canUseGlobalShortcut } from '../../../core/palette/go-shortcuts';
import { TicketPrinter } from '../../../core/print/ticket-printer';
import { readStored, writeStored } from '../../../core/storage';
import { Dropdown } from '../../../core/ui/dropdown';
import { FitViewport } from '../../../core/ui/fit-viewport';
import { Icon } from '../../../core/ui/icon';
import { Toast } from '../../../core/ui/toast';
import { PageHeader } from '../../../core/ui/page-header';
import { injectIsPhone } from '../../../core/ui/viewport';
import { CashCloseDialog, type CashCloseChoice } from './cash-close-dialog';
import { CashClosesTable } from './cash-closes-table';
import { CashCountDialog } from './cash-count-dialog';
import {
  CLOSES_LIMIT,
  CLOSES_PAGE,
  COUNT_DRAFT_KEY,
  TICKETS_LIMIT,
  countBody,
  countStatus,
  countedOf,
  readCountDraft,
  withOpening,
  type CountState,
} from './cash-logic';
import { CashMovementsDialog } from './cash-movements-dialog';
import { CashTodayCard } from './cash-today-card';
import { CashRecountDialog } from './cash-recount-dialog';
import { CashReopenDialog } from './cash-reopen-dialog';
import { CashUndoReopenDialog } from './cash-undo-reopen-dialog';

/**
 * «Caja»: the till. On the left, what was sold since the last close and what the drawer should
 * hold, with the button that closes it; on the right, the closes made. The header holds the tools:
 * the cash put in or taken out by hand, the count of the drawer and the export. Closing asks, in
 * its confirmation, what stays in the drawer and works out what goes to the bank; it takes the
 * tickets in (their payment can no longer change) and prints the «Z».
 */
@Component({
  selector: 'app-cash-page',
  imports: [
    RouterLink,
    Dropdown,
    Icon,
    PageHeader,
    CashTodayCard,
    CashClosesTable,
    FitViewport,
    IfCan,
    CashMovementsDialog,
    CashCountDialog,
    CashCloseDialog,
    CashReopenDialog,
    CashUndoReopenDialog,
    CashRecountDialog,
    Toast,
  ],
  host: { class: 'page', '(document:keydown)': 'onKey($event)' },
  styleUrl: './cash-page.scss',
  template: `
    <app-page-header
      title="Caja"
      eyebrow="Gestión"
      [hideEyebrowOnMobile]="true"
      [stretchActions]="true"
    >
      <a
        *appIfCan="'/gestion/exportacion'"
        class="btn export"
        routerLink="/gestion/exportacion"
        title="Exportar para la gestoría"
      >
        <app-icon name="download" />
        Exportar
      </a>
      @if (phone()) {
        <!-- A phone has room for one tool with its name: the rest go in a menu. -->
        <app-dropdown label="Más opciones de la caja" buttonClass="btn icon" align="end">
          <app-icon trigger name="dots" />
          <div panel class="dd-menu" role="menu" aria-label="Más opciones de la caja">
            <button
              type="button"
              data-pick
              role="menuitem"
              class="dd-opt"
              (click)="movementsOpen.set(true)"
            >
              <app-icon name="arrows-exchange" /> Movimientos
              @if (movementCount(); as count) {
                <span class="badge">{{ count }}</span>
              }
            </button>
            <button type="button" data-pick role="menuitem" class="dd-opt" (click)="openCount()">
              <app-icon name="coins" /> Contar efectivo
            </button>
          </div>
        </app-dropdown>
      } @else {
        <button
          type="button"
          class="btn"
          title="Entradas y salidas (E)"
          (click)="movementsOpen.set(true)"
        >
          <app-icon name="arrows-exchange" />
          Movimientos
          @if (movementCount(); as count) {
            <span class="badge" [attr.aria-label]="count + ' desde el último cierre'">{{
              count
            }}</span>
          }
        </button>
        <button type="button" class="btn" title="Contar efectivo (C)" (click)="openCount()">
          <app-icon name="coins" />
          Contar efectivo
        </button>
      }
    </app-page-header>

    @if (error(); as message) {
      <p class="alert page-alert" role="alert">{{ message }}</p>
    }
    <app-toast
      [notice]="closedNotice() ?? reopenedNotice() ?? recountedNotice() ?? undoneNotice()"
      (closed)="clearNotices($event)"
    >
      @if (closedNotice(); as closed) {
        <span>
          @if ((closed.revision ?? 1) > 1) {
            Cierre n.º {{ closed.number }} guardado de nuevo (revisión {{ closed.revision }}):
          } @else {
            Cierre n.º {{ closed.number }} hecho:
          }
          {{ closed.totals.tickets }}
          {{ closed.totals.tickets === 1 ? 'ticket' : 'tickets' }}, se retiran
          {{ money(closed.withdrawnCents) }}. Se ha impreso el Z.
        </span>
      } @else if (reopenedNotice(); as number) {
        <span>
          Cierre n.º {{ number }} reabierto: sus tickets vuelven a estar abiertos. Cuando termines,
          cierra la caja para guardarlo otra vez.
        </span>
      } @else if (recountedNotice(); as recounted) {
        <span>
          Arqueo del cierre n.º {{ recounted.number }} corregido (revisión
          {{ recounted.revision }}): al banco {{ money(recounted.withdrawnCents) }}.
        </span>
      } @else if (undoneNotice(); as number) {
        <span>
          Reapertura deshecha: el cierre n.º {{ number }} vuelve a estar como estaba. Si hace falta,
          corrige su arqueo.
        </span>
      }
    </app-toast>

    <div class="layout" appFitViewport>
      <app-cash-today-card
        [cash]="till()"
        [loading]="loading()"
        [busy]="saving()"
        (closeRequested)="openClose()"
        (undoReopenRequested)="openUndoReopen()"
      />
      <app-cash-closes-table
        [closes]="closes()"
        [loading]="loading()"
        [hasMore]="hasMore()"
        [loadingMore]="loadingMore()"
        [fresh]="freshClose()"
        [reopenable]="reopenable()"
        (more)="loadMore()"
        (all)="loadRest()"
        (reprint)="printer.printCashClose($event)"
        (reopen)="openReopen($event)"
        (recount)="openRecount($event)"
      />
    </div>

    <app-cash-movements-dialog
      [open]="movementsOpen()"
      (changed)="movementsChanged($event)"
      (closed)="movementsOpen.set(false)"
    />
    <app-cash-count-dialog
      [open]="countOpen()"
      [expectedCents]="till()?.expectedCents ?? 0"
      [counts]="counts()"
      (countsChange)="setCounts($event)"
      [total]="countTotal()"
      (totalChange)="setCountTotal($event)"
      [openingCents]="till()?.openingCents ?? 0"
      [carriedCents]="current()?.lastClose ? current()!.carriedCents : null"
      (openingChange)="setOpening($event)"
      (saved)="saveCount()"
      (closed)="closeCount()"
    />
    <app-cash-close-dialog
      [open]="closeOpen()"
      [cash]="till()"
      [countedCents]="counted()"
      [countStale]="countState() === 'stale'"
      [busy]="saving()"
      [error]="closeError()"
      [tickets]="openTickets()"
      (countRequested)="countFromClose()"
      (openingChange)="setOpening($event)"
      (confirmed)="close($event)"
      (closed)="closeOpen.set(false)"
    />
    <app-cash-reopen-dialog
      [close]="reopenTarget()"
      [busy]="saving()"
      [error]="reopenError()"
      (confirmed)="reopen($event)"
      (closed)="reopenTarget.set(null)"
    />
    <app-cash-undo-reopen-dialog
      [close]="undoTarget()"
      [busy]="saving()"
      [error]="undoError()"
      (confirmed)="undoReopen()"
      (closed)="undoTarget.set(null)"
    />
    <app-cash-recount-dialog
      [close]="recountTarget()"
      [busy]="saving()"
      [error]="recountError()"
      (confirmed)="recount($event)"
      (closed)="recountTarget.set(null)"
    />
  `,
})
export class CashPage {
  private readonly api = inject(ApiClient);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly business = inject(BusinessStore);
  protected readonly printer = inject(TicketPrinter);

  protected readonly money = formatCents;

  /** The till as the API gives it. */
  protected readonly current = signal<CurrentCash | null>(null);
  /**
   * The float set by hand for the period, when the drawer did not start with what the last close
   * left; `null` to keep that one. Kept in the browser with the count, and sent with the close.
   */
  protected readonly opening = signal<number | null>(null);
  /** The till as it is shown and closed: with the float set by hand, if any. */
  protected readonly till = computed(() => {
    const current = this.current();
    return current && withOpening(current, this.opening());
  });
  protected readonly closes = signal<CashClose[]>([]);
  protected readonly hasMore = signal(false);
  protected readonly loading = signal(true);
  protected readonly loadingMore = signal(false);
  /** The request for older closes under way. */
  private moreRequest?: Subscription;
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly closeError = signal('');
  protected readonly closedNotice = signal<CashClose | null>(null);
  /** The close just made: its row stays marked after the notice goes, until the next action. */
  protected readonly freshClose = signal<number | null>(null);
  protected readonly reopenedNotice = signal<number | null>(null);
  /** The tickets the close takes in, loaded when its confirmation opens; `null` meanwhile. */
  protected readonly openTickets = signal<Ticket[] | null>(null);
  /** The request for the open tickets under way, dropped when a new one starts. */
  private openTicketsRequest?: Subscription;
  /** The close whose reopening is being confirmed. */
  protected readonly reopenTarget = signal<CashClose | null>(null);
  protected readonly reopenError = signal('');
  /** The reopened close whose reopening is being undone. */
  protected readonly undoTarget = signal<CashClose | null>(null);
  protected readonly undoError = signal('');
  protected readonly undoneNotice = signal<number | null>(null);
  /** The close whose count is being corrected. */
  protected readonly recountTarget = signal<CashClose | null>(null);
  protected readonly recountError = signal('');
  protected readonly recountedNotice = signal<CashClose | null>(null);
  /**
   * Only the last close can be reopened or have its count corrected, and not while the till is
   * reopened already.
   */
  protected readonly reopenable = computed(() => {
    const last = this.closes()[0];
    if (!last || last.reopenedAt || this.current()?.reopened) return null;
    return last.number;
  });

  protected readonly phone = injectIsPhone();
  /** Cash put in or taken out since the last close. */
  protected readonly movementCount = computed(() => this.current()?.movements?.count ?? 0);
  protected readonly movementsOpen = signal(false);
  protected readonly countOpen = signal(false);
  protected readonly closeOpen = signal(false);
  /** The count was opened from the confirmation of the close: it goes back there. */
  private returnToClose = false;

  /** The count of the drawer, kept in the browser until the till is closed. */
  protected readonly counts = signal<CountState>({});
  /** The drawer counted as a total; `null` while it is counted note by note. */
  protected readonly countTotal = signal<number | null>(null);
  protected readonly countSaved = signal(false);
  /** What the drawer should have held when the count was saved: a sale or movement since changes it. */
  private readonly countSavedFor = signal<number | null>(null);
  /**
   * Whether the saved count still matches what the drawer should hold now. It is compared with the
   * figure of the API: changing the float does not change what is in the drawer.
   */
  protected readonly countState = computed(() =>
    countStatus(this.countSaved(), this.countSavedFor(), this.current()?.expectedCents ?? 0),
  );
  /**
   * What was counted, while the count «Guardar recuento» took as good is still current; `null`
   * before, or once the drawer should hold something else (the counts stay, to adjust them).
   */
  protected readonly counted = computed(() =>
    this.countState() === 'current' ? countedOf(this.counts(), this.countTotal()) : null,
  );

  /**
   * The period the count belongs to: the number of the last close, 0 before the first; a reopened
   * close is a period of its own (negative, so it never matches a normal one).
   */
  private readonly period = computed(() => {
    const current = this.current();
    if (current?.reopened) return -current.reopened.number;
    return current?.lastClose?.number ?? 0;
  });
  /** The draft was read back from the browser: only from then on is it written again. */
  private readonly restored = signal(false);

  constructor() {
    this.business.load();
    this.load();
    // The count is kept in the browser on every change, with the period it belongs to.
    effect(() => {
      if (!this.restored()) return;
      writeStored(
        COUNT_DRAFT_KEY,
        JSON.stringify({
          period: this.period(),
          counts: this.counts(),
          saved: this.countSaved(),
          expectedCents: this.countSavedFor(),
          totalCents: this.countTotal(),
          openingCents: this.opening(),
        }),
      );
    });
  }

  /** E opens the movements and C the count, away from a field and with no dialog open. */
  protected onKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (!this.current() || !canUseGlobalShortcut(event)) return;
    const key = event.key.toLowerCase();
    if (key === 'e') {
      event.preventDefault();
      this.movementsOpen.set(true);
    } else if (key === 'c') {
      event.preventDefault();
      this.openCount();
    }
  }

  /**
   * The floating notice was closed: nothing is announced any more. From its X, the focus goes to
   * the newest close (the one it spoke of), not to the page.
   */
  protected clearNotices(by: 'button' | 'time'): void {
    this.closedNotice.set(null);
    this.reopenedNotice.set(null);
    this.recountedNotice.set(null);
    this.undoneNotice.set(null);
    if (by === 'button') {
      this.host.nativeElement.querySelector<HTMLElement>('tr.close-row button')?.focus();
    }
  }

  protected openCount(): void {
    this.returnToClose = false;
    this.countOpen.set(true);
  }

  protected openClose(): void {
    this.closeError.set('');
    this.closeOpen.set(true);
    this.loadOpenTickets();
  }

  /** The open tickets, for the list of the confirmation (newest last: the order of the numbers). */
  private loadOpenTickets(): void {
    this.openTickets.set(null);
    this.openTicketsRequest?.unsubscribe();
    this.openTicketsRequest = this.api.tickets({ state: 'open', limit: TICKETS_LIMIT }).subscribe({
      next: (tickets) => this.openTickets.set([...tickets].reverse()),
      error: (error: unknown) => {
        this.openTickets.set([]);
        this.closeError.set(apiErrorMessage(error));
      },
    });
  }

  protected openReopen(close: CashClose): void {
    this.reopenError.set('');
    this.reopenTarget.set(close);
  }

  /** Reopens the last close: its row says so, and the till shows its tickets again. */
  protected reopen(reason: string): void {
    const target = this.reopenTarget();
    if (!target || this.saving()) return;
    this.saving.set(true);
    this.reopenError.set('');
    this.closedNotice.set(null);
    this.freshClose.set(null);
    this.api.reopenCashClose(target.id, reason ? { reason } : {}).subscribe({
      next: (close) => {
        this.saving.set(false);
        this.reopenTarget.set(null);
        this.recountedNotice.set(null);
        this.reopenedNotice.set(close.number);
        this.upsertClose(close);
        this.reloadCurrent();
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.reopenError.set(apiErrorMessage(error));
      },
    });
  }

  /** The reopened close, as the list holds it. */
  protected openUndoReopen(): void {
    const number = this.current()?.reopened?.number;
    const target = this.closes().find((close) => close.number === number);
    if (!target) return;
    this.undoError.set('');
    this.undoTarget.set(target);
  }

  /** Leaves the reopened close as it was: its row and the till go back to before the reopening. */
  protected undoReopen(): void {
    const target = this.undoTarget();
    if (!target || this.saving()) return;
    this.saving.set(true);
    this.undoError.set('');
    this.api.undoReopenCashClose(target.id).subscribe({
      next: (close) => {
        this.saving.set(false);
        this.undoTarget.set(null);
        this.closedNotice.set(null);
        this.reopenedNotice.set(null);
        this.recountedNotice.set(null);
        this.undoneNotice.set(close.number);
        this.upsertClose(close);
        this.reloadCurrent();
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.undoError.set(apiErrorMessage(error));
      },
    });
  }

  protected openRecount(close: CashClose): void {
    this.recountError.set('');
    this.recountTarget.set(close);
  }

  /**
   * Corrects the count of the last close: it takes its new figures in the list, and the till its
   * new float. Nothing is printed: «Imprimir Z» prints the corrected one when wanted.
   */
  protected recount(input: RecountCashClose): void {
    const target = this.recountTarget();
    if (!target || this.saving()) return;
    this.saving.set(true);
    this.recountError.set('');
    this.api.recountCashClose(target.id, input).subscribe({
      next: (close) => {
        this.saving.set(false);
        this.recountTarget.set(null);
        this.closedNotice.set(null);
        this.reopenedNotice.set(null);
        this.recountedNotice.set(close);
        this.upsertClose(close);
        this.reloadFloat();
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.recountError.set(apiErrorMessage(error));
      },
    });
  }

  /** «Contar ahora» in the confirmation: count, and come back to it. */
  protected countFromClose(): void {
    this.closeOpen.set(false);
    this.returnToClose = true;
    this.countOpen.set(true);
  }

  /** A quantity changed: the count is no longer the one that was taken as good. */
  protected setCounts(counts: CountState): void {
    this.counts.set(counts);
    this.countSaved.set(false);
    this.countSavedFor.set(null);
  }

  /** The total typed changed, or the way of counting: the count is to be taken as good again. */
  protected setCountTotal(total: number | null): void {
    this.countTotal.set(total);
    this.countSaved.set(false);
    this.countSavedFor.set(null);
  }

  /** The float the period started from; back to `null` when it is the one the API gives. */
  protected setOpening(cents: number): void {
    this.opening.set(cents === this.current()?.openingCents ? null : cents);
  }

  protected saveCount(): void {
    this.countSaved.set(true);
    this.countSavedFor.set(this.current()?.expectedCents ?? null);
    this.closeCount();
  }

  protected closeCount(): void {
    this.countOpen.set(false);
    if (this.returnToClose) {
      this.returnToClose = false;
      this.openClose();
    }
  }

  protected close(choice: CashCloseChoice): void {
    if (this.saving() || this.counted() === null) return;
    const opening = this.opening();
    this.saving.set(true);
    this.closeError.set('');
    this.closedNotice.set(null);
    this.freshClose.set(null);
    this.api
      .createCashClose({
        ...countBody(this.counts(), this.countTotal()),
        keptCents: choice.keptCents,
        ...(opening !== null && { openingCents: opening }),
        ...(choice.note && { note: choice.note }),
        ...(choice.exclude.length && { exclude: choice.exclude }),
      })
      .subscribe({
        next: (close) => {
          this.saving.set(false);
          this.closeOpen.set(false);
          this.closedNotice.set(close);
          this.freshClose.set(close.number);
          this.reopenedNotice.set(null);
          this.recountedNotice.set(null);
          this.printer.printCashClose(close);
          // The new close heads the list (the pages already shown stay) and a new period opens.
          this.upsertClose(close);
          this.reloadCurrent();
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.closeError.set(apiErrorMessage(error));
        },
      });
  }

  /** A movement was added or removed: the dialog's list gives the new totals and what is expected. */
  protected movementsChanged(movements: CashMovement[]): void {
    this.current.update((current) => {
      if (!current) return current;
      const totals = cashMovementTotals(movements);
      return {
        ...current,
        movements: totals,
        expectedCents: expectedCashCents(current.openingCents, current.totals.cashCents, totals),
      };
    });
  }

  protected loadMore(): void {
    if (!this.loadingMore()) this.loadOlder(CLOSES_PAGE);
  }

  /** The rest of the closes, to sort all of them: it takes the place of a page on its way. */
  protected loadRest(): void {
    this.moreRequest?.unsubscribe();
    this.loadOlder(CLOSES_LIMIT, () => this.loadRest());
  }

  /** The closes before the oldest one here, up to `limit`; `next` runs when there may be more. */
  private loadOlder(limit: number, next?: () => void): void {
    const last = this.closes().at(-1);
    if (!last) return;
    this.loadingMore.set(true);
    this.moreRequest = this.api.cashCloses({ limit, before: last.number }).subscribe({
      next: (closes) => {
        const more = closes.length === limit;
        this.closes.update((list) => [...list, ...closes]);
        this.hasMore.set(more);
        this.loadingMore.set(false);
        if (more) next?.();
      },
      error: (error: unknown) => {
        this.loadingMore.set(false);
        this.error.set(apiErrorMessage(error));
      },
    });
  }

  /** A close in the list takes its new state in its place; a new one heads the list. */
  private upsertClose(close: CashClose): void {
    this.closes.update((list) =>
      list.some((c) => c.id === close.id)
        ? list.map((c) => (c.id === close.id ? close : c))
        : [close, ...list],
    );
  }

  /** After a close: the till starts a new period, and its count starts empty. */
  private reloadCurrent(): void {
    this.api.currentCash().subscribe({
      next: (current) => {
        this.current.set(current);
        this.counts.set({});
        this.countTotal.set(null);
        this.opening.set(null);
        this.countSaved.set(false);
        this.countSavedFor.set(null);
      },
      error: (error: unknown) => this.error.set(apiErrorMessage(error)),
    });
  }

  /**
   * After a correction of the last close's count: the till is the same period with a new float,
   * so the count being made of it stays (the page tells whether it still matches).
   */
  private reloadFloat(): void {
    this.api.currentCash().subscribe({
      next: (current) => this.current.set(current),
      error: (error: unknown) => this.error.set(apiErrorMessage(error)),
    });
  }

  private load(): void {
    this.loading.set(true);
    this.error.set('');
    forkJoin({
      current: this.api.currentCash(),
      closes: this.api.cashCloses({ limit: CLOSES_PAGE }),
    }).subscribe({
      next: ({ current, closes }) => {
        this.loading.set(false);
        this.current.set(current);
        this.closes.set(closes);
        this.hasMore.set(closes.length === CLOSES_PAGE);
        // The count kept in the browser, if it is of this period; a new period starts empty.
        const draft = readCountDraft(readStored(COUNT_DRAFT_KEY), this.period());
        this.counts.set(draft.counts);
        this.countTotal.set(draft.totalCents);
        this.opening.set(draft.openingCents);
        this.countSaved.set(draft.saved);
        this.countSavedFor.set(draft.expectedCents);
        this.restored.set(true);
      },
      error: (error: unknown) => {
        this.loading.set(false);
        this.error.set(apiErrorMessage(error));
      },
    });
  }
}
