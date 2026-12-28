import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  Directive,
  ElementRef,
  Injector,
  TemplateRef,
  afterNextRender,
  booleanAttribute,
  computed,
  contentChild,
  contentChildren,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DEFAULT_PAGE_SIZE, fitPageSize, rowsPad } from '../page-size';
import { injectHostWidth, injectIsPhone } from '../viewport';
import { ColumnGrip, ColumnWidths } from './column-resize';
import { Pager } from './pager';
import { SortButton } from './sort-button';
import type { TableModel } from './table-model';

/*
 * The main table of a screen: headers that sort, columns that can be hidden (and widened), rows
 * that open something, pages that fit the window. A table inside a card or a dialog is a plain
 * `<table class="table">` instead.
 *
 * A new table, complete:
 *
 *   @Component({
 *     imports: [DATA_TABLE, TableColumns],
 *     template: `
 *       <app-table-columns [table]="table" />
 *
 *       <app-data-table label="Clientes" [table]="table" [rows]="visible()" [loading]="loading()"
 *         pressable (rowPress)="open($event)">
 *         <ng-template [appCell]="table" column="name" let-row>{{ row.name }}</ng-template>
 *         <ng-template [appCell]="table" column="spent" let-row>{{ money(row.spent) }}</ng-template>
 *         <ng-template [appPhoneRow]="table" let-row>{{ row.name }}</ng-template>
 *         <ng-template appTableEmpty>Todavía no hay clientes.</ng-template>
 *       </app-data-table>
 *     `,
 *   })
 *   class CustomersPage {
 *     readonly table = createTable<Customer>({
 *       id: 'customers',
 *       sort: { id: 'name', direction: 'asc' },
 *       resizable: true,
 *       columns: [
 *         { id: 'name', label: 'Nombre', width: 300, hideable: false, sort: (row) => row.name },
 *         { id: 'spent', label: 'Gastado', numeric: true, sort: (row) => row.spent },
 *       ],
 *     });
 *   }
 *
 * - `rows` are the filtered ones; the table puts them in order. Each needs an `id`.
 * - The templates are given the table so that `row` has its type.
 * - `[appRowActions]` adds a last column for the menu of a row.
 * - A press on a link, a button or a field inside a row is its own, except on a `.row-key` button,
 *   which is the row's own control for the keyboard and needs no handler.
 * - `[selected]` is the id of the row shown beside the table.
 * - Given a height by the screen (`max-height`, or a flex column) the rows scroll under the header.
 *   With `paged` it takes the room it is given and shows the rows that fit, with a pager below.
 * - The cells are drawn by the screen, so its styles reach what is in them, not the `td`.
 *   On the element, `--row-height` makes the rows taller and `--cell-pad` the columns tighter.
 */

interface RowContext<Row> {
  $implicit: Row;
}

/** What a column shows: `<ng-template [appCell]="table" column="name" let-row>`. */
@Directive({ selector: 'ng-template[appCell]' })
export class TableCell<Row> {
  readonly table = input.required<TableModel<Row>>({ alias: 'appCell' });
  readonly column = input.required<string>();
  readonly template = inject<TemplateRef<RowContext<Row>>>(TemplateRef);

  static ngTemplateContextGuard<Row>(
    _: TableCell<Row>,
    context: unknown,
  ): context is RowContext<Row> {
    return true;
  }
}

/** The menu or the buttons at the end of a row: `<ng-template [appRowActions]="table" let-row>`. */
@Directive({ selector: 'ng-template[appRowActions]' })
export class TableRowActions<Row> {
  readonly table = input.required<TableModel<Row>>({ alias: 'appRowActions' });
  readonly template = inject<TemplateRef<RowContext<Row>>>(TemplateRef);

  static ngTemplateContextGuard<Row>(
    _: TableRowActions<Row>,
    context: unknown,
  ): context is RowContext<Row> {
    return true;
  }
}

