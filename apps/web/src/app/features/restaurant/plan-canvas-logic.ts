import {
  PLAN_LIMITS,
  obstaclePolygon,
  pointInPolygon,
  rectToPolygon,
  rotate,
  round2,
  tableBody,
  type Obstacle,
  type ObstacleKind,
  type PlanData,
  type PlanIssue,
  type PlanPoint,
  type PlanRect,
  type Table,
  type TableShape,
  type Zone,
} from '@rayrecords/shared';

/**
 * Pure maths of the floor plan canvas (no Angular): the view (which part of the room is on screen
 * and at what zoom), the conversion between screen pixels and room metres, snapping, hit testing,
 * the undo stack and the transforms of the editor (move, rotate, resize, duplicate, delete, new
 * elements). The canvas and the editor store only wire these to the pointer and the keyboard.
 *
 * The SVG draws the room in metres (its `viewBox` is in metres), so the view is just the metre at
 * the top-left corner of the canvas and how many pixels a metre takes.
 */

// ---------------------------------------------------------------------------------------------
// View

export interface PlanView {
  /** The room point (metres) at the top-left corner of the canvas. */
  x: number;
  y: number;
  /** Pixels per metre. */
  scale: number;
}

export interface ScreenSize {
  width: number;
  height: number;
}

/** Zoom limits, in pixels per metre: a 100 m room fits a phone, a chair fills a laptop. */
export const MIN_SCALE = 4;
export const MAX_SCALE = 400;
/** One step of the zoom buttons (and of a wheel notch). */
export const ZOOM_STEP = 1.25;
/** Room left around the plan when it is fitted to the canvas, in pixels. */
export const FIT_MARGIN_PX = 24;
/** The same where something floats over the canvas: the zoom buttons; the pills and tools of the editor. */
export const VIEW_INSETS: Insets = { top: 60, right: 24, bottom: 24, left: 24 };
export const EDIT_INSETS: Insets = { top: 56, right: 24, bottom: 56, left: 72 };

/**
 * The parquet of the floor: straight planks, `PLANK_WIDTH_M` wide and `PLANK_LENGTH_M` long, each
 * row shifted by half a plank. Below `FLOOR_JOINTS_MIN_SCALE` pixels per metre the joints would be
 * under a pixel apart and shimmer, so the floor is drawn plain.
 */
export const PLANK_WIDTH_M = 0.15;
export const PLANK_LENGTH_M = 0.9;
export const FLOOR_JOINTS_MIN_SCALE = 20;

export const clampScale = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

/** The point of the room under a point of the canvas (pixels from its top-left corner). */
export function screenToPlan(view: PlanView, point: PlanPoint): PlanPoint {
  return { x: view.x + point.x / view.scale, y: view.y + point.y / view.scale };
}

/** Where a point of the room is drawn on the canvas, in pixels from its top-left corner. */
export function planToScreen(view: PlanView, point: PlanPoint): PlanPoint {
  return { x: (point.x - view.x) * view.scale, y: (point.y - view.y) * view.scale };
}

/** The SVG `viewBox` of a view on a canvas of `size` pixels. */
export function viewBox(view: PlanView, size: ScreenSize): string {
  const w = size.width / view.scale;
  const h = size.height / view.scale;
  return `${view.x} ${view.y} ${w} ${h}`;
}

/** The view that shows the whole room, centred in what `insets` leave free. */
export function fitView(
  room: Pick<PlanData, 'widthM' | 'depthM'>,
  size: ScreenSize,
  insets: Insets = {
    top: FIT_MARGIN_PX,
    right: FIT_MARGIN_PX,
    bottom: FIT_MARGIN_PX,
    left: FIT_MARGIN_PX,
  },
): PlanView {
  const usableW = Math.max(1, size.width - insets.left - insets.right);
  const usableH = Math.max(1, size.height - insets.top - insets.bottom);
  const scale = clampScale(Math.min(usableW / room.widthM, usableH / room.depthM));
  return {
    scale,
    x: room.widthM / 2 - (insets.left + usableW / 2) / scale,
    y: room.depthM / 2 - (insets.top + usableH / 2) / scale,
  };
}

