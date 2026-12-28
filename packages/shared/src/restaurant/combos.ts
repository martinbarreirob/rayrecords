import type { PlanData, RestaurantSettings, Table } from '../schemas/restaurant';
import {
  boxesNear,
  boxOf,
  chairPolygon,
  chairPositions,
  PLACEMENT_TOLERANCE_M,
  polygonsOverlap,
  tableBody,
  type Box,
  type Chair,
  type ChairSide,
  type PlanPoint,
  type Polygon,
} from './geometry';

/**
 * Which tables can be pushed together, and the seating options that gives: the tables alone and
 * their combinations. A combination is automatic when its tables are adjacent (they share an edge)
 * and can be overridden or added by hand in `plan.combos`.
 */

/** A table with its geometry worked out once. */
export interface TableModel {
  table: Table;
  index: number;
  body: Polygon;
  chairs: Chair[];
  chairPolygons: Polygon[];
  /** Around the table and its chairs. */
  box: Box;
}

export function tableModel(table: Table, index: number): TableModel {
  const body = tableBody(table);
  const chairs = chairPositions(table);
  const chairPolygons = chairs.map(chairPolygon);
  return { table, index, body, chairs, chairPolygons, box: boxOf([body, ...chairPolygons]) };
}

export function tableModels(plan: Pick<PlanData, 'tables'>): TableModel[] {
  return plan.tables.map(tableModel);
}

/** Two tables that share an edge: which side of each, the gap between them and the seats lost. */
export interface Adjacency {
  a: number;
  b: number;
  sideA: Exclude<ChairSide, 'around'>;
  sideB: Exclude<ChairSide, 'around'>;
  gap: number;
  /** Chairs of `a` (indices) on the joined edge, and of `b`. */
  lostA: number[];
  lostB: number[];
}