/** A whole row on a phone, where there are no columns: `<ng-template [appPhoneRow]="table" let-row>`. */
@Directive({ selector: 'ng-template[appPhoneRow]' })
export class TablePhoneRow<Row> {
  readonly table = input.required<TableModel<Row>>({ alias: 'appPhoneRow' });
  readonly template = inject<TemplateRef<RowContext<Row>>>(TemplateRef);

  static ngTemplateContextGuard<Row>(
    _: TablePhoneRow<Row>,
    context: unknown,
  ): context is RowContext<Row> {
    return true;
  }
}

/** What is said when there are no rows: `<ng-template appTableEmpty>`. */
@Directive({ selector: 'ng-template[appTableEmpty]' })
export class TableEmpty {
  readonly template = inject<TemplateRef<void>>(TemplateRef);
}

/** The column of `appRowActions`, in pixels: a small round button and the edge of the card. */
const ACTIONS_WIDTH = 52;
/** Fewest rows of a page that fits the window; the styles keep room for them. */
const MIN_ROWS = 5;
/** Rows of a page on a phone, where the screen scrolls. */
const PHONE_PAGE_SIZE = 8;
/** How much of the room they ask for the columns can do without before the rows are drawn whole. */
const SQUEEZE = 0.92;
/** Used until a real row can be measured: `--row-height`. */
const ROW_HEIGHT = 52;
/** Widths of the ghost lines, in percent, so they do not look like a grid. */
const GHOSTS = [72, 54, 80, 62, 76, 48];
/** What keeps its own press inside a row. */
const OWN_CONTROLS =
  'a, button:not(.row-key), input, select, textarea, label, [role="button"], [role="menu"]';

