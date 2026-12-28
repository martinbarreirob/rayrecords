import { describe, expect, it } from 'vitest';
import type { PlanIssue } from '@rayrecords/shared';
import {
  EDIT_INSETS,
  HISTORY_LIMIT,
  MAX_SCALE,
  MIN_SCALE,
  TABLE_PRESETS,
  angleTo,
  canRedo,
  canUndo,
  clearanceLines,
  cycleTable,
  deleteElements,
  duplicateElements,
  fitNote,
  fitView,
  handlePositions,
  hitTest,
  historyOf,
  kindOf,
  moveElements,
  newObstacle,
  newTable,
  newZone,
  nextLabel,
  normalizeTable,
  panBy,
  planToScreen,
  popoverPlacement,
  pushHistory,
  redoHistory,
  resizeElement,
  rotateElements,
  rulerLength,
  screenToPlan,
  selectionScreenBox,
  setRotation,
  snap,
  snapAngle,
  toggleSelection,
  undoHistory,
  viewBox,
  zoneAt,
  zoomAt,
} from './plan-canvas-logic';
import { counterIds, planData, table } from './restaurant-testing';

describe('view: screen and metres', () => {
  const view = { x: 1, y: 2, scale: 50 };

  it('converts a canvas pixel to a room point and back', () => {
    expect(screenToPlan(view, { x: 100, y: 50 })).toEqual({ x: 3, y: 3 });
    expect(planToScreen(view, { x: 3, y: 3 })).toEqual({ x: 100, y: 50 });
  });

  it('writes the viewBox in metres', () => {
    expect(viewBox(view, { width: 500, height: 400 })).toBe('1 2 10 8');
  });

  it('fits the room centred with the margin, never past the zoom limits', () => {
    const fitted = fitView({ widthM: 10, depthM: 5 }, { width: 548, height: 548 });
    expect(fitted.scale).toBe(50);
    // Centred: the room's middle is the canvas middle.
    expect(planToScreen(fitted, { x: 5, y: 2.5 })).toEqual({ x: 274, y: 274 });
    expect(fitView({ widthM: 100, depthM: 100 }, { width: 100, height: 100 }).scale).toBe(
      MIN_SCALE,
    );
    expect(fitView({ widthM: 3, depthM: 3 }, { width: 5000, height: 5000 }).scale).toBe(MAX_SCALE);
  });

  it('keeps the room clear of what floats over the canvas', () => {
    const size = { width: 900, height: 500 };
    const room = { widthM: 14, depthM: 10 };
    const fitted = fitView(room, size, EDIT_INSETS);
    const topLeft = planToScreen(fitted, { x: 0, y: 0 });
    const bottomRight = planToScreen(fitted, { x: 14, y: 10 });
    expect(topLeft.x).toBeGreaterThanOrEqual(EDIT_INSETS.left);
    expect(topLeft.y).toBeCloseTo(EDIT_INSETS.top, 6);
    expect(bottomRight.x).toBeLessThanOrEqual(size.width - EDIT_INSETS.right);
    expect(bottomRight.y).toBeCloseTo(size.height - EDIT_INSETS.bottom, 6);
  });

  it('writes the party of a table as it fits on it', () => {
    const wide = { shape: 'rect', widthM: 1.6, depthM: 0.8, rotation: 0 } as const;
    expect(fitNote('Laura · 4', wide)).toBe('Laura · 4');
    // Turned, the level text crosses the short side.
    expect(fitNote('Laura · 4', { ...wide, rotation: 90 })).toBe('L · 4');
    expect(fitNote('Maximilian · 12', { ...wide, widthM: 1.2 })).toBe('Maxi… · 12');
    expect(fitNote('Ana · 2', { ...wide, shape: 'round', widthM: 0.7 })).toBe('A · 2');
  });

  it('zooms keeping the point under the pointer still', () => {
    const anchor = { x: 120, y: 80 };
    const before = screenToPlan(view, anchor);
    const zoomed = zoomAt(view, 2, anchor);
    expect(zoomed.scale).toBe(100);
    const after = screenToPlan(zoomed, anchor);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(zoomAt(view, 1000, anchor).scale).toBe(MAX_SCALE);
  });

  it('pans with the pointer: dragging right shows what was on the left', () => {
    expect(panBy(view, 50, -100)).toEqual({ x: 0, y: 4, scale: 50 });
  });

  it('picks a round ruler length that fits', () => {
    expect(rulerLength(50, 120)).toEqual({ metres: 2, px: 100 });
    expect(rulerLength(400, 120).metres).toBe(0.2);
    expect(rulerLength(10, 120).metres).toBe(10);
  });
});

