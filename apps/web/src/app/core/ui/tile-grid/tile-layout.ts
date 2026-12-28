/**
 * Pure logic of an arrangement of tiles: a grid of columns and equal rows where each tile takes
 * some cells per axis. The arrangement is only an ordered list of tiles with a size; the grid packs
 * them (each one in the first gap it fits, like `grid-auto-flow: dense`), so moving or resizing one
 * makes the rest flow into the room there is. No Angular or DOM.
 */

import { moveItem } from '../../move-item';

/** What the packing needs of a tile, whatever it shows. */
export interface GridTile {
  id: string;
  w: number;
  h: number;
}

/** The most cells a tile takes on each axis. */
export interface MaxSpan {
  w: number;
  h: number;
}

/** The most columns of the grid. */
export const GRID_COLUMNS = 4;
/**
 * The width the grid needs, in px, for four columns and for three: under it a tile gets too narrow
 * to read its names. The skeletons have the same numbers (`_mosaic-grid.scss`).
 */
const FOUR_COLUMNS = 1000;
const THREE_COLUMNS = 760;

export type TileSize = Pick<GridTile, 'w' | 'h'>;

export interface Cell {
  col: number;
  row: number;
}

/** A tile with its place in the grid (column and row, from 0). */
export type Placed<T extends GridTile> = T & Cell;

/** Columns a grid this wide has room for (a phone, with one, is up to who asks). */
export function columnsFor(width: number): number {
  return width >= FOUR_COLUMNS ? GRID_COLUMNS : width >= THREE_COLUMNS ? 3 : 2;
}

/** A span that fits: a whole number of cells from one to `max`. */
function span(value: number, max: number): number {
  return Math.min(max, Math.max(1, Math.round(value)));
}

/**
 * Where each tile goes: in order, each in the first gap (row by row, left to right) it fits in. A
 * tile wider than the grid is cut to its width.
 */
export function packTiles<T extends GridTile>(tiles: readonly T[], columns: number): Placed<T>[] {
  const taken: boolean[][] = [];
  const free = (col: number, row: number, w: number, h: number): boolean => {
    for (let r = row; r < row + h; r++) {
      for (let c = col; c < col + w; c++) if (taken[r]?.[c]) return false;
    }
    return true;
  };
  return tiles.map((tile) => {
    const w = Math.min(tile.w, columns);
    for (let row = 0; ; row++) {
      for (let col = 0; col + w <= columns; col++) {
        if (!free(col, row, w, tile.h)) continue;
        for (let r = row; r < row + tile.h; r++) {
          const line = (taken[r] ??= []);
          for (let c = col; c < col + w; c++) line[c] = true;
        }
        return { ...tile, w, col, row };
      }
    }
  });
}

/**
 * The arrangement with tile `id` dropped as near `target` as the packing allows: every place in
 * the order is tried and the one that leaves the tile closest to the cell wins. A tie keeps the
 * tile where it is (so a drag does not flicker between equal places), then the earliest place.
 */
export function moveTile<T extends GridTile>(
  tiles: readonly T[],
  id: string,
  target: Cell,
  columns: number,
): T[] {
  const from = tiles.findIndex((tile) => tile.id === id);
  const moving = tiles[from];
  if (!moving) return [...tiles];
  const others = tiles.filter((tile) => tile.id !== id);
  let best = from;
  let bestDistance = Infinity;
  for (let index = 0; index <= others.length; index++) {
    const order = [...others.slice(0, index), moving, ...others.slice(index)];
    const at = packTiles(order, columns).find((tile) => tile.id === id)!;
    const distance = Math.hypot(at.col - target.col, at.row - target.row);
    if (distance < bestDistance || (distance === bestDistance && index === from)) {
      best = index;
      bestDistance = distance;
    }
  }
  return [...others.slice(0, best), moving, ...others.slice(best)];
}

/** The arrangement with tile `id` one place earlier (`-1`) or later (`1`) in the order. */
export function shiftTile<T extends GridTile>(tiles: readonly T[], id: string, by: -1 | 1): T[] {
  const from = tiles.findIndex((tile) => tile.id === id);
  return moveItem(tiles, from, from + by);
}

/** The arrangement with tile `id` at another size (cut to between one cell and `max` per axis). */
export function resizeTile<T extends GridTile>(
  tiles: readonly T[],
  id: string,
  size: TileSize,
  max: MaxSpan,
): T[] {
  return tiles.map((tile) =>
    tile.id === id ? { ...tile, w: span(size.w, max.w), h: span(size.h, max.h) } : tile,
  );
}

/** True when both arrangements have the same tiles, in the same order, at the same sizes. */
export function sameTiles(a: readonly GridTile[], b: readonly GridTile[]): boolean {
  return (
    a.length === b.length &&
    a.every((tile, i) => tile.id === b[i]!.id && tile.w === b[i]!.w && tile.h === b[i]!.h)
  );
}

/** The measures of the grid on screen, in px. */
export interface GridMetrics {
  columns: number;
  /** Width of one column. */
  cell: number;
  row: number;
  gap: number;
}

export function gridMetrics(width: number, columns: number, gap: number, row: number): GridMetrics {
  return { columns, cell: (width - gap * (columns - 1)) / columns, row, gap };
}

/** Top-left corner of a cell, from the top-left corner of the grid. */
export function cellOrigin(cell: Cell, m: GridMetrics): { x: number; y: number } {
  return { x: cell.col * (m.cell + m.gap), y: cell.row * (m.row + m.gap) };
}

/** The cell whose corner is nearest to a point of the grid (for a tile `w` columns wide). */
export function cellNear(point: { x: number; y: number }, w: number, m: GridMetrics): Cell {
  const col = Math.round(point.x / (m.cell + m.gap));
  const row = Math.round(point.y / (m.row + m.gap));
  return {
    col: Math.min(Math.max(0, m.columns - Math.min(w, m.columns)), Math.max(0, col)),
    row: Math.max(0, row),
  };
}

/**
 * The size a tile takes when its corner is dragged by (`dx`, `dy`) from the size it started with:
 * a cell more once the pointer is half a cell beyond, from one cell to `max` per axis.
 */
export function sizeAfterDrag(
  start: TileSize,
  dx: number,
  dy: number,
  m: GridMetrics,
  max: MaxSpan,
): TileSize {
  return {
    w: span(start.w + dx / (m.cell + m.gap), Math.min(max.w, m.columns)),
    h: span(start.h + dy / (m.row + m.gap), max.h),
  };
}

/** «2 × 1»: columns by rows. */
export function sizeLabel({ w, h }: TileSize): string {
  return `${w} × ${h}`;
}