@Component({
  selector: 'app-data-table',
  imports: [NgTemplateOutlet, Pager, ColumnGrip, ColumnWidths, SortButton],
  host: { '[class.paged]': 'paged()', '[class.stacked]': 'stacked()' },
  styleUrl: './data-table.scss',
  template: `
    @if (loading() && !rows().length) {
      <p class="sr-only" role="status">{{ loadingText() }}</p>
    }
    <div
      class="frame"
      [class.is-refreshing]="loading() && rows().length"
      [attr.aria-busy]="loading()"
    >
      @if (stacked() && phoneRow(); as phoneRow) {
        @if (shown().length) {
          <ul class="phone-rows" [attr.aria-label]="label()">
            @for (row of shown(); track row.id) {
              <li>
                <div
                  class="phone-row"
                  [class.pressable]="pressable()"
                  [attr.role]="pressable() ? 'button' : null"
                  [attr.tabindex]="pressable() ? 0 : null"
                  (click)="press(row, $event)"
                  (keydown.enter)="pressKey(row, $event)"
                  (keydown.space)="pressKey(row, $event)"
                >
                  <ng-container
                    *ngTemplateOutlet="phoneRow.template; context: { $implicit: row }"
                  />
                </div>
              </li>
            }
          </ul>
        } @else if (loading()) {
          <ul class="phone-rows ghosts" aria-hidden="true">
            @for (width of ghosts(); track $index) {
              <li>
                <div class="phone-row">
                  <span class="skeleton ghost-mark"></span>
                  <span class="ghost-lines">
                    <span class="skeleton line" [style.width.%]="width"></span>
                    <span class="skeleton line" [style.width.%]="width - 20"></span>
                  </span>
                </div>
              </li>
            }
          </ul>
        }
      } @else {
        <div #box class="box">
          <table class="table" [attr.aria-label]="label()">
            <colgroup
              [appColumnWidths]="table()"
              [extra]="rowActions() ? actionsWidth : 0"
            ></colgroup>
            <thead #head>
              <tr>
                @for (column of table().visible(); track column.id; let last = $last) {
                  <th
                    scope="col"
                    [class]="'c-' + column.id"
                    [class.num]="column.numeric"
                    [attr.aria-sort]="table().ariaSort(column)"
                  >
                    @if (column.sort) {
                      <app-sort-button [table]="table()" [column]="column" />
                    } @else {
                      {{ column.label }}
                    }
                    <!-- The last column takes what the others leave: it has no edge to drag. -->
                    @if (table().resizable && !last) {
                      <app-column-grip [table]="table()" [column]="column" />
                    }
                  </th>
                }
                @if (rowActions()) {
                  <th scope="col" class="c-actions"><span class="sr-only">Acciones</span></th>
                }
              </tr>
            </thead>
            @if (shown().length) {
              <tbody #body>
                @for (row of shown(); track row.id) {
                  <tr
                    [class.pressable]="pressable()"
                    [attr.aria-selected]="selected() === null ? null : row.id === selected()"
                    (click)="press(row, $event)"
                  >
                    @for (column of table().visible(); track column.id) {
                      <td [class]="'c-' + column.id" [class.num]="column.numeric">
                        <ng-container
                          *ngTemplateOutlet="
                            cells().get(column.id) ?? null;
                            context: { $implicit: row }
                          "
                        />
                      </td>
                    }
                    @if (rowActions(); as actions) {
                      <td class="c-actions">
                        <ng-container
                          *ngTemplateOutlet="actions.template; context: { $implicit: row }"
                        />
                      </td>
                    }
                  </tr>
                }
              </tbody>
            } @else if (loading()) {
              <tbody class="ghosts" aria-hidden="true">
                @for (width of ghosts(); track $index) {
                  <tr>
                    @for (column of table().visible(); track column.id; let first = $first) {
                      <td [class.num]="column.numeric">
                        <span class="skeleton line" [style.width.%]="first ? width : 56"></span>
                      </td>
                    }
                    @if (rowActions()) {
                      <td></td>
                    }
                  </tr>
                }
              </tbody>
            }
          </table>
        </div>
        <!-- The rows scroll under the header inside the round corners of the card. -->
        @if (!paged() && shown().length) {
          <span class="corners" aria-hidden="true"></span>
        }
      }
      @if (!loading() && !rows().length) {
        <div class="none">
          @if (empty(); as empty) {
            <ng-container *ngTemplateOutlet="empty.template" />
          }
        </div>
      }
    </div>
    @if (paged()) {
      <app-pager
        [page]="page()"
        [pages]="pages()"
        [links]="phone() ? 3 : 5"
        (pageChange)="goTo($event)"
      />
    }
  `,
})
export class DataTable<Row extends { id: string }> {
  readonly table = input.required<TableModel<Row>>();
  /** The rows to show, filtered, in any order. */
  readonly rows = input.required<readonly Row[]>();
  /** Accessible name of the table. */
  readonly label = input.required<string>();
  /** With no rows yet it shows ghosts; with rows it dims them. */
  readonly loading = input(false);
  readonly loadingText = input('Cargando…');
  /** The id of the row shown beside the table; `null` when there is none, or nothing is shown. */
  readonly selected = input<string | null>(null);
  /** A press on a row does something (`rowPress`). */
  readonly pressable = input(false, { transform: booleanAttribute });
  /** Shows as many rows as fit in the room it is given, with a pager below. */
  readonly paged = input(false, { transform: booleanAttribute });
  /** When this changes (the filters of the screen) the pages start over. */
  readonly resetOn = input<unknown>();

  readonly rowPress = output<Row>();

  private readonly cellList = contentChildren<TableCell<Row>>(TableCell);
  protected readonly rowActions = contentChild<TableRowActions<Row>>(TableRowActions);
  protected readonly phoneRow = contentChild<TablePhoneRow<Row>>(TablePhoneRow);
  protected readonly empty = contentChild(TableEmpty);
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  private readonly head = viewChild<ElementRef<HTMLElement>>('head');
  private readonly body = viewChild<ElementRef<HTMLTableSectionElement>>('body');