describe('snapping', () => {
  it('snaps to 5 cm with centimetre rounding', () => {
    expect(snap(1.024)).toBe(1);
    expect(snap(1.026)).toBe(1.05);
    expect(snap(0.1 + 0.2)).toBe(0.3);
    expect(snap(1.237, 0)).toBe(1.24);
  });

  it('snaps angles to 15° in [0, 360)', () => {
    expect(snapAngle(22)).toBe(15);
    expect(snapAngle(23)).toBe(30);
    expect(snapAngle(-10)).toBe(345);
    expect(snapAngle(359)).toBe(0);
  });

  it('measures the angle from a centre clockwise from up', () => {
    expect(angleTo({ x: 0, y: 0 }, { x: 0, y: -1 })).toBeCloseTo(0);
    expect(angleTo({ x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(90);
    expect(angleTo({ x: 0, y: 0 }, { x: 0, y: 1 })).toBeCloseTo(180);
    expect(angleTo({ x: 0, y: 0 }, { x: -1, y: 0 })).toBeCloseTo(270);
  });
});

describe('hit testing', () => {
  const plan = planData({
    zones: [{ id: 'z1', name: 'Terraza', color: '#e8effc', rect: { x: 0, y: 0, w: 10, h: 8 } }],
    obstacles: [{ id: 'o1', kind: 'column', rect: { x: 7, y: 6, w: 0.4, h: 0.4 }, rotation: 0 }],
  });

  it('finds tables first (a chair counts), then obstacles, then zones', () => {
    expect(hitTest(plan, { x: 2, y: 2 })).toEqual({ kind: 'table', id: 't1' });
    // 0.6 m right of the centre: on a chair, not the top.
    expect(hitTest(plan, { x: 2.6, y: 2 })).toEqual({ kind: 'table', id: 't1' });
    expect(hitTest(plan, { x: 7.2, y: 6.2 })).toEqual({ kind: 'obstacle', id: 'o1' });
    expect(hitTest(plan, { x: 9, y: 1 })).toEqual({ kind: 'zone', id: 'z1' });
    expect(hitTest(planData(), { x: 9, y: 7 })).toBeNull();
  });

  it('respects a turned table', () => {
    const turned = planData({
      tables: [table('t1', 5, 4, { shape: 'rect', widthM: 2, depthM: 0.4, rotation: 90 })],
    });
    expect(hitTest(turned, { x: 5, y: 4.9 }, 0)).toEqual({ kind: 'table', id: 't1' });
    expect(hitTest(turned, { x: 5.9, y: 4 }, 0)).toBeNull();
  });

  it('knows the kind of an id', () => {
    expect(kindOf(plan, 't2')).toBe('table');
    expect(kindOf(plan, 'o1')).toBe('obstacle');
    expect(kindOf(plan, 'z1')).toBe('zone');
    expect(kindOf(plan, 'nope')).toBeNull();
  });

  it('puts the rotate handle above and the resize handle at the corner', () => {
    const h = handlePositions(plan, 't1', 0.5)!;
    expect(h.rotate).toEqual({ x: 2, y: 2 - 0.4 - 0.5 });
    expect(h.resize).toEqual({ x: 2.4, y: 2.4 });
    const round = planData({ tables: [table('t1', 2, 2, { shape: 'round' })] });
    expect(handlePositions(round, 't1')!.rotate).toBeNull();
  });
});

describe('transforms', () => {
  const plan = planData({
    zones: [{ id: 'z1', name: 'Sala', color: '#e8effc', rect: { x: 0, y: 0, w: 4, h: 4 } }],
    obstacles: [{ id: 'o1', kind: 'bar', rect: { x: 6, y: 6, w: 3, h: 0.7 }, rotation: 0 }],
    combos: [{ id: 'c1', tableIds: ['t1', 't2'], minCovers: 5, maxCovers: 8, enabled: true }],
  });

  it('moves a group as a block, the lead element snapped to the grid', () => {
    const moved = moveElements(plan, ['t1', 't2', 'o1'], 0.33, 0.02, 0.05);
    expect(moved.tables[0]).toMatchObject({ x: 2.35, y: 2 });
    expect(moved.tables[1]).toMatchObject({ x: 5.35, y: 2 });
    expect(moved.obstacles[0]!.rect).toMatchObject({ x: 6.35, y: 6 });
    expect(moved.tables[2]).toBe(plan.tables[2]);
    // The input is never changed.
    expect(plan.tables[0]!.x).toBe(2);
  });

  it('moves freely without a snap step (Alt, arrow keys)', () => {
    expect(moveElements(plan, ['t1'], 0.03, -0.01).tables[0]).toMatchObject({ x: 2.03, y: 1.99 });
    expect(moveElements(plan, [], 1, 1)).toBe(plan);
  });

  it('rotates tables and obstacles but not round tables', () => {
    const p = planData({ tables: [table('t1', 2, 2), table('t2', 4, 4, { shape: 'round' })] });
    const r = rotateElements(p, ['t1', 't2'], 15);
    expect(r.tables[0]!.rotation).toBe(15);
    expect(r.tables[1]!.rotation).toBe(0);
    expect(rotateElements(r, ['t1'], -30).tables[0]!.rotation).toBe(345);
    expect(setRotation(p, 't1', 37).tables[0]!.rotation).toBe(30);
    expect(setRotation(p, 't1', 37, true).tables[0]!.rotation).toBe(37);
  });

  it('resizes round the centre, snapped, within the table limits', () => {
    const rect = planData({ tables: [table('t1', 5, 4, { shape: 'rect', widthM: 1.2 })] });
    expect(resizeElement(rect, 't1', { x: 5.81, y: 4.52 }).tables[0]).toMatchObject({
      widthM: 1.6,
      depthM: 1.05,
      x: 5,
      y: 4,
    });
    expect(resizeElement(rect, 't1', { x: 5.01, y: 4.01 }).tables[0]).toMatchObject({
      widthM: 0.3,
      depthM: 0.3,
    });
    // A square stays square, a round one a circle.
    const square = resizeElement(plan, 't1', { x: 2.6, y: 2.3 }).tables[0]!;
    expect(square.widthM).toBe(square.depthM);
    const round = planData({
      tables: [table('t1', 2, 2, { shape: 'round', widthM: 0.9, depthM: 0.9 })],
    });
    const grown = resizeElement(round, 't1', { x: 2.5, y: 2.5 }).tables[0]!;
    expect(grown.widthM).toBe(1);
    expect(grown.depthM).toBe(1);
  });

  it('resizes a zone round its centre', () => {
    const z = resizeElement(plan, 'z1', { x: 3, y: 3.5 }).zones[0]!.rect;
    expect(z).toEqual({ x: 1, y: 0.5, w: 2, h: 3 });
  });

  it('deletes elements with the combinations and zone links that named them', () => {
    const withZone = { ...plan, tables: plan.tables.map((t) => ({ ...t, zoneId: 'z1' })) };
    const after = deleteElements(withZone, ['t1', 'z1']);
    expect(after.tables.map((t) => t.id)).toEqual(['t2', 't3']);
    expect(after.combos).toEqual([]);
    expect(after.zones).toEqual([]);
    expect(after.tables.every((t) => t.zoneId === null)).toBe(true);
  });

  it('duplicates with new ids, free labels and an offset', () => {
    const copy = duplicateElements(plan, ['t1', 't2', 'o1'], counterIds());
    expect(copy.ids).toEqual(['t-1', 't-2', 'o-3']);
    const added = copy.plan.tables.slice(3);
    expect(added.map((t) => t.label)).toEqual(['4', '5']);
    expect(added[0]).toMatchObject({ x: 2.5, y: 2.5 });
    expect(copy.plan.obstacles[1]!.rect).toMatchObject({ x: 6.5, y: 6.5 });
  });

  it('labels new tables with the smallest free number', () => {
    expect(nextLabel(planData())).toBe('4');
    expect(nextLabel({ tables: [table('t2', 0, 0)] })).toBe('1');
    expect(nextLabel(planData(), new Set(['4']))).toBe('5');
  });
});

describe('new elements', () => {
  it('a preset table at a snapped point, with defaults by shape and the zone under it', () => {
    const p = planData({
      zones: [{ id: 'z1', name: 'Terraza', color: '#e8effc', rect: { x: 0, y: 0, w: 5, h: 5 } }],
    });
    const round = newTable(p, TABLE_PRESETS[1]!, { x: 3.02, y: 3.98 }, counterIds());
    expect(round).toMatchObject({
      id: 't-1',
      label: '4',
      shape: 'round',
      x: 3,
      y: 4,
      joinable: false,
      zoneId: 'z1',
      minCovers: 1,
      maxCovers: 4,
    });
    expect(round.depthM).toBe(round.widthM);
    const rect = newTable(p, TABLE_PRESETS[5]!, { x: 8, y: 7 });
    expect(rect).toMatchObject({
      shape: 'rect',
      seats: 6,
      minCovers: 2,
      joinable: true,
      zoneId: null,
    });
  });

  it('obstacles and zones centred on the point', () => {
    expect(newObstacle('column', { x: 2, y: 2 }, counterIds())).toEqual({
      id: 'o-1',
      kind: 'column',
      rotation: 0,
      rect: { x: 1.8, y: 1.8, w: 0.4, h: 0.4 },
    });
    const zone = newZone(planData(), { x: 1, y: 1 }, '#e8effc', counterIds());
    expect(zone.rect).toEqual({ x: 0, y: 0, w: 4, h: 3 });
    expect(zone.name).toBe('Zona 1');
    expect(zoneAt({ zones: [zone] }, { x: 3.9, y: 2.9 })).toBe('z-1');
    expect(zoneAt({ zones: [zone] }, { x: 5, y: 1 })).toBeNull();
  });

  it('normalizes a table after an edit', () => {
    const t = normalizeTable(
      table('t1', 1, 1, {
        shape: 'round',
        widthM: 1.234,
        depthM: 3,
        seats: 30,
        maxCovers: 0,
        minCovers: 9,
        rotation: 45,
        priority: 12,
        label: 'LARGALABEL',
      }),
    );
    expect(t).toMatchObject({
      widthM: 1.23,
      depthM: 1.23,
      seats: 20,
      maxCovers: 1,
      minCovers: 1,
      rotation: 0,
      priority: 9,
      label: 'LARGALAB',
    });
  });
});

describe('selection and issues', () => {
  it('a click selects alone; Shift adds or takes out', () => {
    expect(toggleSelection(['a'], 'b', false)).toEqual(['b']);
    expect(toggleSelection(['a'], 'b', true)).toEqual(['a', 'b']);
    expect(toggleSelection(['a', 'b'], 'a', true)).toEqual(['b']);
  });

  it('draws the measured clearance warnings only', () => {
    const issues: PlanIssue[] = [
      {
        code: 'aisle',
        severity: 'warning',
        message: 'Pasillo',
        ids: ['t1', 't2'],
        measure: { from: { x: 1, y: 1 }, to: { x: 1.5, y: 1 }, distanceM: 0.5 },
      },
      { code: 'overlap', severity: 'error', message: 'Solapa', ids: ['t1'] },
    ];
    expect(clearanceLines(issues)).toEqual([
      { from: { x: 1, y: 1 }, to: { x: 1.5, y: 1 }, label: '0,50 m', ids: ['t1', 't2'] },
    ]);
  });
});

describe('undo stack', () => {
  it('pushes, undoes and redoes; a new change drops the redo branch', () => {
    let h = historyOf(1);
    h = pushHistory(h, 2);
    h = pushHistory(h, 3);
    expect(canUndo(h)).toBe(true);
    h = undoHistory(h);
    expect(h.present).toBe(2);
    expect(canRedo(h)).toBe(true);
    h = redoHistory(h);
    expect(h.present).toBe(3);
    h = undoHistory(undoHistory(h));
    expect(h.present).toBe(1);
    expect(undoHistory(h)).toBe(h);
    h = pushHistory(h, 9);
    expect(canRedo(h)).toBe(false);
    expect(redoHistory(h)).toBe(h);
  });

  it('merges changes with the same key into one step', () => {
    let h = historyOf('a');
    h = pushHistory(h, 'ab', 'label');
    h = pushHistory(h, 'abc', 'label');
    expect(h.past).toEqual(['a']);
    h = pushHistory(h, 'abcd', 'other');
    expect(h.past).toEqual(['a', 'abc']);
  });

  it('ignores a change to the same state and keeps at most the limit', () => {
    const h = historyOf(0);
    expect(pushHistory(h, 0)).toBe(h);
    let big = historyOf(0);
    for (let i = 1; i <= HISTORY_LIMIT + 20; i++) big = pushHistory(big, i);
    expect(big.past).toHaveLength(HISTORY_LIMIT);
  });
});

describe('popover next to the selection', () => {
  const viewport = { width: 1000, height: 600 };
  const size = { width: 280, height: 200 };
  const insets = { top: 8, right: 8, bottom: 8, left: 64 };

  it('boxes a table with its chairs on screen, and a group as one box', () => {
    const plan = planData();
    const view = { x: 0, y: 0, scale: 50 };
    // t1: 0.8 m square at (2, 2), chairs 0.45 m round it: 0.85 m to each side of the centre.
    const box = selectionScreenBox(plan, ['t1'], view)!;
    expect(box.left).toBeCloseTo(57.5);
    expect(box.top).toBeCloseTo(57.5);
    expect(box.right).toBeCloseTo(142.5);
    expect(box.bottom).toBeCloseTo(142.5);
    const group = selectionScreenBox(plan, ['t1', 't2'], view)!;
    expect(group.left).toBeCloseTo(57.5);
    expect(group.right).toBeCloseTo(292.5);
    expect(selectionScreenBox(plan, ['nope'], view)).toBeNull();
  });

  it('a turned element counts with its turned corners', () => {
    const plan = planData({
      tables: [],
      obstacles: [{ id: 'o1', kind: 'bar', rotation: 90, rect: { x: 0, y: 0, w: 2, h: 0.5 } }],
    });
    const box = selectionScreenBox(plan, ['o1'], { x: 0, y: 0, scale: 100 })!;
    // A 2 x 0.5 m bar turned a quarter: 0.5 m wide and 2 m tall round its centre (1, 0.25).
    expect(box.right - box.left).toBeCloseTo(50);
    expect(box.bottom - box.top).toBeCloseTo(200);
  });

  it('opens to the right of the selection, centred on it', () => {
    const p = popoverPlacement({ left: 200, top: 250, right: 300, bottom: 350 }, size, viewport, {
      insets,
    })!;
    expect(p).toEqual({ left: 312, top: 200, side: 'right', caret: 100 });
  });

  it('flips to the left near the right edge', () => {
    const p = popoverPlacement({ left: 800, top: 250, right: 900, bottom: 350 }, size, viewport, {
      insets,
    })!;
    expect(p.side).toBe('left');
    expect(p.left).toBe(800 - 12 - 280);
  });

  it('goes below, then above, when neither side has room', () => {
    const narrow = { width: 400, height: 600 };
    const top = popoverPlacement({ left: 250, top: 40, right: 350, bottom: 140 }, size, narrow, {
      insets,
    })!;
    expect(top.side).toBe('below');
    expect(top.top).toBe(152);
    // Centred under the selection, slid back inside the right edge.
    expect(top.left).toBe(400 - 8 - 280);
    const bottom = popoverPlacement(
      { left: 150, top: 460, right: 250, bottom: 560 },
      size,
      narrow,
      { insets },
    )!;
    expect(bottom.side).toBe('above');
    expect(bottom.top).toBe(460 - 12 - 200);
  });

  it('slides along the side to stay inside the top and bottom edges', () => {
    const high = popoverPlacement({ left: 200, top: 0, right: 300, bottom: 40 }, size, viewport, {
      insets,
    })!;
    expect(high.top).toBe(8);
    // The pointer still meets the selection, kept off the card's corners.
    expect(high.caret).toBe(16);
    const low = popoverPlacement({ left: 200, top: 560, right: 300, bottom: 600 }, size, viewport, {
      insets,
    })!;
    expect(low.top).toBe(600 - 8 - 200);
    expect(low.caret).toBe(200 - 16);
  });

  it('keeps clear of the insets (the toolbar on the left, a sheet on the right)', () => {
    const p = popoverPlacement({ left: 400, top: 250, right: 500, bottom: 350 }, size, viewport, {
      insets: { ...insets, right: 400 },
    })!;
    // 500 + 12 + 280 passes 1000 - 400: it flips left, still clear of the toolbar.
    expect(p.side).toBe('left');
    expect(p.left).toBeGreaterThanOrEqual(64);
  });

  it('with no room anywhere it covers the selection on the roomier side, inside the canvas', () => {
    const tiny = { width: 420, height: 260 };
    const p = popoverPlacement({ left: 100, top: 20, right: 300, bottom: 240 }, size, tiny, {
      insets,
    })!;
    expect(p.side).toBe('right');
    expect(p.left).toBe(420 - 8 - 280);
    expect(p.top).toBe(30);
  });

  it('hides when the selection is panned off screen', () => {
    expect(
      popoverPlacement({ left: 1100, top: 0, right: 1200, bottom: 100 }, size, viewport),
    ).toBeNull();
    expect(
      popoverPlacement({ left: 0, top: -300, right: 100, bottom: -10 }, size, viewport),
    ).toBeNull();
  });

  it('cycles through the tables in plan order, going round', () => {
    const plan = planData();
    expect(cycleTable(plan, [])).toBe('t1');
    expect(cycleTable(plan, [], -1)).toBe('t3');
    expect(cycleTable(plan, ['t1'])).toBe('t2');
    expect(cycleTable(plan, ['t3'])).toBe('t1');
    expect(cycleTable(plan, ['t1'], -1)).toBe('t3');
    expect(cycleTable({ tables: [] }, [])).toBeNull();
  });
});
