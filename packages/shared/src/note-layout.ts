import { DONE_VISIBLE_MS, NOTE_CARD_WIDTH, NOTE_COORD_MAX } from './note-constants';

/** Geometry and timing logic of the notes canvas. All pure functions, no DOM or Mongo. */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Estimated card height (the real height depends on the text). Only used to find free spots. */
export const CARD_ESTIMATED_HEIGHT = 104;
/** Free space kept between two things of the canvas. */
export const NOTE_GAP = 16;
/** Free space kept between what is dragged and the border of the canvas. */
export const NOTE_EDGE = 8;
const MARGIN = 24;
const CANVAS_WIDTH = 1_240;

/** Are two rectangles closer than the gaps? With none, do they overlap: touching does not count. */
export function closer(a: Rect, b: Rect, gapX: number, gapY: number): boolean {
  return (
    a.x < b.x + b.w + gapX &&
    b.x < a.x + a.w + gapX &&
    a.y < b.y + b.h + gapY &&
    b.y < a.y + a.h + gapY
  );
}

/**
 * First free spot, scanning rows left to right and top to bottom. `occupied` are the rectangles in
 * canvas coordinates (loose cards and groups). `canvasWidth` is the usable canvas width (1240 px by
 * default; the web app passes the real window width). Never fails: if the whole canvas were full,
 * the card goes at the end.
 */
export function nextFreePosition(
  occupied: readonly Rect[],
  size: { w: number; h: number } = { w: NOTE_CARD_WIDTH, h: CARD_ESTIMATED_HEIGHT },
  canvasWidth: number = CANVAS_WIDTH,
): Point {
  const stepX = size.w + NOTE_GAP;
  const stepY = size.h + NOTE_GAP;
  // Even if the window is narrower than a card, one column always fits.
  const width = Math.min(NOTE_COORD_MAX, Math.max(canvasWidth, MARGIN + size.w));
  const lastY = Math.max(MARGIN, ...occupied.map((r) => r.y + r.h)) + stepY;

  for (let y = MARGIN; y <= Math.min(lastY, NOTE_COORD_MAX); y += stepY) {
    for (let x = MARGIN; x + size.w <= width; x += stepX) {
      const candidate = { x, y, w: size.w, h: size.h };
      if (!occupied.some((r) => closer(candidate, r, NOTE_GAP, NOTE_GAP))) return { x, y };
    }
  }
  return { x: MARGIN, y: Math.min(lastY, NOTE_COORD_MAX) };
}

export interface Placeable extends Rect {
  id: string;
}

export interface Placement {
  id: string;
  x: number;
  y: number;
}

/** Two items whose y differs by less than this are read as the same row. */
const ROW_TOLERANCE = Math.round(CARD_ESTIMATED_HEIGHT / 2);

/**
 * Reading order: top to bottom and, within each row, left to right. A row groups items that start at
 * almost the same height (less than half a card from the first one), so two notes that look aligned
 * are not ordered by a few pixels.
 */
export function readingOrder<T extends Point>(items: readonly T[]): T[] {
  const byY = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: T[][] = [];
  let anchor = 0;
  for (const item of byY) {
    const row = rows[rows.length - 1];
    if (row && item.y - anchor < ROW_TOLERANCE) {
      row.push(item);
    } else {
      rows.push([item]);
      anchor = item.y;
    }
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x || a.y - b.y));
}

/**
 * Clean grid for the "Ordenar" (sort) action: places the items (loose cards and groups, with their
 * real or estimated height) in rows left to right and top to bottom, following their current reading
 * order. It keeps the standard margin and gap, nothing overlaps (each row is as tall as its tallest
 * item) and, if the canvas is narrower than the widest item, there is a single column.
 */
export function arrangeInGrid(items: readonly Placeable[], canvasWidth: number): Placement[] {
  const widest = items.reduce((max, item) => Math.max(max, item.w), 0);
  const width = Math.min(NOTE_COORD_MAX, Math.max(canvasWidth, MARGIN * 2 + widest));
  const placements: Placement[] = [];
  let x = MARGIN;
  let y = MARGIN;
  let rowHeight = 0;

  for (const item of readingOrder(items)) {
    if (x > MARGIN && x + item.w > width - MARGIN) {
      x = MARGIN;
      y += rowHeight + NOTE_GAP;
      rowHeight = 0;
    }
    placements.push({ id: item.id, x: clampCoord(x), y: clampCoord(y) });
    x += item.w + NOTE_GAP;
    rowHeight = Math.max(rowHeight, item.h);
  }
  return placements;
}

/** Coordinates of a card inside a group -> canvas coordinates. */
export function toAbsolute(point: Point, group: Point): Point {
  return { x: point.x + group.x, y: point.y + group.y };
}

export function clampCoord(value: number): number {
  return Math.min(NOTE_COORD_MAX, Math.max(0, Math.round(value)));
}

/** Smallest rectangle containing all of them. Returns `null` if there are none. */
export function boundingBox(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    w: Math.max(...rects.map((r) => r.x + r.w)) - x,
    h: Math.max(...rects.map((r) => r.y + r.h)) - y,
  };
}

/**
 * Where everything goes so that nothing is on top of anything: read from top to bottom, what would
 * touch something already placed is pushed down until it clears it by NOTE_GAP. Things side by side
 * but closer than that are moved apart sideways, unless something else is in the way. What already
 * fits does not move, so settling twice changes nothing.
 */
