import {
  columnIcon,
  type BoardColumn,
  type CalendarEvent,
  type ColumnIcon,
  type FieldDef,
  type Item,
  type List,
  type ListTile,
} from '@rayrecords/shared';
import type { IconName } from '../../core/ui/tabler-icons.generated';
import type { MaxSpan, TileSize } from '../../core/ui/tile-grid/tile-layout';
import { columnHue, hueStyle, type Hue } from './board-logic';
import { sortEvents } from './events-logic';
import { formatField } from './field-format';
import { listIcon } from './settings-logic';

/**
 * Pure logic of the tiles of the lists mosaic: which ones there are, what each one previews at its
 * size and how far along a list is. No Angular or DOM, so it is tested without mounting anything.
 */

/** A tile is one or two cells per axis. */
export const LIST_MAX_SPAN: MaxSpan = { w: 2, h: 2 };
/** Height of a row of the mosaic, in px. Fixed, so a tile's content is designed for its size. */
export const TILE_ROW = 204;
/** How many of the first lists get a 2 x 2 tile while the user has not arranged anything. */
export const AUTO_LARGE = 2;

/**
 * The tiles to show: the saved arrangement without what no longer exists, then what it does not
 * mention (new lists) as small tiles at the end. With nothing saved the lists lay themselves out:
 * `ids` as they come (most recently edited first), the first ones big, `pinned` (the calendar's
 * list) right after them.
 */
export function resolveTiles(
  saved: readonly ListTile[],
  ids: readonly string[],
  pinned: string,
): ListTile[] {
  const known = new Set([...ids, pinned]);
  const kept = saved.filter((tile) => known.has(tile.id));
  if (kept.length === 0) {
    const large = ids.slice(0, AUTO_LARGE).map((id): ListTile => ({ id, w: 2, h: 2 }));
    const small = ids.slice(AUTO_LARGE).map((id): ListTile => ({ id, w: 1, h: 1 }));
    return [...large, { id: pinned, w: 1, h: 1 }, ...small];
  }
  const placed = new Set(kept.map((tile) => tile.id));
  const fresh = [...ids, pinned]
    .filter((id) => !placed.has(id))
    .map((id): ListTile => ({ id, w: 1, h: 1 }));
  return [...kept, ...fresh];
}

/** The three shapes a list has, each with its own previews. */
export type TileKind = 'board' | 'table' | 'simple';

export function tileKind(list: Pick<List, 'board' | 'fieldDefs'>): TileKind {
  return list.board ? 'board' : list.fieldDefs.length ? 'table' : 'simple';
}

/**
 * What fits in a tile, by its size (the rows of the grid have a fixed height, see `TILE_ROW`): a
 * short tile has room for two lines under its name and a tall one for nine.
 */
export const LINES_SHORT = 2;
export const LINES_TALL = 9;

/** Items (or events) a tile previews: as many lines as its height gives, in one column per cell. */
export function previewCount({ w, h }: TileSize): number {
  return (h === 2 ? LINES_TALL : LINES_SHORT) * w;
}

/** Rows of a table preview; a tall tile gives one line to the header. */
export function tableRowCount({ h }: TileSize): number {
  return h === 2 ? LINES_TALL - 1 : LINES_SHORT;
}

/** Fields of the list a table preview shows next to the title: one when narrow, three when wide. */
export function tableFields(fieldDefs: readonly FieldDef[], { w }: TileSize): FieldDef[] {
  return fieldDefs.slice(0, w === 2 ? 3 : 1);
}

/**
 * Cards under each column of a board preview. Only a tall tile has room for them: six per column
 * side by side (2 x 2), and stacked (1 x 2) fewer the more columns there are.
 */
export function boardCards({ w, h }: TileSize, columns: number): number {
  if (h === 1) return 0;
  if (w === 2) return 6;
  return columns <= 2 ? 3 : columns <= 3 ? 1 : 0;
}

/**
 * The icon that names a list and tells its type: the one chosen for it, else a board, a table or a
 * plain list by its shape.
 */
export function tileIcon(list: Pick<List, 'icon' | 'board' | 'fieldDefs'>): IconName {
  const byKind = { board: 'layout-kanban', table: 'table', simple: 'list' } as const;
  return listIcon(list.icon) ?? byKind[tileKind(list)];
}

export interface Progress {
  total: number;
  done: number;
  /** 0-100, rounded. */
  percent: number;
}

/** How many items are done. An empty list is at 0 %, not a division by zero. */
export function progressOf(items: readonly Pick<Item, 'doneAt'>[]): Progress {
  const total = items.length;
  const done = items.filter((item) => item.doneAt).length;
  return { total, done, percent: total ? Math.round((100 * done) / total) : 0 };
}

/** «5 de 12 hechos» / «1 de 1 hecho» / «Sin elementos». */
export function progressText({ total, done }: Progress): string {
  if (total === 0) return 'Sin elementos';
  return `${done} de ${total} ${done === 1 && total === 1 ? 'hecho' : 'hechos'}`;
}

export interface PreviewItem {
  id: string;
  title: string;
  done: boolean;
}

/** The first items of a list: what is still open first, then what is done (order kept). */
function firstItems(items: readonly Item[], limit: number): Item[] {
  const first = items.filter((item) => !item.doneAt).slice(0, limit);
  if (first.length < limit) {
    for (const item of items) {
      if (first.length === limit) break;
      if (item.doneAt) first.push(item);
    }
  }
  return first;
}

function toPreview(item: Item): PreviewItem {
  return { id: item.id, title: item.title, done: !!item.doneAt };
}

/** The first items of a list to show. */
export function previewItems(items: readonly Item[], limit: number): PreviewItem[] {
  return firstItems(items, limit).map(toPreview);
}

export interface PreviewRow extends PreviewItem {
  /** The value of each field shown, as text (`''` when the item has none). */
  values: string[];
}

/** The first items of a list with fields, each with the values of `fields`. */
export function previewRows(
  items: readonly Item[],
  fields: readonly FieldDef[],
  limit: number,
): PreviewRow[] {
  return firstItems(items, limit).map((item) => ({
    ...toPreview(item),
    values: fields.map((field) => formatField(field, item.extra[field.key])),
  }));
}

export interface ColumnPreview {
  key: string;
  label: string;
  icon: ColumnIcon;
  hue: Hue | 'custom';
  /** The `--hue` variables of an RGB colour; `null` for a named tone. */
  style: Record<string, string> | null;
  count: number;
  titles: string[];
}

/** Each board column with its card count and its first cards. */
export function boardPreview(
  columns: readonly BoardColumn[],
  items: readonly Item[],
  cards: number,
): ColumnPreview[] {
  const byColumn = new Map<string, Item[]>();
  for (const item of items) {
    if (!item.column) continue;
    const group = byColumn.get(item.column);
    if (group) group.push(item);
    else byColumn.set(item.column, [item]);
  }
  return columns.map((column, index) => {
    const inColumn = byColumn.get(column.key) ?? [];
    return {
      key: column.key,
      label: column.label,
      icon: columnIcon(column, index, columns.length),
      hue: columnHue(column.label, index, column.color),
      style: hueStyle(column.color),
      count: inColumn.length,
      titles: inColumn.slice(0, cards).map((item) => item.title),
    };
  });
}

/** What is still to come in the calendar, soonest first. */
export function upcomingEvents(
  events: readonly CalendarEvent[],
  today: string,
  limit: number,
): CalendarEvent[] {
  return sortEvents(
    events.filter((event) => event.date >= today),
    today,
  ).slice(0, limit);
}
