import { computed, signal, type Signal } from '@angular/core';
import { readStored, writeStored } from '../../storage';

/** What a column is sorted by. An empty value (`null`, `undefined`, '') always goes last. */
export type SortValue = string | number | null | undefined;

export type SortDirection = 'asc' | 'desc';

export interface TableSort {
  id: string;
  direction: SortDirection;
}

export interface TableColumn<Row> {
  /** Names the column in the template and in what is remembered: do not change it later. */
  id: string;
  label: string;
  /** What the column is sorted by; without it its header is plain text. */
  sort?: (row: Row) => SortValue;
  /** Figures: aligned to the right, and the first press of the header puts the largest first. */
  numeric?: boolean;
  /** The first press puts the last one first, as a figure does (a date: the newest). */
  descFirst?: boolean;
  /** Pixels it takes in a window of a usual size; the room left or missing is shared by all. */
  width?: number;
  /** The least it shrinks to while there is room for the least of all of them. */
  minWidth?: number;
  /** `false` for the column a row cannot be told apart without: it is always there. */
  hideable?: boolean;
  /** Left out until the user asks for it. */
  hidden?: boolean;
}

export interface TableOptions<Row> {
  /** Where the choices of the user are remembered: `rayrecords.table.<id>`. */
  id: string;
  columns: readonly TableColumn<Row>[];
  /** The order until the user picks one; without it the rows stay as they are given. */
  sort?: TableSort;
  /** Lets the user drag the edge of a header: its column takes room from the ones after it, or gives it. */
  resizable?: boolean;
}

export const DEFAULT_COLUMN_WIDTH = 140;
export const MIN_COLUMN_WIDTH = 72;

/** What the user changed; anything not here is as the screen defines it. */
interface TableChoice {
  sort: TableSort | null;
  /** Columns shown (`true`) or hidden (`false`) against what the screen says. */
  shown: Readonly<Record<string, boolean>>;
  widths: Readonly<Record<string, number>>;
}

const NOTHING: TableChoice = { sort: null, shown: {}, widths: {} };

const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

const isEmpty = (value: SortValue): value is null | undefined =>
  value === null || value === undefined || value === '' || Number.isNaN(value);

interface Valued<Row> {
  row: Row;
  value: SortValue;
}

const valued = <Row>(rows: readonly Row[], valueOf: (row: Row) => SortValue): Valued<Row>[] =>
  rows.map((row) => ({ row, value: valueOf(row) }));

/** The order of two rows by their values, with the empty ones last whatever the direction. */
const byValue =
  (direction: SortDirection) =>
  ({ value: a }: Valued<unknown>, { value: b }: Valued<unknown>): number => {
    if (isEmpty(a) || isEmpty(b)) return Number(isEmpty(a)) - Number(isEmpty(b));
    const order =
      typeof a === 'number' && typeof b === 'number'
        ? a - b
        : collator.compare(String(a), String(b));
    return direction === 'asc' ? order : -order;
  };

/** `rows` by the value of each one, stable, with the empty values last whatever the direction. */
export function sortRows<Row>(
  rows: readonly Row[],
  valueOf: (row: Row) => SortValue,
  direction: SortDirection,
): Row[] {
  return valued(rows, valueOf)
    .sort(byValue(direction))
    .map(({ row }) => row);
}

/**
 * The state of a main table: its columns, which ones are shown, how wide and in what order the rows
 * go. It draws nothing: `<app-data-table>` and `<app-table-columns>` do. What the user chooses is
 * remembered in this browser.
 */
export class TableModel<Row> {
  readonly id: string;
  readonly columns: readonly TableColumn<Row>[];
  readonly resizable: boolean;
  private readonly defaultSort: TableSort | null;

  // What the user chose, each on its own: a drag changes the widths alone, and what depends on the
  // rest (the rows) is not worked out again.
  private readonly chosenSort = signal<TableSort | null>(null);
  private readonly shown = signal(NOTHING.shown);
  private readonly chosenWidths = signal(NOTHING.widths);
  /** The order the address asked for: it wins over the remembered one until the user picks another. */
  private readonly visitSort = signal<TableSort | null>(null);

  readonly sort: Signal<TableSort | null>;
  /** The columns on screen, in their order. Never empty. */
  readonly visible: Signal<readonly TableColumn<Row>[]>;
  /** The widths the user chose, in pixels, by column. */
  readonly widths = this.chosenWidths.asReadonly();
  /** Something is not as the screen defines it, so there is something to reset. */
  readonly customised: Signal<boolean>;

