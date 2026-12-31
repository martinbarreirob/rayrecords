import { describe, expect, it } from 'vitest';
import type { PlanData, RestaurantSettings, Table } from '../schemas/restaurant';
import { assignTables, stayOf, type AssignResult, type PlannerReservation } from './assign';
import { ASSIGN_BUDGET_MS } from './constants';
import { seatingOptions, tableSetKey, type SeatingOption } from './combos';
import { SETTINGS, bigScenario, plan, rect6, rng, table } from './test-fixtures';

/*
 * Adversarial checks of the table planner: an independent brute force over random small services
 * (combos, fixed and locked reservations, accessible needs, zones, VIP, previous tables, undersized
 * tables, stays touching exactly at the buffer edge), hard constraints on every output, determinism,
 * time on large services and degenerate inputs.
 */

const ACTIVE = new Set(['pending', 'confirmed', 'seated']);
const isFixedRef = (r: PlannerReservation) =>
  r.tableIds.length > 0 && (r.status === 'seated' || r.locked);

/** The objective of the spec (section 5), written apart from the implementation. */
function referenceCosts(p: PlanData, settings: RestaurantSettings, list: PlannerReservation[]) {
  const options = seatingOptions(p, settings);
  const w = settings.weights;
  const byIdx = (i: number) => p.tables[i]!;
  const active = list.filter((r) => ACTIVE.has(r.status));
  const fixed = active.filter(isFixedRef);
  const free = active.filter((r) => !isFixedRef(r));
  const idx = new Map(p.tables.map((t, i) => [t.id, i]));
  const fixedStays = fixed.map((r) => ({
    ...stayOf(r, settings.bufferMinutes),
    tables: r.tableIds.map((id) => idx.get(id)).filter((t): t is number => t !== undefined),
  }));
  const cost = (r: PlannerReservation, o: SeatingOption) => {
    let c = w.waste * (o.maxCovers - r.partySize) + w.join * (o.tables.length - 1);
    if (r.zoneId && o.tables.some((t) => byIdx(t).zoneId !== r.zoneId)) c += w.zone;
    for (const t of o.tables) {
      if (byIdx(t).accessible && !r.needs.accessible) c += w.special;
      if (byIdx(t).vip && !r.needs.vip) c += w.special;
    }
    if (r.tableIds.length > 0 && tableSetKey(r.tableIds) !== o.key) c += w.move;
    const bonus = (0.05 * o.tables.reduce((s, t) => s + byIdx(t).priority, 0)) / o.tables.length;
    return c - bonus;
  };
  const vars = free.map((r) => {
    const stay = stayOf(r, settings.bufferMinutes);
    const ok = (o: SeatingOption) =>
      (!r.needs.accessible || o.tables.some((t) => byIdx(t).accessible)) &&
      !fixedStays.some(
        (f) =>
          f.start < stay.end && stay.start < f.end && f.tables.some((t) => o.tables.includes(t)),
      );
    const normal = options
      .filter((o) => ok(o) && r.partySize >= o.minCovers && r.partySize <= o.maxCovers)
      .map((o) => ({ o, c: cost(r, o) }));
    const ceiling = normal.reduce((m, v) => Math.max(m, v.c), 0) + 1;
    const unseated = w.unseatedPerCover * r.partySize + (r.tableIds.length > 0 ? w.move : 0);
    const under = options
      .filter((o) => ok(o) && !o.combo && r.partySize < o.minCovers && r.partySize <= o.maxCovers)
      .map((o) => ({ o, c: Math.min(ceiling + cost(r, o), unseated * 0.9) }));
    return { r, stay, values: [...normal, ...under], unseated };
  });
  return { vars, options, fixed, free, cost };
}

