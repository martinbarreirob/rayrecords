/** Rows a page shows when the screen cannot be measured (a phone, where the page scrolls). */
export const DEFAULT_PAGE_SIZE = 20;
/** Fewest rows a page shows, so a small window still has a table worth looking at. */
export const MIN_PAGE_SIZE = 8;

/** The air a table leaves over its first row and under its last one (`--rows-pad`), in pixels. */
export function rowsPad(table: Element): number {
  return parseFloat(getComputedStyle(table).getPropertyValue('--rows-pad')) || 0;
}

/**
 * How many whole rows fit in `available` pixels when each is `rowHeight` tall. Never less than
 * `min` (`MIN_PAGE_SIZE` unless the screen asks for another): on a short window the page scrolls
 * rather than the table shrinking away. A screen that uses its own `min` must keep room for that
 * many rows, or the last one is cut.
 */
export function fitPageSize(available: number, rowHeight: number, min = MIN_PAGE_SIZE): number {
  if (!(rowHeight > 0) || !(available > 0)) return DEFAULT_PAGE_SIZE;
  // Half a pixel of slack: zoomed windows measure rows in fractions.
  return Math.max(min, Math.floor((available + 0.5) / rowHeight));
}