  constructor({ id, columns, sort, resizable = false }: TableOptions<Row>) {
    this.id = id;
    this.columns = columns;
    this.resizable = resizable;
    this.defaultSort = sort ?? null;
    this.change(this.read(), false);

    this.sort = computed(() => this.visitSort() ?? this.chosenSort() ?? this.defaultSort);
    this.visible = computed(() => {
      const shown = this.shown();
      const visible = columns.filter((column) => isShown(column, shown));
      return visible.length ? visible : columns.slice(0, 1);
    });
    this.customised = computed(() => {
      const chosen = this.chosenSort();
      return (
        this.visitSort() !== null ||
        (chosen !== null && !sameSort(chosen, this.defaultSort)) ||
        Object.keys(this.shown()).length > 0 ||
        Object.keys(this.widths()).length > 0
      );
    });
  }

  // Order

  /** A press on a header: it sorts by that column, or turns the order around if it already did. */
  toggleSort(id: string): void {
    const column = this.sortable(id);
    if (!column) return;
    const current = this.sort();
    const first: SortDirection = (column.descFirst ?? column.numeric) ? 'desc' : 'asc';
    const direction: SortDirection =
      current?.id !== id ? first : current.direction === 'asc' ? 'desc' : 'asc';
    this.visitSort.set(null);
    this.change({ sort: { id, direction } });
  }

  /** Which way a column orders the rows now; `null` when they go by another one. */
  directionOf({ id, sort }: TableColumn<Row>): SortDirection | null {
    const current = this.sort();
    return sort && current?.id === id ? current.direction : null;
  }

  /** The `aria-sort` of the header of a column. */
  ariaSort(column: TableColumn<Row>): 'ascending' | 'descending' | null {
    const direction = this.directionOf(column);
    return direction && (direction === 'asc' ? 'ascending' : 'descending');
  }

  /** An order asked for by a link: it applies now and what is remembered stays as it was. */
  sortForVisit(sort: TableSort): void {
    if (this.sortable(sort.id)) this.visitSort.set(sort);
  }

  sorted(rows: readonly Row[]): readonly Row[] {
    const sort = this.sort();
    const valueOf = sort && this.sortable(sort.id)?.sort;
    return valueOf ? sortRows(rows, valueOf, sort.direction) : rows;
  }

  /** The first of `sorted(rows)`, without sorting them all. */
  first(rows: readonly Row[]): Row | undefined {
    const sort = this.sort();
    const valueOf = sort && this.sortable(sort.id)?.sort;
    if (!valueOf || !rows.length) return rows[0];
    const compare = byValue(sort.direction);
    return valued(rows, valueOf).reduce((first, row) => (compare(row, first) < 0 ? row : first))
      .row;
  }

  // Columns

  isVisible(id: string): boolean {
    return this.visible().some((column) => column.id === id);
  }

  /** Whether the column can be shown or hidden now: the last one left cannot go. */
  canToggle(id: string): boolean {
    const column = this.columns.find((other) => other.id === id);
    if (!column || column.hideable === false) return false;
    return !this.isVisible(id) || this.visible().length > 1;
  }

  toggleColumn(id: string): void {
    if (!this.canToggle(id)) return;
    const show = !this.isVisible(id);
    const column = this.columns.find((other) => other.id === id)!;
    const shown = { ...this.shown() };
    // Back to what the screen says, there is nothing to remember.
    if (show === !!column.hidden) shown[id] = show;
    else delete shown[id];
    this.change({ shown });
  }

  // Widths

  /** The least a column can be given. */
  least({ minWidth }: TableColumn<Row>): number {
    return minWidth ?? MIN_COLUMN_WIDTH;
  }

  /**
   * Moves the right edge of a column by `delta` pixels, from the widths on screen (`now`, one per
   * visible column). The table keeps its width: what the column takes comes from the ones after it,
   * the nearest first, down to the least of each; what it gives goes to the next one. The ones
   * before it do not move. With `remember` off (a drag that goes on) nothing is written.
   */
  moveEdge(id: string, delta: number, now: readonly number[], remember = true): void {
    const columns = this.visible();
    const index = columns.findIndex((column) => column.id === id);
    if (!this.resizable || index < 0 || index >= columns.length - 1) return;
    const spare = (at: number) => Math.max(0, now[at]! - this.least(columns[at]!));
    const widths = [...now];
    if (delta > 0) {
      let left = delta;
      for (let at = index + 1; at < columns.length && left > 0; at++) {
        const taken = Math.min(left, spare(at));
        widths[at]! -= taken;
        left -= taken;
      }
      widths[index]! += delta - left;
    } else {
      const given = Math.min(-delta, spare(index));
      widths[index]! -= given;
      widths[index + 1]! += given;
    }
    const chosen = Object.fromEntries(columns.map((column, at) => [column.id, widths[at]!]));
    this.setWidths({ ...this.widths(), ...chosen }, remember);
  }