function bruteForce(p: PlanData, settings: RestaurantSettings, list: PlannerReservation[]) {
  const { vars } = referenceCosts(p, settings, list);
  const order = [...vars.keys()];
  const minOf = vars.map((v) => Math.min(v.unseated, ...v.values.map((x) => x.c)));
  const suffix = new Array(vars.length + 1).fill(0);
  for (let i = vars.length - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + minOf[order[i]!]!;
  let best = Infinity;
  const chosen: (number[] | null)[] = vars.map(() => null);
  const go = (d: number, c: number) => {
    if (c + suffix[d] >= best - 1e-9) return;
    if (d === vars.length) {
      best = c;
      return;
    }
    const i = order[d]!;
    const v = vars[i]!;
    for (const { o, c: oc } of v.values) {
      const clash = chosen.some(
        (t, j) =>
          t &&
          vars[j]!.stay.start < v.stay.end &&
          v.stay.start < vars[j]!.stay.end &&
          t.some((x) => o.tables.includes(x)),
      );
      if (clash) continue;
      chosen[i] = o.tables;
      go(d + 1, c + oc);
      chosen[i] = null;
    }
    go(d + 1, c + v.unseated);
  };
  go(0, 0);
  return best;
}

/** The cost of the planner's own answer, recomputed with the reference objective. */
function costOfResult(
  p: PlanData,
  settings: RestaurantSettings,
  list: PlannerReservation[],
  result: AssignResult,
): number {
  const { vars } = referenceCosts(p, settings, list);
  let sum = 0;
  for (const v of vars) {
    const a = result.assignments.find((x) => x.reservationId === v.r.id);
    if (!a) {
      sum += v.unseated;
      continue;
    }
    const value = v.values.find((x) => x.o.key === tableSetKey(a.tableIds));
    if (!value) return NaN;
    sum += value.c;
  }
  return sum;
}

/** Hard rules on any output, with fixed reservations included in the overlap check. */
function hardViolations(
  p: PlanData,
  settings: RestaurantSettings,
  list: PlannerReservation[],
  result: AssignResult,
): string[] {
  const problems: string[] = [];
  const options = new Map(seatingOptions(p, settings).map((o) => [o.key, o]));
  const active = list.filter((r) => ACTIVE.has(r.status));
  const byId = new Map(active.map((r) => [r.id, r]));
  const seen = [
    ...result.assignments.map((a) => a.reservationId),
    ...result.unseated.map((u) => u.reservationId),
  ].sort();
  if (JSON.stringify(seen) !== JSON.stringify(active.map((r) => r.id).sort()))
    problems.push('not every active reservation reported exactly once');
  for (const a of result.assignments) {
    const r = byId.get(a.reservationId);
    if (!r) {
      problems.push(`unknown ${a.reservationId}`);
      continue;
    }
    if (isFixedRef(r)) {
      if (!a.fixed || tableSetKey(a.tableIds) !== tableSetKey(r.tableIds))
        problems.push(`fixed ${r.id} touched`);
      continue;
    }
    if (a.fixed) problems.push(`${r.id} marked fixed`);
    const o = options.get(tableSetKey(a.tableIds));
    if (!o) {
      problems.push(`${r.id} got ${a.tableIds} which is no enabled option`);
      continue;
    }
    if (r.partySize > o.maxCovers) problems.push(`${r.id} over capacity`);
    if (o.combo && r.partySize < o.minCovers) problems.push(`${r.id} below combo min`);
    if (r.needs.accessible && !o.tables.some((t) => p.tables[t]!.accessible))
      problems.push(`${r.id} accessible not honoured`);
  }
  for (let i = 0; i < result.assignments.length; i++) {
    for (let j = i + 1; j < result.assignments.length; j++) {
      const a = result.assignments[i]!;
      const b = result.assignments[j]!;
      if (a.fixed && b.fixed) continue;
      const sa = stayOf(byId.get(a.reservationId)!, settings.bufferMinutes);
      const sb = stayOf(byId.get(b.reservationId)!, settings.bufferMinutes);
      if (sa.start < sb.end && sb.start < sa.end && a.tableIds.some((t) => b.tableIds.includes(t)))
        problems.push(`${a.reservationId} and ${b.reservationId} share a table`);
    }
  }
  return problems;
}

/** A random small service. Tables in a row, some pushed together (combos), some hand combos. */
function randomInstance(seed: number): { p: PlanData; list: PlannerReservation[] } {
  const r = rng(seed);
  const nTables = r.int(2, 5);
  const tables: Table[] = [];
  let x = 1.5;
  for (let i = 0; i < nTables; i++) {
    const kind = r.int(0, 4);
    const touch = i > 0 && r.next() < 0.45 && tables[i - 1]!.shape !== 'round' && kind !== 3;
    const half = kind === 2 ? 0.8 : kind === 3 ? 0.45 : 0.4;
    const prevHalf = i === 0 ? 0 : tables[i - 1]!.widthM / 2;
    x += i === 0 ? 0 : touch ? prevHalf + half : prevHalf + half + 2.2;
    const extra: Partial<Table> = {
      label: String(i + 1),
      accessible: r.next() < 0.25,
      vip: r.next() < 0.15,
      zoneId: r.next() < 0.5 ? 'sala' : 'terraza',
      priority: r.int(0, 2),
      minCovers: r.next() < 0.2 ? r.int(2, 3) : 1,
    };
    const id = `t${i + 1}`;
    if (kind === 2) tables.push(rect6(id, x, 3, { ...extra, minCovers: extra.minCovers ?? 1 }));
    else if (kind === 3)
      tables.push(table(id, x, 3, { ...extra, shape: 'round', widthM: 0.9, depthM: 0.9 }));
    else tables.push(table(id, x, 3, { ...extra, seats: kind === 1 ? 2 : 4 }));
  }
  const combos: PlanData['combos'] = [];
  if (nTables >= 3 && r.next() < 0.35) {
    combos.push({
      id: 'm1',
      tableIds: ['t1', `t${nTables}`],
      minCovers: r.int(3, 5),
      maxCovers: r.int(6, 9),
      enabled: r.next() < 0.8,
    });
  }
  if (nTables >= 2 && r.next() < 0.2) {
    combos.push({ id: 'm2', tableIds: ['t1', 't2'], minCovers: 2, maxCovers: 7, enabled: false });
  }
  const p = plan(tables, { widthM: 30, combos });
  const nRes = r.int(1, 7);
  const statuses = ['confirmed', 'pending', 'seated', 'cancelled'] as const;
  // Times on a 15 minute grid with 90/105/75 min stays and 15 min buffer: many stays end exactly
  // where another starts.
  const list: PlannerReservation[] = [];
  for (let i = 0; i < nRes; i++) {
    const minute = 20 * 60 + r.int(0, 8) * 15;
    const status = statuses[r.next() < 0.75 ? 0 : r.int(1, 3)]!;
    const pick = tables[r.int(0, nTables - 1)]!;
    const hasTables = r.next() < 0.3;
    list.push({
      id: `s${seed}-${i}`,
      time: `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`,
      partySize: r.int(1, 10),
      durationMinutes: [75, 90, 105][r.int(0, 2)]!,
      status,
      tableIds: hasTables ? [pick.id] : [],
      locked: hasTables && r.next() < 0.5,
      needs: { accessible: r.next() < 0.15, vip: r.next() < 0.15 },
      zoneId: r.next() < 0.3 ? (r.next() < 0.5 ? 'sala' : 'terraza') : null,
    });
  }
  return { p, list };
}

const NO_CLOCK = { maxNodes: 50_000, timeBudgetMs: 60_000 };

describe('assignTables (tester): brute force over random small services', () => {
  it('matches the optimum of 600 random services and never breaks a hard rule', () => {
    let equal = 0;
    let worse = 0;
    let maxGap = 0;
    let claimedOptimalButWorse = 0;
    let reportedCostMismatch = 0;
    const worst: string[] = [];
    for (let seed = 1; seed <= 600; seed++) {
      const { p, list } = randomInstance(seed);
      const result = assignTables(p, SETTINGS, list, NO_CLOCK);
      expect(hardViolations(p, SETTINGS, list, result), `seed ${seed}`).toEqual([]);
      const best = bruteForce(p, SETTINGS, list);
      const mine = costOfResult(p, SETTINGS, list, result);
      if (Math.abs(mine - result.cost) > 1e-3) reportedCostMismatch++;
      if (mine <= best + 1e-6) equal++;
      else {
        worse++;
        maxGap = Math.max(maxGap, mine - best);
        if (result.optimal) claimedOptimalButWorse++;
        if (worst.length < 10) worst.push(`seed ${seed}: ${mine} vs ${best}`);
      }
    }
    console.info(
      `brute force: ${equal} optimal, ${worse} worse (max gap ${maxGap}); ${worst.join('; ')}`,
    );
    expect(reportedCostMismatch).toBe(0);
    expect(claimedOptimalButWorse).toBe(0);
    expect(worse).toBe(0);
  });

  it('also matches with the default (clocked) budget', () => {
    const worse: string[] = [];
    for (let seed = 1001; seed <= 1200; seed++) {
      const { p, list } = randomInstance(seed);
      const result = assignTables(p, SETTINGS, list);
      expect(hardViolations(p, SETTINGS, list, result), `seed ${seed}`).toEqual([]);
      const best = bruteForce(p, SETTINGS, list);
      if (result.cost > best + 1e-3)
        worse.push(`seed ${seed}: ${result.cost} vs ${best} (optimal flag ${result.optimal})`);
    }
    expect(worse).toEqual([]);
  });

  it('stays valid with custom weights (zero waste, heavy move, tiny unseated)', () => {
    const settings: RestaurantSettings = {
      ...SETTINGS,
      bufferMinutes: 0,
      weights: { waste: 0, join: 0, zone: 50, special: 0, move: 40, unseatedPerCover: 1 },
    };
    let worse = 0;
    for (let seed = 2001; seed <= 2150; seed++) {
      const { p, list } = randomInstance(seed);
      const result = assignTables(p, settings, list, NO_CLOCK);
      expect(hardViolations(p, settings, list, result), `seed ${seed}`).toEqual([]);
      if (costOfResult(p, settings, list, result) > bruteForce(p, settings, list) + 1e-6) worse++;
    }
    expect(worse).toBe(0);
  });
});

describe('assignTables (tester): buffer edges', () => {
  const p = plan([table('a', 2, 2)]);
  it('a stay ending exactly when the next starts shares the table', () => {
    // 20:00 + 90 + 15 = 21:45.
    const list = [
      { ...base('x', '20:00', 4), durationMinutes: 90 },
      { ...base('y', '21:45', 4), durationMinutes: 90 },
    ];
    const result = assignTables(p, SETTINGS, list);
    expect(result.unseated).toEqual([]);
  });
  it('one minute less of gap does not', () => {
    const list = [
      { ...base('x', '20:00', 4), durationMinutes: 91 },
      { ...base('y', '21:45', 4), durationMinutes: 90 },
    ];
    const result = assignTables(p, SETTINGS, list);
    expect(result.unseated).toHaveLength(1);
  });
  it('a free reservation never lands on a fixed one at the edge minus one', () => {
    const list = [
      { ...base('f', '20:00', 4), durationMinutes: 91, tableIds: ['a'], locked: true },
      { ...base('y', '21:45', 4), durationMinutes: 90 },
    ];
    const result = assignTables(p, SETTINGS, list);
    expect(result.unseated.map((u) => u.reservationId)).toEqual(['y']);
  });
});

function base(id: string, time: string, partySize: number): PlannerReservation {
  return {
    id,
    time,
    partySize,
    durationMinutes: 90,
    status: 'confirmed',
    tableIds: [],
    locked: false,
    needs: { accessible: false, vip: false },
    zoneId: null,
  };
}

describe('assignTables (tester): determinism', () => {
  it('the default call gives the same answer twice on a big service', () => {
    const { plan: p, reservations } = bigScenario(21);
    const a = assignTables(p, SETTINGS, reservations);
    const b = assignTables(p, SETTINGS, reservations);
    expect(b.cost).toBe(a.cost);
    expect(b.assignments).toEqual(a.assignments);
  });

  it('the default call gives the same answer on a machine three times slower', () => {
    // The node budget is meant to decide the result; the clock only as a safety stop.
    const { plan: p, reservations } = bigScenario(21);
    const fast = assignTables(p, SETTINGS, reservations);
    const slowClock = () => performance.now() * 3;
    const slow = assignTables(p, SETTINGS, reservations, { clock: slowClock });
    expect(slow.cost).toBe(fast.cost);
  });
});

/** A big room of `nTables` tables in rows (pairs pushed together) and `nRes` reservations. */
function hugeScenario(nTables: number, nRes: number, seed: number) {
  const r = rng(seed);
  const tables: Table[] = [];
  const perRow = 10;
  for (let i = 0; i < nTables; i++) {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    const pairX = Math.floor(col / 2) * 3.4 + (col % 2) * 0.8 + 1.5;
    tables.push(
      table(`t${i}`, pairX, 1.5 + row * 2.8, {
        label: String(i + 1),
        seats: i % 3 === 0 ? 2 : 4,
        accessible: i % 11 === 0,
        vip: i % 17 === 0,
        zoneId: row % 2 ? 'sala' : 'terraza',
      }),
    );
  }
  const list: PlannerReservation[] = [];
  for (let i = 0; i < nRes; i++) {
    const minute = 13 * 60 + r.int(0, 10) * 15;
    const party = [1, 2, 2, 3, 4, 5, 6, 8, 2, 4][r.int(0, 9)]!;
    list.push({
      id: `h${String(i).padStart(3, '0')}`,
      time: `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`,
      partySize: party,
      durationMinutes: party <= 2 ? 90 : 120,
      status: i % 13 === 0 ? 'seated' : 'confirmed',
      tableIds: i % 13 === 0 ? [`t${i % nTables}`] : [],
      locked: false,
      needs: { accessible: i % 19 === 0, vip: false },
      zoneId: i % 7 === 0 ? 'sala' : null,
    });
  }
  return { p: plan(tables, { widthM: 20, depthM: 3 + Math.ceil(nTables / perRow) * 2.8 }), list };
}

describe('assignTables (tester): determinism up to the safety stop of the clock', () => {
  it('100 tables × 300 reservations: same answer on a machine that barely makes it', () => {
    // Clocks of our own: with the real one the result would hang on how busy the machine is.
    const { p, list } = hugeScenario(100, 300, 100);
    let looks = 0;
    const fast = assignTables(p, SETTINGS, list, { clock: () => (looks++, 0) });
    expect(looks).toBeGreaterThan(100);
    // It ends just before the stop, at eight times the budget.
    const step = (ASSIGN_BUDGET_MS * 8 * 0.99) / looks;
    let now = 0;
    const slow = assignTables(p, SETTINGS, list, { clock: () => (now += step) });
    expect(slow.cost).toBe(fast.cost);
    expect(slow.assignments).toEqual(fast.assignments);
  });
});

describe('assignTables (tester): repeated runs of a clock-bound service', () => {
  it('100 tables × 300 reservations: five runs on the same machine give one answer', () => {
    const { p, list } = hugeScenario(100, 300, 100);
    const costs = new Set<number>();
    for (let i = 0; i < 5; i++) costs.add(assignTables(p, SETTINGS, list).cost);
    console.info(`five runs: ${[...costs].join(', ')}`);
    expect(costs.size).toBe(1);
  });
});

describe('assignTables (tester): what more budget would buy', () => {
  it('40×120 and 60×200: default budget against 20× the nodes (report only)', () => {
    for (const [name, p, list] of [
      ['bigScenario(7)', bigScenario(7).plan, bigScenario(7).reservations],
      ['huge 60×200', hugeScenario(60, 200, 60).p, hugeScenario(60, 200, 60).list],
    ] as const) {
      const quick = assignTables(p, SETTINGS, list);
      const long = assignTables(p, SETTINGS, list, { maxNodes: 1_000_000, timeBudgetMs: 60_000 });
      console.info(
        `${name}: default ${quick.cost} (${quick.stats.coversSeated} covers), 20x nodes ${long.cost} (${long.stats.coversSeated} covers), gap ${(((quick.cost - long.cost) / long.cost) * 100).toFixed(2)} %`,
      );
      expect(quick.cost).toBeGreaterThanOrEqual(long.cost - 1e-3);
    }
  });
});

describe('assignTables (tester): medium services against brute force', () => {
  it('10 to 12 reservations over 6 tables: optimal or close with the default budget', () => {
    const gaps: string[] = [];
    let optimalCount = 0;
    let total = 0;
    for (let seed = 5001; seed <= 5060; seed++) {
      const { p, list } = mediumInstance(seed);
      const result = assignTables(p, SETTINGS, list);
      expect(hardViolations(p, SETTINGS, list, result), `seed ${seed}`).toEqual([]);
      const best = bruteForce(p, SETTINGS, list);
      total++;
      if (result.cost <= best + 1e-3) optimalCount++;
      else gaps.push(`seed ${seed}: +${(result.cost - best).toFixed(2)} (flag ${result.optimal})`);
    }
    console.info(`medium: ${optimalCount}/${total} optimal; ${gaps.join('; ')}`);
    expect(gaps.filter((g) => g.includes('flag true'))).toEqual([]);
  });
});

function mediumInstance(seed: number) {
  const r = rng(seed);
  const tables: Table[] = [
    table('a', 2, 3, { label: '1', accessible: true }),
    table('b', 2.8, 3, { label: '2' }),
    table('c', 3.6, 3, { label: '3', seats: 2, zoneId: 'sala' }),
    rect6('d', 7, 3, { label: '4', minCovers: 2, vip: true }),
    rect6('e', 8.6, 3, { label: '5', minCovers: 2 }),
    table('f', 12, 3, { label: '6', shape: 'round', widthM: 0.9, depthM: 0.9, zoneId: 'sala' }),
  ];
  const p = plan(tables, { widthM: 20 });
  const n = r.int(10, 12);
  const list: PlannerReservation[] = Array.from({ length: n }, (_, i) => {
    const minute = 20 * 60 + r.int(0, 6) * 15;
    return {
      ...base(
        `m${seed}-${i}`,
        `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`,
        r.int(1, 10),
      ),
      durationMinutes: [60, 90, 105][r.int(0, 2)]!,
      needs: { accessible: r.next() < 0.1, vip: r.next() < 0.1 },
      zoneId: r.next() < 0.2 ? 'sala' : null,
      tableIds: r.next() < 0.2 ? [tables[r.int(0, 5)]!.id] : [],
    };
  });
  return { p, list };
}

describe('assignTables (tester): time on large services', () => {
  for (const [nTables, nRes] of [
    [40, 120],
    [60, 200],
    [100, 300],
  ] as const) {
    it(`${nTables} tables × ${nRes} reservations stays near the 250 ms budget`, () => {
      const { p, list } = hugeScenario(nTables, nRes, nTables);
      assignTables(p, SETTINGS, list); // warm up
      const started = performance.now();
      const result = assignTables(p, SETTINGS, list);
      const elapsed = performance.now() - started;
      console.info(
        `${nTables}×${nRes}: ${elapsed.toFixed(0)} ms, cost ${result.cost}, ${result.stats.coversSeated}/${result.stats.coversTotal}, optimal ${result.optimal}`,
      );
      // Fixed reservations may clash with each other in this generator; skip fixed pairs.
      expect(hardViolations(p, SETTINGS, list, result)).toEqual([]);
      expect(elapsed).toBeLessThan(400);
    });
  }
});

describe('assignTables (tester): degenerate inputs never throw', () => {
  const p = plan([table('a', 2, 2), table('b', 2.8, 2), rect6('c', 6, 2)]);
  const cases: [string, PlanData, PlannerReservation[]][] = [
    ['empty plan, no reservations', plan([]), []],
    ['party of 60', p, [base('x', '21:00', 60)]],
    ['duplicate ids', p, [base('x', '21:00', 4), base('x', '21:00', 2)]],
    ['outside any service', p, [base('x', '04:00', 2)]],
    ['crossing midnight', p, [{ ...base('x', '23:30', 4), durationMinutes: 150 }]],
    [
      'fixed overlap on the same table',
      p,
      [
        { ...base('x', '21:00', 4), tableIds: ['a'], locked: true },
        { ...base('y', '21:30', 4), tableIds: ['a'], status: 'seated' },
      ],
    ],
    ['fixed on a missing table', p, [{ ...base('x', '21:00', 4), tableIds: ['zz'], locked: true }]],
    [
      'all tables held by fixed parties',
      p,
      [
        { ...base('x', '21:00', 4), tableIds: ['a'], locked: true },
        { ...base('y', '21:00', 4), tableIds: ['b'], locked: true },
        { ...base('z', '21:00', 6), tableIds: ['c'], locked: true },
        base('w', '21:00', 2),
      ],
    ],
    [
      'zero-seat-like plan: every chair blocked',
      plan([table('a', 2, 2, { seats: 1 })]),
      [base('x', '21:00', 1)],
    ],
  ];
  for (const [name, plan_, list] of cases) {
    it(name, () => {
      expect(() =>
        assignTables(plan_, SETTINGS, list, { service: { start: '20:00', lastSeating: '22:45' } }),
      ).not.toThrow();
    });
  }

  it('duplicate reservation ids are both reported', () => {
    const list = [base('x', '21:00', 4), base('x', '21:00', 2)];
    const result = assignTables(p, SETTINGS, list);
    expect(result.assignments.length + result.unseated.length).toBe(2);
  });

  it('alternatives past midnight are never offered as early-morning times', () => {
    const one = plan([table('a', 2, 2)]);
    const list = [
      { ...base('f', '23:00', 4), tableIds: ['a'], locked: true },
      base('x', '23:30', 4),
    ];
    const result = assignTables(one, SETTINGS, list);
    for (const alt of result.unseated[0]!.alternatives) expect(alt >= '20:00').toBe(true);
  });

  it('a free reservation holding tables of a fixed one does not keep them', () => {
    const list = [
      { ...base('f', '21:00', 4), tableIds: ['a'], locked: true },
      { ...base('x', '21:00', 4), tableIds: ['a'] },
    ];
    const result = assignTables(p, SETTINGS, list);
    const x = result.assignments.find((a) => a.reservationId === 'x');
    expect(x?.tableIds).not.toEqual(['a']);
  });

  it('unseated for cost (a huge waste) is not explained as "all tables busy"', () => {
    // A party of 1 and only a 20-seat table with heavy waste weight: leaving it out is cheaper.
    const big = plan([table('a', 2, 2, { shape: 'rect', widthM: 4, depthM: 1.2, seats: 20 })]);
    const settings = { ...SETTINGS, weights: { ...SETTINGS.weights, waste: 10 } };
    const result = assignTables(big, settings, [base('x', '21:00', 1)]);
    if (result.unseated.length > 0) {
      expect(result.unseated[0]!.reason).not.toMatch(/están ocupadas/);
    }
  });
});

export { hardViolations, bruteForce, costOfResult, randomInstance };