export function settle(items: readonly Placeable[]): Map<string, Rect> {
  const placed = new Map<string, Rect>();
  for (const { id, x, y, w, h } of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const rect = { x, y, w, h };
    const above = [...placed.values()].filter((r) => x < r.x + r.w && r.x < x + w);
    for (let hit; (hit = above.find((r) => closer(rect, r, 0, NOTE_GAP)));) {
      rect.y = hit.y + hit.h + NOTE_GAP;
    }
    placed.set(id, rect);
  }
  // Each step moves one thing to a free place, so there are fewer too close and it ends.
  const rects = [...placed.values()];
  for (let moved = true; moved;) {
    moved = rects.some((rect) => {
      const near = (at: Rect) => rects.find((r) => r !== rect && closer(at, r, NOTE_GAP, NOTE_GAP));
      const beside = near(rect);
      if (!beside) return false;
      const x = rect.x < beside.x ? beside.x - rect.w - NOTE_GAP : beside.x + beside.w + NOTE_GAP;
      if (x < 0 || near({ ...rect, x })) return false;
      rect.x = x;
      return true;
    });
  }
  return placed;
}

/**
 * Moves `parts` together among `obstacles`: the function it returns takes the offset wanted and
 * gives the nearest one that keeps NOTE_GAP from every obstacle and stays inside the canvas. Held
 * against something, the parts slide along it; wanted beyond it, they jump to the other side. With
 * no free place at all they stay where they were. The obstacles are worked out once, so asking on
 * every move of the pointer is cheap.
 */
export function freeMover(
  parts: readonly Rect[],
  obstacles: readonly Rect[],
  canvas: { w: number; h: number },
): (wanted: Point) => Point {
  const frame = boundingBox(parts);
  if (!frame) return (wanted) => wanted;
  const minX = NOTE_EDGE - frame.x;
  const minY = NOTE_EDGE - frame.y;
  // Something bigger than the canvas goes to its top left corner.
  const maxX = Math.max(minX, canvas.w - NOTE_EDGE - frame.w - frame.x);
  const maxY = Math.max(minY, canvas.h - NOTE_EDGE - frame.h - frame.y);
  /** Offsets that would bring a part too close to an obstacle; their borders are allowed. */
  const blocked = parts.flatMap((part) =>
    obstacles.map((o) => ({
      left: o.x - NOTE_GAP - part.w - part.x,
      right: o.x + o.w + NOTE_GAP - part.x,
      top: o.y - NOTE_GAP - part.h - part.y,
      bottom: o.y + o.h + NOTE_GAP - part.y,
    })),
  );
  const edges = [...new Set(blocked.flatMap((b) => [b.top, b.bottom]))].filter(
    (y) => y >= minY && y <= maxY,
  );

  return (wanted) => {
    const x = Math.min(maxX, Math.max(minX, Math.round(wanted.x)));
    const y = Math.min(maxY, Math.max(minY, Math.round(wanted.y)));
    let best: Point = { x: 0, y: 0 };
    let nearest = Infinity;
    // The nearest free place is at the height wanted or against the top or bottom of an obstacle.
    for (const row of [y, ...edges.sort((a, b) => Math.abs(a - y) - Math.abs(b - y))]) {
      const away = (row - y) ** 2;
      if (away >= nearest) break;
      const inRow = blocked.filter((b) => row > b.top && row < b.bottom);
      for (const side of ['left', 'right'] as const) {
        let at = x;
        for (let hit; (hit = inRow.find((b) => at > b.left && at < b.right));) at = hit[side];
        const distance = away + (at - x) ** 2;
        if (at >= minX && at <= maxX && distance < nearest) {
          nearest = distance;
          best = { x: at, y: row };
        }
      }
    }
    return best;
  };
}

/** The widest `box` can get from its left side before it reaches a neighbour or the border. */
export function widthLimit(box: Rect, obstacles: readonly Rect[], canvasWidth: number): number {
  const beside = obstacles.filter(
    (o) => o.x >= box.x + box.w && o.y < box.y + box.h + NOTE_GAP && box.y < o.y + o.h + NOTE_GAP,
  );
  return Math.min(canvasWidth - NOTE_EDGE, ...beside.map((o) => o.x - NOTE_GAP)) - box.x;
}

/** Is it still visible? Open cards always; done cards for 24 h after `doneAt`. */
export function isVisible(doneAt: string | null, now: number): boolean {
  if (doneAt === null) return true;
  return now - Date.parse(doneAt) < DONE_VISIBLE_MS;
}

/** Milliseconds left before a done card is hidden (0 if it already expired). */
export function remainingMs(doneAt: string, now: number): number {
  return Math.max(0, Date.parse(doneAt) + DONE_VISIBLE_MS - now);
}

/** "21 h", "35 min" or "menos de 1 min" (less than 1 min). */
export function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'menos de 1 min';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h`;
}

/**
 * Cards in a group are not placed freely: they are stacked one below the other. Their order comes
 * from `y` (then `x`, creation date and id), so existing data keeps a reasonable order without a
 * migration, and dropping a card at a point of the group leaves it there.
 */
export const STACK_STEP = 10;

export function stackOrder<T extends { id: string; x: number; y: number; createdAt: string }>(
  cards: readonly T[],
): T[] {
  return [...cards].sort(
    (a, b) =>
      a.y - b.y || a.x - b.x || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

/** `y` of position `index` in the stack (positions go in steps of STACK_STEP). */
export function stackY(index: number): number {
  return clampCoord(index * STACK_STEP);
}

/** `y` for a card added at the end of the stack. */
export function stackEndY(members: readonly { y: number }[]): number {
  return members.length === 0 ? 0 : clampCoord(Math.max(...members.map((m) => m.y)) + STACK_STEP);
}