/** Zooms by `factor` keeping the room point under `anchor` (canvas pixels) where it is. */
export function zoomAt(view: PlanView, factor: number, anchor: PlanPoint): PlanView {
  const scale = clampScale(view.scale * factor);
  const fixed = screenToPlan(view, anchor);
  return { scale, x: fixed.x - anchor.x / scale, y: fixed.y - anchor.y / scale };
}

/** Moves the view by a drag of `dx`, `dy` pixels (the room follows the pointer). */
export function panBy(view: PlanView, dx: number, dy: number): PlanView {
  return { ...view, x: view.x - dx / view.scale, y: view.y - dy / view.scale };
}

/**
 * The ruler under the canvas: the longest round length (1, 2 or 5 times a power of ten metres)
 * that takes at most `maxPx` pixels at this zoom, and its width in pixels.
 */
export function rulerLength(scale: number, maxPx = 120): { metres: number; px: number } {
  const target = maxPx / scale;
  const power = 10 ** Math.floor(Math.log10(target));
  const metres = [5, 2, 1].map((k) => k * power).find((m) => m <= target) ?? power;
  return { metres: round2(metres) || metres, px: metres * scale };
}

// ---------------------------------------------------------------------------------------------
// Snapping

/** The editor's grid: positions and sizes snap to 5 cm. */
export const SNAP_M = 0.05;
/** Arrow keys move 5 cm, with Shift 50 cm. */
export const NUDGE_M = 0.05;
export const NUDGE_BIG_M = 0.5;
/** One press of R (or a step of the rotate handle) turns 15°. */
export const ROTATE_STEP = 15;

/** `value` on the nearest multiple of `step` (with centimetre rounding, so 0.1 + 0.2 is 0.3). */
export function snap(value: number, step = SNAP_M): number {
  if (step <= 0) return round2(value);
  return round2(Math.round(value / step) * step);
}

/** An angle in [0, 360) on the nearest multiple of `step`. */
export function snapAngle(deg: number, step = ROTATE_STEP): number {
  const snapped = Math.round(deg / step) * step;
  return ((snapped % 360) + 360) % 360;
}