  protected readonly phone = injectIsPhone();
  /** Width of the table, 0 until it is known. */
  private readonly width = injectHostWidth();
  /**
   * Rows drawn whole, with no columns: on a phone, and where the columns do not fit (beside a detail
   * in a small window).
   */
  protected readonly stacked = computed(
    () => this.phone() || (this.width() > 0 && this.width() < this.table().leastTotal() * SQUEEZE),
  );
  protected readonly actionsWidth = ACTIONS_WIDTH;
  protected readonly cells = computed(
    () => new Map(this.cellList().map((cell) => [cell.column(), cell.template])),
  );

  // Pages
  private readonly first = signal(0);
  private readonly pageSize = signal(DEFAULT_PAGE_SIZE);
  private readonly sorted = computed(() => this.table().sorted(this.rows()));
  protected readonly pages = computed(() =>
    Math.max(1, Math.ceil(this.rows().length / this.pageSize())),
  );
  /** The page on screen; the last one there is when the rows of the one asked for are gone. */
  protected readonly page = computed(() =>
    Math.min(Math.floor(this.first() / this.pageSize()), this.pages() - 1),
  );
  protected readonly shown = computed(() => {
    if (!this.paged()) return this.sorted();
    const start = this.page() * this.pageSize();
    return this.sorted().slice(start, start + this.pageSize());
  });
  protected readonly ghosts = computed(() =>
    Array.from(
      { length: this.paged() ? this.pageSize() : GHOSTS.length },
      (_, index) => GHOSTS[index % GHOSTS.length]!,
    ),
  );

  constructor() {
    const injector = inject(Injector);
    effect(() => {
      this.resetOn();
      this.table().sort();
      untracked(() => this.first.set(0));
    });
    effect((onCleanup) => {
      const box = this.box()?.nativeElement;
      if (!box || !this.paged() || typeof ResizeObserver !== 'function') return;
      const observer = new ResizeObserver(() => this.fit());
      observer.observe(box);
      onCleanup(() => observer.disconnect());
    });
    // Once there are rows, a real one says how tall they are.
    effect(() => {
      if (!this.paged()) return;
      this.rows();
      this.stacked();
      afterNextRender(() => this.fit(), { injector });
    });
  }

  // Rows

  protected press(row: Row, event: Event): void {
    if (!this.pressable()) return;
    const own = event.target instanceof Element && event.target.closest(OWN_CONTROLS);
    // On a phone the row itself is a button: only what is inside it counts.
    if (own && own !== event.currentTarget) return;
    this.rowPress.emit(row);
  }

  protected pressKey(row: Row, event: Event): void {
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    this.press(row, event);
  }

  // Pages

  protected goTo(page: number): void {
    this.first.set(page * this.pageSize());
  }

  /**
   * As many whole rows as fit between the header and the bottom of the box, so none is cut and the
   * screen does not scroll. Page heights are read, never set: the box is as tall as the screen says.
   */
  private fit(): void {
    if (this.stacked()) return this.pageSize.set(PHONE_PAGE_SIZE);
    const box = this.box()?.nativeElement;
    // With nothing to list the message takes the room of the rows: the size stays as it was.
    if (!box || (!this.rows().length && !this.loading())) return;
    const head = this.head()?.nativeElement.getBoundingClientRect().height ?? 0;
    const body = this.body()?.nativeElement;
    // The first and the last row carry the air of the corners: it is counted apart from the rows.
    const air = 2 * rowsPad(body?.rows[0] ?? box);
    const row = body ? (body.getBoundingClientRect().height - air) / body.rows.length : ROW_HEIGHT;
    this.pageSize.set(fitPageSize(box.clientHeight - head - air, row, MIN_ROWS));
  }
}

/** What a screen imports to draw a main table. */
export const DATA_TABLE = [
  DataTable,
  TableCell,
  TableRowActions,
  TablePhoneRow,
  TableEmpty,
] as const;