interface Edge {
  side: Exclude<ChairSide, 'around'>;
  p0: PlanPoint;
  p1: PlanPoint;
  /** Unit tangent (p0 → p1) and outward normal. */
  t: PlanPoint;
  n: PlanPoint;
  length: number;
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** The four edges of a square or rectangular table body, named like the chair sides. */
function edgesOf(body: Polygon): Edge[] {
  return SIDES.map((side, i) => {
    const p0 = body[i]!;
    const p1 = body[(i + 1) % 4]!;
    const length = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const t = { x: (p1.x - p0.x) / length, y: (p1.y - p0.y) / length };
    return { side, p0, p1, t, n: { x: t.y, y: -t.x }, length };
  });
}

const dot = (a: PlanPoint, b: PlanPoint) => a.x * b.x + a.y * b.y;
const sub = (a: PlanPoint, b: PlanPoint) => ({ x: a.x - b.x, y: a.y - b.y });

/** Part of an edge two tables must share to count as joined: 60 % of the shorter one. */
export const JOIN_MIN_OVERLAP = 0.6;
/** Tables at a joined edge may be this far into each other or apart beyond the join gap. */
const TOLERANCE = PLACEMENT_TOLERANCE_M;
/** The share rule is a threshold, not a touch: only rounding noise is forgiven. */
const SHARE_EPSILON = 1e-3;

/** Whether two rotations leave the edges parallel (they differ by a multiple of 90°). */
function parallel(a: number, b: number): boolean {
  const diff = (((a - b) % 90) + 90) % 90;
  return diff < 0.01 || diff > 89.99;
}

/**
 * Whether two tables are adjacent: both joinable, neither round, edges parallel, and two facing
 * edges no further apart than `joinGapM` that overlap along at least 60 % of the shorter one.
 * Returns which side of each is joined and the chairs that side loses (those standing on the
 * joined edge, within the other table's edge).
 */
export function findAdjacency(a: TableModel, b: TableModel, joinGapM: number): Adjacency | null {
  const ta = a.table;
  const tb = b.table;
  if (!ta.joinable || !tb.joinable || ta.shape === 'round' || tb.shape === 'round') return null;
  if (!parallel(ta.rotation, tb.rotation)) return null;
  if (!boxesNear(a.box, b.box, joinGapM + TOLERANCE)) return null;
  const edgesA = edgesOf(a.body);
  const edgesB = edgesOf(b.body);
  for (const ea of edgesA) {
    for (const eb of edgesB) {
      if (dot(ea.n, eb.n) > -0.999) continue;
      const gap = dot(sub(eb.p0, ea.p0), ea.n);
      if (gap < -TOLERANCE || gap > joinGapM + TOLERANCE) continue;
      // Both edges measured along a's edge, from its start.
      const a0 = 0;
      const a1 = ea.length;
      const b0 = dot(sub(eb.p0, ea.p0), ea.t);
      const b1 = dot(sub(eb.p1, ea.p0), ea.t);
      const lo = Math.max(a0, Math.min(b0, b1));
      const hi = Math.min(a1, Math.max(b0, b1));
      const shared = hi - lo;
      if (shared < JOIN_MIN_OVERLAP * Math.min(ea.length, eb.length) - SHARE_EPSILON) continue;
      const within = (chair: Chair, edge: Edge, otherFrom: number, otherTo: number) => {
        const along = dot(sub(chair, edge.p0), edge.t);
        return (
          along >= Math.min(otherFrom, otherTo) - 0.01 &&
          along <= Math.max(otherFrom, otherTo) + 0.01
        );
      };
      const lostA = a.chairs
        .filter((chair) => chair.side === ea.side && within(chair, ea, b0, b1))
        .map((chair) => chair.index);
      // a's edge measured along b's edge, for b's chairs.
      const aOnB0 = dot(sub(ea.p0, eb.p0), eb.t);
      const aOnB1 = dot(sub(ea.p1, eb.p0), eb.t);
      const lostB = b.chairs
        .filter((chair) => chair.side === eb.side && within(chair, eb, aOnB0, aOnB1))
        .map((chair) => chair.index);
      return { a: a.index, b: b.index, sideA: ea.side, sideB: eb.side, gap, lostA, lostB };
    }
  }
  return null;
}

/** Every adjacent pair of the plan, `a` < `b`. */
export function adjacencies(models: readonly TableModel[], joinGapM: number): Adjacency[] {
  const pairs: Adjacency[] = [];
  for (let i = 0; i < models.length; i++) {
    for (let j = i + 1; j < models.length; j++) {
      const adjacency = findAdjacency(models[i]!, models[j]!, joinGapM);
      if (adjacency) pairs.push(adjacency);
    }
  }
  return pairs;
}

/**
 * The chairs of each table that cannot be there: per table, the indices of those chairs. They are
 * not placed, not counted and never an overlap, so the table sold alone (and every combination with
 * it) has fewer seats.
 * - A chair under another table's top (a table pushed against it, flush or in a T or an L).
 * - In a group of tables pushed together (connected through `neighbours`), a chair standing on a
 *   chair of an earlier table of the plan: one of the two stays, the later table's goes. Between
 *   tables that are not together, colliding chairs are an overlap the plan check reports.
 */
export function blockedChairs(
  models: readonly TableModel[],
  neighbours?: readonly (readonly number[])[],
): Set<number>[] {
  const blocked = models.map((model) => {
    const set = new Set<number>();
    for (const other of models) {
      if (other === model || !boxesNear(model.box, other.box)) continue;
      model.chairPolygons.forEach((chair, index) => {
        if (polygonsOverlap(chair, other.body, PLACEMENT_TOLERANCE_M)) set.add(index);
      });
    }
    return set;
  });
  if (!neighbours) return blocked;
  const group = groupsOf(neighbours);
  for (let j = 0; j < models.length; j++) {
    const later = models[j]!;
    for (let i = 0; i < j; i++) {
      const earlier = models[i]!;
      if (group[i] !== group[j] || !boxesNear(earlier.box, later.box)) continue;
      later.chairPolygons.forEach((chair, index) => {
        if (blocked[j]!.has(index)) return;
        const collides = earlier.chairPolygons.some(
          (other, k) => !blocked[i]!.has(k) && polygonsOverlap(chair, other, PLACEMENT_TOLERANCE_M),
        );
        if (collides) blocked[j]!.add(index);
      });
    }
  }
  return blocked;
}

/** The connected group of each table in the adjacency graph (a label per table index). */
function groupsOf(neighbours: readonly (readonly number[])[]): number[] {
  const group = neighbours.map(() => -1);
  neighbours.forEach((_, start) => {
    if (group[start] !== -1) return;
    const stack = [start];
    group[start] = start;
    while (stack.length > 0) {
      for (const next of neighbours[stack.pop()!]!) {
        if (group[next] === -1) {
          group[next] = start;
          stack.push(next);
        }
      }
    }
  });
  return group;
}

/** What a table can seat alone: its chairs not blocked, never more than its `maxCovers`. */
export function singleCapacity(table: Table, blocked: ReadonlySet<number>): number {
  return Math.max(0, Math.min(table.maxCovers, table.seats - blocked.size));
}

export interface DerivedCombo {
  /** `auto:<ids>` for an automatic one, the manual entry's id otherwise. */
  id: string;
  tableIds: string[];
  minCovers: number;
  maxCovers: number;
  enabled: boolean;
  /** `auto`: from adjacency; `override`: automatic with values set by hand; `manual`: added by hand. */
  source: 'auto' | 'override' | 'manual';
  /** The capacity worked out from the chairs (also for overrides, to show next to the hand value). */
  seats: number;
}

/** A canonical key of a set of tables. */
export function tableSetKey(ids: readonly string[]): string {
  return [...ids].sort().join('+');
}

/** The geometry of a plan worked out once: models, adjacency and blocked chairs. */
export interface PlanModel {
  models: TableModel[];
  byId: Map<string, TableModel>;
  adjacency: Adjacency[];
  /** Neighbours of each table index. */
  neighbours: number[][];
  blocked: Set<number>[];
}

const lastModels = new WeakMap<object, { gap: number; model: PlanModel }>();

export function planModel(
  plan: Pick<PlanData, 'tables'>,
  settings: Pick<RestaurantSettings, 'joinGapM'>,
): PlanModel {
  // A plan is asked for its model several times on every step of a drag. Plans are never changed in
  // place, so its tables stand for it.
  const known = lastModels.get(plan.tables);
  if (known?.gap === settings.joinGapM) return known.model;
  const models = tableModels(plan);
  const adjacency = adjacencies(models, settings.joinGapM);
  const neighbours: number[][] = models.map(() => []);
  for (const pair of adjacency) {
    neighbours[pair.a]!.push(pair.b);
    neighbours[pair.b]!.push(pair.a);
  }
  const model: PlanModel = {
    models,
    byId: new Map(models.map((m) => [m.table.id, m])),
    adjacency,
    neighbours,
    blocked: blockedChairs(models, neighbours),
  };
  lastModels.set(plan.tables, { gap: settings.joinGapM, model });
  return model;
}

/**
 * The seats a set of tables has once pushed together: each member's chairs that are neither on an
 * edge joined to another member nor blocked by any table.
 */
export function comboSeats(model: PlanModel, indices: readonly number[]): number {
  const members = new Set(indices);
  const lost = new Map<number, Set<number>>(indices.map((i) => [i, new Set(model.blocked[i])]));
  for (const pair of model.adjacency) {
    if (!members.has(pair.a) || !members.has(pair.b)) continue;
    for (const chair of pair.lostA) lost.get(pair.a)!.add(chair);
    for (const chair of pair.lostB) lost.get(pair.b)!.add(chair);
  }
  let seats = 0;
  for (const i of indices) seats += model.models[i]!.table.seats - lost.get(i)!.size;
  return seats;
}

/** Connected sets of 2 to `maxSize` tables of the adjacency graph, each once, in plan order. */
export function connectedSets(neighbours: readonly number[][], maxSize: number): number[][] {
  const seen = new Set<string>();
  const result: number[][] = [];
  let frontier: number[][] = neighbours.map((_, i) => [i]);
  for (let size = 2; size <= maxSize; size++) {
    const next: number[][] = [];
    for (const set of frontier) {
      const members = new Set(set);
      for (const member of set) {
        for (const neighbour of neighbours[member]!) {
          if (members.has(neighbour)) continue;
          const grown = [...set, neighbour].sort((x, y) => x - y);
          const key = grown.join(',');
          if (seen.has(key)) continue;
          seen.add(key);
          next.push(grown);
          result.push(grown);
        }
      }
    }
    frontier = next;
  }
  return result;
}

/**
 * The combinations of a plan: automatic ones (connected sets of 2 to `maxComboTables` adjacent
 * joinable tables) with the hand entries of `plan.combos` applied on top. An entry with the same
 * tables as an automatic one overrides its covers and can disable it; an entry with other tables
 * adds a combination (tables moved together in practice even if the plan draws them apart).
 * Entries naming tables not in the plan are left out (the validation reports them).
 *
 * Capacity of an automatic one: the seats left once joined (see `comboSeats`); its minimum is one
 * more than the smallest member can seat alone, so a party that fits one table is not offered a join
 * first.
 */
export function deriveCombos(
  plan: Pick<PlanData, 'tables' | 'combos'>,
  settings: Pick<RestaurantSettings, 'joinGapM' | 'maxComboTables'>,
  model: PlanModel = planModel(plan, settings),
): DerivedCombo[] {
  const { models } = model;
  const order = (ids: string[]) =>
    [...ids].sort((x, y) => (model.byId.get(x)?.index ?? 0) - (model.byId.get(y)?.index ?? 0));
  const manualByKey = new Map(plan.combos.map((combo) => [tableSetKey(combo.tableIds), combo]));
  const result: DerivedCombo[] = [];
  const autoKeys = new Set<string>();

  for (const set of connectedSets(model.neighbours, settings.maxComboTables)) {
    const ids = set.map((i) => models[i]!.table.id);
    const key = tableSetKey(ids);
    autoKeys.add(key);
    const seats = comboSeats(model, set);
    const smallest = Math.min(
      ...set.map((i) => singleCapacity(models[i]!.table, model.blocked[i]!)),
    );
    const manual = manualByKey.get(key);
    if (manual) {
      result.push({
        id: manual.id,
        tableIds: ids,
        minCovers: manual.minCovers,
        maxCovers: manual.maxCovers,
        enabled: manual.enabled,
        source: 'override',
        seats,
      });
    } else {
      result.push({
        id: `auto:${ids.join('+')}`,
        tableIds: ids,
        minCovers: Math.min(smallest + 1, seats),
        maxCovers: seats,
        enabled: true,
        source: 'auto',
        seats,
      });
    }
  }

  for (const combo of plan.combos) {
    const key = tableSetKey(combo.tableIds);
    if (autoKeys.has(key)) continue;
    const members = combo.tableIds.map((id) => model.byId.get(id));
    if (members.some((m) => m === undefined)) continue;
    result.push({
      id: combo.id,
      tableIds: order(combo.tableIds),
      minCovers: combo.minCovers,
      maxCovers: combo.maxCovers,
      enabled: combo.enabled,
      source: 'manual',
      seats: comboSeats(
        model,
        members.map((m) => m!.index),
      ),
    });
  }
  return result;
}

/** One way to seat a party: a table alone or a combination. */
export interface SeatingOption {
  /** Canonical key of the tables (see `tableSetKey`). */
  key: string;
  tableIds: string[];
  /** Indices of the tables in the plan. */
  tables: number[];
  minCovers: number;
  maxCovers: number;
  combo: boolean;
}

/** Every option of a plan: each table alone (with the seats left by its neighbours) and every enabled combination. */
export function seatingOptions(
  plan: Pick<PlanData, 'tables' | 'combos'>,
  settings: Pick<RestaurantSettings, 'joinGapM' | 'maxComboTables'>,
  model: PlanModel = planModel(plan, settings),
): SeatingOption[] {
  const options: SeatingOption[] = [];
  for (const m of model.models) {
    const capacity = singleCapacity(m.table, model.blocked[m.index]!);
    if (capacity < 1) continue;
    options.push({
      key: m.table.id,
      tableIds: [m.table.id],
      tables: [m.index],
      minCovers: m.table.minCovers,
      maxCovers: capacity,
      combo: false,
    });
  }
  for (const combo of deriveCombos(plan, settings, model)) {
    if (!combo.enabled || combo.maxCovers < 1) continue;
    options.push({
      key: tableSetKey(combo.tableIds),
      tableIds: combo.tableIds,
      tables: combo.tableIds.map((id) => model.byId.get(id)!.index),
      minCovers: combo.minCovers,
      maxCovers: combo.maxCovers,
      combo: true,
    });
  }
  return options;
}