/** The angle (degrees, clockwise on screen, 0 = up) from `center` to `point`. */
export function angleTo(center: PlanPoint, point: PlanPoint): number {
  const deg = (Math.atan2(point.x - center.x, -(point.y - center.y)) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

// ---------------------------------------------------------------------------------------------
// Elements and hit testing

export type ElementKind = 'table' | 'obstacle' | 'zone';

/** How a table is doing at the time shown on the service screen. */
export type TableState = 'free' | 'reserved' | 'seated' | 'releasing';

/** Where a moved table stood before a layout suggestion. */
export interface CanvasGhost {
  tableId: string;
  x: number;
  y: number;
  rotation: number;
}

export interface ElementRef {
  kind: ElementKind;
  id: string;
}

/** What kind of element an id is in the plan, if any. */
export function kindOf(plan: PlanData, id: string): ElementKind | null {
  if (plan.tables.some((t) => t.id === id)) return 'table';
  if (plan.obstacles.some((o) => o.id === id)) return 'obstacle';
  if (plan.zones.some((z) => z.id === id)) return 'zone';
  return null;
}

/**
 * The element under a room point: tables first (they are drawn on top), then obstacles, then
 * zones; among each, the last one drawn wins. A point on a chair counts as its table.
 */
export function hitTest(plan: PlanData, point: PlanPoint, chairMarginM = 0.45): ElementRef | null {
  for (let i = plan.tables.length - 1; i >= 0; i--) {
    const t = plan.tables[i]!;
    // The table top grown by a chair's depth: clicking a chair picks its table.
    const grown = {
      ...t,
      widthM: t.widthM + 2 * chairMarginM,
      depthM: t.depthM + 2 * chairMarginM,
    };
    if (pointInPolygon(point, tableBody(grown))) return { kind: 'table', id: t.id };
  }
  for (let i = plan.obstacles.length - 1; i >= 0; i--) {
    const o = plan.obstacles[i]!;
    if (pointInPolygon(point, obstaclePolygon(o))) return { kind: 'obstacle', id: o.id };
  }
  for (let i = plan.zones.length - 1; i >= 0; i--) {
    const z = plan.zones[i]!;
    if (pointInPolygon(point, rectToPolygon(z.rect))) return { kind: 'zone', id: z.id };
  }
  return null;
}

/** The centre of an element and its turn: what the handles are drawn around. */
export function elementFrame(
  plan: PlanData,
  id: string,
): { center: PlanPoint; width: number; depth: number; rotation: number } | null {
  const table = plan.tables.find((t) => t.id === id);
  if (table) {
    return {
      center: { x: table.x, y: table.y },
      width: table.widthM,
      depth: table.depthM,
      rotation: table.shape === 'round' ? 0 : table.rotation,
    };
  }
  const rect = rectOf(plan, id);
  if (!rect) return null;
  const obstacle = plan.obstacles.find((o) => o.id === id);
  return {
    center: { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 },
    width: rect.w,
    depth: rect.h,
    rotation: obstacle?.rotation ?? 0,
  };
}

function rectOf(plan: PlanData, id: string): PlanRect | null {
  return (
    plan.obstacles.find((o) => o.id === id)?.rect ??
    plan.zones.find((z) => z.id === id)?.rect ??
    null
  );
}

/** Where the handles of a single selected element are: rotate above it, resize at a corner. */
export function handlePositions(
  plan: PlanData,
  id: string,
  offsetM = 0.5,
): { rotate: PlanPoint | null; resize: PlanPoint } | null {
  const frame = elementFrame(plan, id);
  if (!frame) return null;
  const { center, width, depth, rotation } = frame;
  const at = (local: PlanPoint) => {
    const p = rotate(local, rotation);
    return { x: center.x + p.x, y: center.y + p.y };
  };
  const kind = kindOf(plan, id);
  const table = plan.tables.find((t) => t.id === id);
  const rotatable = kind === 'obstacle' || (kind === 'table' && table?.shape !== 'round');
  return {
    rotate: rotatable ? at({ x: 0, y: -depth / 2 - offsetM }) : null,
    resize: at({ x: width / 2, y: depth / 2 }),
  };
}

// ---------------------------------------------------------------------------------------------
// The party written on a table

/** What the text takes, in metres: a letter, a figure and the « · » between name and number. */
const NOTE_LETTER_M = 0.115;
const NOTE_DIGIT_M = 0.125;
const NOTE_DOT_M = 0.17;
/** How far under the centre of the table the text reaches. */
const NOTE_BOTTOM_M = 0.24;

/** The width of a table where the party is written (the text stays level when the table turns). */
function noteWidth(table: Pick<Table, 'shape' | 'widthM' | 'depthM' | 'rotation'>): number {
  if (table.shape === 'round') {
    return 2 * Math.sqrt(Math.max(0, (table.widthM / 2) ** 2 - NOTE_BOTTOM_M ** 2));
  }
  const angle = (table.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  return Math.min(
    cos > 0.01 ? table.widthM / cos : Infinity,
    sin > 0.01 ? table.depthM / sin : Infinity,
  );
}

/**
 * The party of a table («Laura · 4») as it fits on it: whole, with the name cut («Lau… · 4») or,
 * when under three letters would be left, just its initial («L · 4»).
 */
export function fitNote(
  note: string,
  table: Pick<Table, 'shape' | 'widthM' | 'depthM' | 'rotation'>,
): string {
  const [name = '', party = ''] = note.split(' · ');
  const free = noteWidth(table) - 0.08 - (party ? NOTE_DOT_M + party.length * NOTE_DIGIT_M : 0);
  const letters = Math.floor(free / NOTE_LETTER_M);
  if (name.length <= letters) return note;
  // The ellipsis is as wide as a letter and a half.
  const kept = letters - 2;
  const short = kept >= 3 ? `${name.slice(0, kept)}…` : name.slice(0, 1);
  return party ? `${short} · ${party}` : short;
}

// ---------------------------------------------------------------------------------------------
// The popover next to the selection

/** A box on the canvas, in pixels from its top-left corner. */
export interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Room kept free at each edge of the canvas (the toolbar, the pills, the zoom buttons). */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type PopoverSide = 'right' | 'left' | 'below' | 'above';

export interface PopoverPlacement {
  /** Top-left corner of the popover, in canvas pixels. */
  left: number;
  top: number;
  /** Which side of the selection it stands on. */
  side: PopoverSide;
  /** Where the pointer of the card meets the selection: pixels along the card's near edge. */
  caret: number;
}

/** The popover's gap to the selection, and the room kept at the edges by default. */
export const POPOVER_GAP_PX = 12;
export const POPOVER_MARGIN_PX = 8;

/**
 * The box on screen round the elements of `ids` at the view `view`: a table counts with its chairs
 * (`chairMarginM` round its top), a turned element with its turned corners. `null` when none of the
 * ids is in the plan.
 */
export function selectionScreenBox(
  plan: PlanData,
  ids: readonly string[],
  view: PlanView,
  chairMarginM = 0.45,
): ScreenBox | null {
  let box: ScreenBox | null = null;
  for (const id of ids) {
    const frame = elementFrame(plan, id);
    if (!frame) continue;
    const table = plan.tables.some((t) => t.id === id);
    const halfW = frame.width / 2 + (table ? chairMarginM : 0);
    const halfD = frame.depth / 2 + (table ? chairMarginM : 0);
    const corners = [
      { x: -halfW, y: -halfD },
      { x: halfW, y: -halfD },
      { x: halfW, y: halfD },
      { x: -halfW, y: halfD },
    ].map((c) => {
      const p = rotate(c, frame.rotation);
      return planToScreen(view, { x: frame.center.x + p.x, y: frame.center.y + p.y });
    });
    for (const c of corners) {
      box = box
        ? {
            left: Math.min(box.left, c.x),
            top: Math.min(box.top, c.y),
            right: Math.max(box.right, c.x),
            bottom: Math.max(box.bottom, c.y),
          }
        : { left: c.x, top: c.y, right: c.x, bottom: c.y };
    }
  }
  return box;
}

/** `value` kept in [min, max - size]; a card longer than the room starts at `min` (or higher). */
function clampAxis(value: number, size: number, min: number, max: number, total: number): number {
  if (size > max - min) return Math.max(0, Math.min(min, total - size));
  return Math.min(Math.max(value, min), max - size);
}

/**
 * Where the popover of the selection goes: to its right if it fits, else to its left, below or
 * above, and when nothing fits on the side with most room, over the selection. It always stays
 * inside the canvas minus `insets`; along the side it is centred on the selection and slides to
 * stay inside. `null` when the selection is off screen (panned away): the popover hides.
 */
export function popoverPlacement(
  anchor: ScreenBox,
  size: ScreenSize,
  viewport: ScreenSize,
  options: { gap?: number; insets?: Partial<Insets> } = {},
): PopoverPlacement | null {
  const gap = options.gap ?? POPOVER_GAP_PX;
  const insets: Insets = {
    top: POPOVER_MARGIN_PX,
    right: POPOVER_MARGIN_PX,
    bottom: POPOVER_MARGIN_PX,
    left: POPOVER_MARGIN_PX,
    ...options.insets,
  };
  if (
    anchor.right < 0 ||
    anchor.bottom < 0 ||
    anchor.left > viewport.width ||
    anchor.top > viewport.height
  ) {
    return null;
  }
  const minX = insets.left;
  const maxX = viewport.width - insets.right;
  const minY = insets.top;
  const maxY = viewport.height - insets.bottom;
  const centerX = (anchor.left + anchor.right) / 2;
  const centerY = (anchor.top + anchor.bottom) / 2;
  const sideTop = clampAxis(centerY - size.height / 2, size.height, minY, maxY, viewport.height);
  const sideLeft = clampAxis(centerX - size.width / 2, size.width, minX, maxX, viewport.width);
  const caretY = (top: number) => Math.min(Math.max(centerY - top, 16), size.height - 16);
  const caretX = (left: number) => Math.min(Math.max(centerX - left, 16), size.width - 16);

  const right = anchor.right + gap;
  if (right + size.width <= maxX) {
    return { left: right, top: sideTop, side: 'right', caret: caretY(sideTop) };
  }
  const left = anchor.left - gap - size.width;
  if (left >= minX) return { left, top: sideTop, side: 'left', caret: caretY(sideTop) };
  const below = anchor.bottom + gap;
  if (below + size.height <= maxY) {
    return { left: sideLeft, top: below, side: 'below', caret: caretX(sideLeft) };
  }
  const above = anchor.top - gap - size.height;
  if (above >= minY) return { left: sideLeft, top: above, side: 'above', caret: caretX(sideLeft) };
  // Nothing fits: over the selection, on the side with more room.
  const roomRight = maxX - anchor.right;
  const roomLeft = anchor.left - minX;
  const side: PopoverSide = roomRight >= roomLeft ? 'right' : 'left';
  const x = clampAxis(side === 'right' ? right : left, size.width, minX, maxX, viewport.width);
  return { left: x, top: sideTop, side, caret: caretY(sideTop) };
}

/**
 * The next element to select from the keyboard or the toolbar: the table after the selected one in
 * plan order (`step` 1) or before it (`step` -1), going round; the first or last when no table is
 * selected. `null` when the plan has no tables.
 */
export function cycleTable(
  plan: Pick<PlanData, 'tables'>,
  selection: readonly string[],
  step: 1 | -1 = 1,
): string | null {
  const n = plan.tables.length;
  if (n === 0) return null;
  const current = plan.tables.findIndex((t) => t.id === selection[selection.length - 1]);
  if (current < 0) return plan.tables[step === 1 ? 0 : n - 1]!.id;
  return plan.tables[(current + step + n) % n]!.id;
}

// ---------------------------------------------------------------------------------------------
// Transforms (each returns a new plan; the input is never changed)

const clampSize = (value: number) =>
  Math.min(PLAN_LIMITS.maxTableM, Math.max(PLAN_LIMITS.minTableM, value));

/**
 * Moves the elements of `ids` by `dx`, `dy` metres. With `snapStep`, the first element lands on the
 * grid and the others keep their distance to it (a group moves as a block).
 */
export function moveElements(
  plan: PlanData,
  ids: readonly string[],
  dx: number,
  dy: number,
  snapStep = 0,
): PlanData {
  if (ids.length === 0) return plan;
  let ddx = dx;
  let ddy = dy;
  if (snapStep > 0) {
    const lead = elementFrame(plan, ids[0]!);
    const leadRect = rectOf(plan, ids[0]!);
    if (lead) {
      // Tables snap by their centre, rectangles by their top-left corner (what the fields show).
      const ref = plan.tables.some((t) => t.id === ids[0])
        ? lead.center
        : { x: leadRect!.x, y: leadRect!.y };
      ddx = snap(ref.x + dx, snapStep) - ref.x;
      ddy = snap(ref.y + dy, snapStep) - ref.y;
    }
  }
  const set = new Set(ids);
  const moveRect = (r: PlanRect): PlanRect => ({
    ...r,
    x: round2(r.x + ddx),
    y: round2(r.y + ddy),
  });
  return {
    ...plan,
    tables: plan.tables.map((t) =>
      set.has(t.id) ? { ...t, x: round2(t.x + ddx), y: round2(t.y + ddy) } : t,
    ),
    obstacles: plan.obstacles.map((o) => (set.has(o.id) ? { ...o, rect: moveRect(o.rect) } : o)),
    zones: plan.zones.map((z) => (set.has(z.id) ? { ...z, rect: moveRect(z.rect) } : z)),
  };
}

/** Turns tables and obstacles of `ids` by `delta` degrees (each round its own centre). */
export function rotateElements(plan: PlanData, ids: readonly string[], delta: number): PlanData {
  const set = new Set(ids);
  const turn = (deg: number) => (((deg + delta) % 360) + 360) % 360;
  return {
    ...plan,
    tables: plan.tables.map((t) =>
      set.has(t.id) && t.shape !== 'round' ? { ...t, rotation: turn(t.rotation) } : t,
    ),
    obstacles: plan.obstacles.map((o) =>
      set.has(o.id) ? { ...o, rotation: turn(o.rotation) } : o,
    ),
  };
}

/** Sets the turn of an element (the rotate handle), snapped to 15° unless `free`. */
export function setRotation(plan: PlanData, id: string, deg: number, free = false): PlanData {
  const rotation = free ? round2(((deg % 360) + 360) % 360) : snapAngle(deg);
  return {
    ...plan,
    tables: plan.tables.map((t) => (t.id === id && t.shape !== 'round' ? { ...t, rotation } : t)),
    obstacles: plan.obstacles.map((o) => (o.id === id ? { ...o, rotation } : o)),
  };
}

/**
 * Resizes an element by its corner handle dragged to `point`: the size grows symmetrically around
 * the centre (so a turned element stays where it is), snapped to 5 cm unless `snapStep` is 0.
 * Tables keep within the table limits (a round one stays a circle); zones and obstacles keep at
 * least 10 cm.
 */
export function resizeElement(
  plan: PlanData,
  id: string,
  point: PlanPoint,
  snapStep = SNAP_M,
): PlanData {
  const frame = elementFrame(plan, id);
  if (!frame) return plan;
  const local = rotate(
    { x: point.x - frame.center.x, y: point.y - frame.center.y },
    -frame.rotation,
  );
  const s = (v: number) => (snapStep > 0 ? snap(v, snapStep) : round2(v));
  const w = s(Math.abs(local.x) * 2);
  const h = s(Math.abs(local.y) * 2);
  const table = plan.tables.find((t) => t.id === id);
  if (table) {
    const resized: Table =
      table.shape === 'round'
        ? (() => {
            const d = clampSize(s(Math.hypot(local.x, local.y) * Math.SQRT2));
            return { ...table, widthM: d, depthM: d };
          })()
        : table.shape === 'square'
          ? (() => {
              const side = clampSize(Math.max(w, h));
              return { ...table, widthM: side, depthM: side };
            })()
          : { ...table, widthM: clampSize(w), depthM: clampSize(h) };
    return { ...plan, tables: plan.tables.map((t) => (t.id === id ? resized : t)) };
  }
  const resizeRect = (r: PlanRect): PlanRect => {
    const nw = Math.max(0.1, w);
    const nh = Math.max(0.1, h);
    return {
      x: round2(frame.center.x - nw / 2),
      y: round2(frame.center.y - nh / 2),
      w: nw,
      h: nh,
    };
  };
  return {
    ...plan,
    obstacles: plan.obstacles.map((o) => (o.id === id ? { ...o, rect: resizeRect(o.rect) } : o)),
    zones: plan.zones.map((z) => (z.id === id ? { ...z, rect: resizeRect(z.rect) } : z)),
  };
}

/**
 * Removes the elements of `ids`. Combinations that named a removed table go too, and tables lose a
 * removed zone.
 */
export function deleteElements(plan: PlanData, ids: readonly string[]): PlanData {
  const set = new Set(ids);
  return {
    ...plan,
    tables: plan.tables
      .filter((t) => !set.has(t.id))
      .map((t) => (t.zoneId && set.has(t.zoneId) ? { ...t, zoneId: null } : t)),
    obstacles: plan.obstacles.filter((o) => !set.has(o.id)),
    zones: plan.zones.filter((z) => !set.has(z.id)),
    combos: plan.combos.filter((c) => !c.tableIds.some((id) => set.has(id))),
  };
}

/** Makes ids for new elements; tests pass a counter so results are predictable. */
export type IdMaker = (prefix: string) => string;

export const randomId: IdMaker = (prefix) =>
  `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** The smallest whole number not used as a table label: «1», then «2»... */
export function nextLabel(
  plan: Pick<PlanData, 'tables'>,
  taken: ReadonlySet<string> = new Set(),
): string {
  const used = new Set([...plan.tables.map((t) => t.label), ...taken]);
  for (let n = 1; ; n++) if (!used.has(String(n))) return String(n);
}

/**
 * Copies the elements of `ids` half a metre down and right, with new ids and (for tables) new
 * labels. Returns the plan and the ids of the copies (they become the selection).
 */
export function duplicateElements(
  plan: PlanData,
  ids: readonly string[],
  makeId: IdMaker = randomId,
  offsetM = 0.5,
): { plan: PlanData; ids: string[] } {
  const set = new Set(ids);
  const newIds: string[] = [];
  const labels = new Set<string>();
  const tables = plan.tables
    .filter((t) => set.has(t.id))
    .map((t): Table => {
      const label = nextLabel(plan, labels);
      labels.add(label);
      const id = makeId('t');
      newIds.push(id);
      return { ...t, id, label, x: round2(t.x + offsetM), y: round2(t.y + offsetM) };
    });
  const shift = (r: PlanRect): PlanRect => ({
    ...r,
    x: round2(r.x + offsetM),
    y: round2(r.y + offsetM),
  });
  const obstacles = plan.obstacles
    .filter((o) => set.has(o.id))
    .map((o): Obstacle => {
      const id = makeId('o');
      newIds.push(id);
      return { ...o, id, rect: shift(o.rect) };
    });
  const zones = plan.zones
    .filter((z) => set.has(z.id))
    .map((z): Zone => {
      const id = makeId('z');
      newIds.push(id);
      return { ...z, id, name: `${z.name} (copia)`.slice(0, 40), rect: shift(z.rect) };
    });
  return {
    plan: {
      ...plan,
      tables: [...plan.tables, ...tables],
      obstacles: [...plan.obstacles, ...obstacles],
      zones: [...plan.zones, ...zones],
    },
    ids: newIds,
  };
}

// ---------------------------------------------------------------------------------------------
// New elements

export interface TablePreset {
  id: string;
  label: string;
  shape: TableShape;
  widthM: number;
  depthM: number;
  seats: number;
}

/** The palette of the editor: common tables, sized as a restaurant buys them. */
export const TABLE_PRESETS: readonly TablePreset[] = [
  { id: 'round-2', label: 'Redonda 2', shape: 'round', widthM: 0.7, depthM: 0.7, seats: 2 },
  { id: 'round-4', label: 'Redonda 4', shape: 'round', widthM: 0.9, depthM: 0.9, seats: 4 },
  { id: 'square-2', label: 'Cuadrada 2', shape: 'square', widthM: 0.7, depthM: 0.7, seats: 2 },
  { id: 'square-4', label: 'Cuadrada 4', shape: 'square', widthM: 0.8, depthM: 0.8, seats: 4 },
  { id: 'rect-4', label: 'Rectangular 4', shape: 'rect', widthM: 1.2, depthM: 0.8, seats: 4 },
  { id: 'rect-6', label: 'Rectangular 6', shape: 'rect', widthM: 1.6, depthM: 0.8, seats: 6 },
  { id: 'rect-8', label: 'Rectangular 8', shape: 'rect', widthM: 2.2, depthM: 0.9, seats: 8 },
];

export const OBSTACLE_LABELS: Readonly<Record<ObstacleKind, string>> = {
  wall: 'Pared',
  column: 'Columna',
  bar: 'Barra',
  door: 'Puerta',
  other: 'Otro',
};

/** Default size of a new obstacle of each kind, in metres. */
const OBSTACLE_SIZES: Readonly<Record<ObstacleKind, { w: number; h: number }>> = {
  wall: { w: 2, h: 0.15 },
  column: { w: 0.4, h: 0.4 },
  bar: { w: 3, h: 0.7 },
  door: { w: 0.9, h: 0.1 },
  other: { w: 1, h: 1 },
};

/** A sensible minimum for a new table: half its seats less one, at least one. */
export const presetMinCovers = (seats: number) => Math.max(1, Math.ceil(seats / 2) - 1);

/** A new table of a preset centred at `at` (snapped), with the next free label. */
export function newTable(
  plan: PlanData,
  preset: Pick<TablePreset, 'shape' | 'widthM' | 'depthM' | 'seats'>,
  at: PlanPoint,
  makeId: IdMaker = randomId,
): Table {
  return {
    id: makeId('t'),
    label: nextLabel(plan),
    shape: preset.shape,
    widthM: preset.widthM,
    depthM: preset.shape === 'round' ? preset.widthM : preset.depthM,
    x: snap(at.x),
    y: snap(at.y),
    rotation: 0,
    seats: preset.seats,
    minCovers: presetMinCovers(preset.seats),
    maxCovers: preset.seats,
    zoneId: zoneAt(plan, at),
    joinable: preset.shape !== 'round',
    movable: true,
    accessible: false,
    vip: false,
    priority: 0,
  };
}

/** The zone a point falls in (the last drawn), or `null`. */
export function zoneAt(plan: Pick<PlanData, 'zones'>, at: PlanPoint): string | null {
  for (let i = plan.zones.length - 1; i >= 0; i--) {
    const r = plan.zones[i]!.rect;
    if (at.x >= r.x && at.x <= r.x + r.w && at.y >= r.y && at.y <= r.y + r.h) {
      return plan.zones[i]!.id;
    }
  }
  return null;
}

export function newObstacle(
  kind: ObstacleKind,
  at: PlanPoint,
  makeId: IdMaker = randomId,
): Obstacle {
  const { w, h } = OBSTACLE_SIZES[kind];
  return {
    id: makeId('o'),
    kind,
    rotation: 0,
    rect: { x: snap(at.x - w / 2), y: snap(at.y - h / 2), w, h },
  };
}

export function newZone(
  plan: PlanData,
  at: PlanPoint,
  color: string,
  makeId: IdMaker = randomId,
): Zone {
  const w = Math.min(4, plan.widthM);
  const h = Math.min(3, plan.depthM);
  return {
    id: makeId('z'),
    name: `Zona ${plan.zones.length + 1}`,
    color,
    rect: { x: snap(Math.max(0, at.x - w / 2)), y: snap(Math.max(0, at.y - h / 2)), w, h },
  };
}

/** Puts a table's numbers in order after an edit: covers within seats, min ≤ max, round = circle. */
export function normalizeTable(table: Table): Table {
  const seats = Math.min(PLAN_LIMITS.maxSeats, Math.max(1, Math.round(table.seats)));
  const maxCovers = Math.min(PLAN_LIMITS.maxSeats, Math.max(1, Math.round(table.maxCovers)));
  const minCovers = Math.min(maxCovers, Math.max(1, Math.round(table.minCovers)));
  const widthM = clampSize(round2(table.widthM));
  return {
    ...table,
    label: table.label.slice(0, PLAN_LIMITS.maxLabel),
    seats,
    maxCovers,
    minCovers,
    widthM,
    depthM: table.shape === 'round' ? widthM : clampSize(round2(table.depthM)),
    rotation: table.shape === 'round' ? 0 : table.rotation,
    priority: Math.min(PLAN_LIMITS.maxPriority, Math.max(0, Math.round(table.priority))),
  };
}

// ---------------------------------------------------------------------------------------------
// Selection and issues

/** A click on an element: alone it becomes the selection, with Shift it is added or taken out. */
export function toggleSelection(
  selection: readonly string[],
  id: string,
  additive: boolean,
): string[] {
  if (!additive) return [id];
  return selection.includes(id) ? selection.filter((s) => s !== id) : [...selection, id];
}

/** The ids of a selection that are tables, in plan order. */
export function selectedTables(plan: PlanData, selection: readonly string[]): Table[] {
  const set = new Set(selection);
  return plan.tables.filter((t) => set.has(t.id));
}

/** The dimension lines of the clearance warnings (where they were measured). */
export function clearanceLines(
  issues: readonly PlanIssue[],
): { from: PlanPoint; to: PlanPoint; label: string; ids: string[] }[] {
  return issues.flatMap((issue) =>
    issue.measure && issue.severity === 'warning'
      ? [
          {
            from: issue.measure.from,
            to: issue.measure.to,
            label: `${issue.measure.distanceM.toFixed(2).replace('.', ',')} m`,
            ids: issue.ids,
          },
        ]
      : [],
  );
}

// ---------------------------------------------------------------------------------------------
// Undo stack

export interface History<T> {
  past: readonly T[];
  present: T;
  future: readonly T[];
  /** The kind of the last change: two in a row with the same key (typing a label) merge into one. */
  mergeKey?: string;
}

export const HISTORY_LIMIT = 100;

export function historyOf<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

/** A new state: the old one goes to the past (unless it merges) and the redo branch is dropped. */
export function pushHistory<T>(history: History<T>, next: T, mergeKey?: string): History<T> {
  if (next === history.present) return history;
  if (mergeKey && history.mergeKey === mergeKey) {
    return { past: history.past, present: next, future: [], mergeKey };
  }
  const past = [...history.past, history.present].slice(-HISTORY_LIMIT);
  return { past, present: next, future: [], mergeKey };
}

export function undoHistory<T>(history: History<T>): History<T> {
  const previous = history.past[history.past.length - 1];
  if (previous === undefined) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redoHistory<T>(history: History<T>): History<T> {
  const next = history.future[0];
  if (next === undefined) return history;
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
  };
}

export const canUndo = (history: History<unknown>) => history.past.length > 0;
export const canRedo = (history: History<unknown>) => history.future.length > 0;