  /** Gives a column back its automatic width. */
  resetWidth(id: string): void {
    const widths = { ...this.widths() };
    delete widths[id];
    this.setWidths(widths);
  }

  /** Replaces every chosen width. */
  setWidths(widths: Readonly<Record<string, number>>, remember = true): void {
    if (!this.resizable) return;
    this.change({ widths: this.validWidths(widths) }, remember);
  }

  /** The room the visible columns ask for: under it their contents are cut. */
  readonly leastTotal = computed(() =>
    this.visible().reduce((sum, column) => sum + this.least(column), 0),
  );

  /**
   * The CSS width of each visible column, in order, for a box that is a size container and also
   * holds `extra` pixels of something else. Together they always take the whole box, never more: a
   * width, the user's or the screen's, is the share of the column. Each gets its least and its part
   * of the room left; when not even the least of all fits, they all give in proportion.
   */
  tracks(extra = 0): string[] {
    const widths = this.widths();
    const parts = this.visible().map((column) => {
      const min = this.least(column);
      const width = widths[column.id] ?? column.width ?? DEFAULT_COLUMN_WIDTH;
      return { min, more: Math.max(0, width - min) };
    });
    const least = parts.reduce((sum, { min }) => sum + min, 0);
    const more = parts.reduce((sum, part) => sum + part.more, 0);
    const room = `100cqw - ${least + extra}px`;
    return parts.map((part) => {
      const share = more ? part.more / more : 1 / parts.length;
      const give = part.min / least;
      return `calc(${part.min}px + max(0px, ${room}) * ${share.toFixed(4)} + min(0px, ${room}) * ${give.toFixed(4)})`;
    });
  }

  /** Order, columns and widths as the screen defines them. */
  reset(): void {
    this.visitSort.set(null);
    this.change(NOTHING);
  }

  private sortable(id: string): TableColumn<Row> | undefined {
    return this.columns.find((column) => column.id === id && column.sort);
  }

  private validWidths(widths: Readonly<Record<string, unknown>>): Record<string, number> {
    const valid: Record<string, number> = {};
    for (const column of this.columns) {
      const width = widths[column.id];
      if (typeof width !== 'number' || !Number.isFinite(width)) continue;
      valid[column.id] = Math.round(Math.max(this.least(column), width));
    }
    return valid;
  }

  // What is remembered

  private get key(): string {
    return `rayrecords.table.${this.id}`;
  }

  private change({ sort, shown, widths }: Partial<TableChoice>, remember = true): void {
    if (sort !== undefined) this.chosenSort.set(sort);
    if (shown) this.shown.set(shown);
    if (widths) this.chosenWidths.set(widths);
    if (!remember) return;
    const choice: TableChoice = {
      sort: this.chosenSort(),
      shown: this.shown(),
      widths: this.chosenWidths(),
    };
    writeStored(this.key, JSON.stringify(choice));
  }

  /** Only what still makes sense is taken: the columns may have changed since it was written. */
  private read(): TableChoice {
    const stored = parseObject(readStored(this.key));
    const sort = asObject(stored['sort']);
    const { id, direction } = sort;
    const shown = asObject(stored['shown']);
    return {
      sort:
        typeof id === 'string' && (direction === 'asc' || direction === 'desc') && this.sortable(id)
          ? { id, direction }
          : null,
      shown: Object.fromEntries(
        this.columns
          .filter((column) => column.hideable !== false && shown[column.id] === !!column.hidden)
          .map((column) => [column.id, !!column.hidden]),
      ),
      widths: this.resizable ? this.validWidths(asObject(stored['widths'])) : {},
    };
  }
}

/** The usual way to make a table: `readonly table = createTable<Row>({ id, columns, sort })`. */
export function createTable<Row>(options: TableOptions<Row>): TableModel<Row> {
  return new TableModel(options);
}

function isShown<Row>(
  { id, hidden, hideable }: TableColumn<Row>,
  shown: Readonly<Record<string, boolean>>,
): boolean {
  return hideable === false || (shown[id] ?? !hidden);
}

function sameSort(a: TableSort, b: TableSort | null): boolean {
  return a.id === b?.id && a.direction === b.direction;
}

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function parseObject(text: string | null): Record<string, unknown> {
  try {
    return asObject(JSON.parse(text ?? ''));
  } catch {
    return {};
  }
}
