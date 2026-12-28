import { describe, expect, it } from 'vitest';
import {
  arrangeInGrid,
  boundingBox,
  closer,
  formatDuration,
  freeMover,
  isVisible,
  NOTE_EDGE,
  NOTE_GAP,
  nextFreePosition,
  readingOrder,
  remainingMs,
  settle,
  STACK_STEP,
  stackEndY,
  stackOrder,
  stackY,
  toAbsolute,
  widthLimit,
} from './note-layout';
import { DONE_VISIBLE_MS, NOTE_COORD_MAX } from './note-constants';

const HOUR = 3_600_000;

describe('nextFreePosition', () => {
  it('with nothing placed, uses the corner with margin', () => {
    expect(nextFreePosition([])).toEqual({ x: 24, y: 24 });
  });

  it('moves right if the first spot is taken', () => {
    const pos = nextFreePosition([{ x: 24, y: 24, w: 280, h: 104 }]);
    expect(pos).toEqual({ x: 320, y: 24 });
  });

  it('moves to the next row when the first is full', () => {
    const row = [24, 320, 616, 912].map((x) => ({ x, y: 24, w: 280, h: 104 }));
    expect(nextFreePosition(row)).toEqual({ x: 24, y: 144 });
  });

  it('avoids a large group', () => {
    const pos = nextFreePosition([{ x: 0, y: 0, w: 700, h: 400 }]);
    expect(pos.x).toBeGreaterThanOrEqual(700);
  });

  it('with a wider canvas, the first row fits more cards', () => {
    const row = [24, 320, 616, 912].map((x) => ({ x, y: 24, w: 280, h: 104 }));
    expect(nextFreePosition(row, undefined, 1_700)).toEqual({ x: 1_208, y: 24 });
  });

  it('with a narrow canvas, wraps to the next row sooner', () => {
    const row = [{ x: 24, y: 24, w: 280, h: 104 }];
    expect(nextFreePosition(row, undefined, 590)).toEqual({ x: 24, y: 144 });
  });

  it('even if the window is narrower than a card, one column fits', () => {
    expect(nextFreePosition([], undefined, 100)).toEqual({ x: 24, y: 24 });
  });

  it('keeps the gap with what is already there', () => {
    const pos = nextFreePosition([{ x: 0, y: 0, w: 318, h: 120 }]);
    expect(pos).toEqual({ x: 616, y: 24 });
  });

  it('never goes out of bounds', () => {
    const full = [{ x: 0, y: 0, w: 2_000, h: NOTE_COORD_MAX + 500 }];
    const pos = nextFreePosition(full);
    expect(pos.y).toBeLessThanOrEqual(NOTE_COORD_MAX);
    expect(pos.x).toBeGreaterThanOrEqual(0);
  });
});

it('toAbsolute adds the corner of the group', () => {
  expect(toAbsolute({ x: 10, y: 20 }, { x: 100, y: 200 })).toEqual({ x: 110, y: 220 });
});

it('boundingBox wraps the rectangles', () => {
  const rects = [
    { x: 10, y: 10, w: 100, h: 50 },
    { x: 200, y: 100, w: 100, h: 50 },
  ];
  expect(boundingBox(rects)).toEqual({ x: 10, y: 10, w: 290, h: 140 });
  expect(boundingBox([])).toBeNull();
});

describe('closer', () => {
  const a = { x: 0, y: 0, w: 100, h: 100 };

  it('tells apart overlap, touching at the edge and separate', () => {
    expect(closer(a, { x: 50, y: 50, w: 100, h: 100 }, 0, 0)).toBe(true);
    expect(closer(a, { x: 100, y: 0, w: 50, h: 50 }, 0, 0)).toBe(false);
    expect(closer(a, { x: 200, y: 200, w: 10, h: 10 }, 0, 0)).toBe(false);
  });
});

describe('settle', () => {
  const at = (id: string, x: number, y: number, w = 280, h = 100) => ({ id, x, y, w, h });
  const tops = (items: Parameters<typeof settle>[0]) =>
    Object.fromEntries([...settle(items)].map(([id, r]) => [id, r.y]));

  it('leaves alone what does not touch', () => {
    expect(tops([at('a', 0, 0), at('b', 0, 116), at('c', 400, 20)])).toEqual({
      a: 0,
      b: 116,
      c: 20,
    });
  });

  it('pushes down what is under something that grew, and what that one reaches', () => {
    const grown = [at('a', 0, 0, 280, 200), at('b', 0, 116), at('c', 0, 232), at('d', 400, 116)];
    expect(tops(grown)).toEqual({ a: 0, b: 216, c: 332, d: 116 });
  });

  it('moves apart what is side by side and closer than the gap', () => {
    const settled = settle([at('a', 300, 0), at('b', 582, 20), at('c', 18, 40)]);
    expect([settled.get('b')?.x, settled.get('c')?.x]).toEqual([300 + 280 + NOTE_GAP, 4]);
    expect([settled.get('b')?.y, settled.get('c')?.y]).toEqual([20, 40]);
  });

  it('keeps the gap below without moving down what is side by side', () => {
    expect(tops([at('a', 0, 0), at('b', 0, 105), at('c', 282, 50)])).toEqual({
      a: 0,
      b: 116,
      c: 50,
    });
  });

  it('separates cards piled on the same place', () => {
    expect(tops([at('a', 50, 50), at('b', 50, 50), at('c', 60, 50)])).toEqual({
      a: 50,
      b: 166,
      c: 282,
    });
  });

  it('settling twice changes nothing and nothing overlaps', () => {
    const items = Array.from({ length: 60 }, (_, i) =>
      at(`n${i}`, (i * 137) % 900, (i * 71) % 600, 280, 60 + ((i * 53) % 200)),
    );
    const once = settle(items);
    const again = settle([...once].map(([id, r]) => ({ id, ...r })));
    expect([...again].sort()).toEqual([...once].sort());
    const rects = [...once.values()];
    for (const a of rects) {
      for (const b of rects) {
        if (a === b || a.x >= b.x + b.w || b.x >= a.x + a.w) continue;
        expect(a.y >= b.y + b.h + NOTE_GAP || b.y >= a.y + a.h + NOTE_GAP).toBe(true);
      }
    }
  });
});

describe('freeMover', () => {
  const canvas = { w: 1000, h: 800 };
  const hand = { x: 100, y: 100, w: 100, h: 100 };
  const wall = { x: 400, y: 100, w: 100, h: 100 };

  it('with nothing in the way goes where the pointer says', () => {
    expect(freeMover([hand], [], canvas)({ x: 123.4, y: -20 })).toEqual({ x: 123, y: -20 });
  });

  it('stops against what it meets, leaving the gap', () => {
    // The right side stops at 400 - 16.
    expect(freeMover([hand], [wall], canvas)({ x: 210, y: 0 })).toEqual({ x: 184, y: 0 });
  });

  it('slides along it', () => {
    expect(freeMover([hand], [wall], canvas)({ x: 210, y: 40 })).toEqual({ x: 184, y: 40 });
  });

  it('jumps to the other side when the pointer is beyond it', () => {
    expect(freeMover([hand], [wall], canvas)({ x: 390, y: 0 })).toEqual({ x: 416, y: 0 });
  });

  it('goes under it when that is nearer, or beside it when there is no room over it', () => {
    expect(freeMover([hand], [wall], canvas)({ x: 260, y: -100 })).toEqual({ x: 184, y: -92 });
    expect(freeMover([hand], [wall], canvas)({ x: 300, y: 100 })).toEqual({ x: 300, y: 116 });
  });

  it('does not enter a space too narrow for it', () => {
    const other = { x: 600, y: 100, w: 100, h: 100 };
    const { x, y } = freeMover([hand], [wall, other], canvas)({ x: 400, y: 0 });
    expect(Math.abs(y) >= 100 || x <= 184 || x >= 616).toBe(true);
  });

  it('stays inside the canvas, with a little space at the border', () => {
    const move = freeMover([hand], [], canvas);
    expect(move({ x: -900, y: -900 })).toEqual({ x: NOTE_EDGE - 100, y: NOTE_EDGE - 100 });
    expect(move({ x: 9000, y: 9000 })).toEqual({ x: 792, y: 592 });
  });

  it('moves a selection as one block', () => {
    const second = { x: 100, y: 300, w: 100, h: 100 };
    const obstacle = { x: 400, y: 300, w: 100, h: 100 };
    expect(freeMover([hand, second], [obstacle], canvas)({ x: 210, y: 0 })).toEqual({
      x: 184,
      y: 0,
    });
  });

  it('with no room at all, stays where it was', () => {
    const full = { x: 0, y: 0, w: 1000, h: 800 };
    expect(freeMover([hand], [full], canvas)({ x: 50, y: 50 })).toEqual({ x: 0, y: 0 });
  });

  it('is fast with a full canvas', () => {
    const many = Array.from({ length: 200 }, (_, i) => ({
      x: (i % 20) * 300,
      y: Math.floor(i / 20) * 130,
      w: 280,
      h: 104,
    }));
    const move = freeMover([hand], many, { w: 6200, h: 2000 });
    const start = performance.now();
    for (let i = 0; i < 500; i++) move({ x: i * 10, y: i * 3 });
    // Well under a millisecond each; the limit is loose for a busy machine.
    expect(performance.now() - start).toBeLessThan(2_000);
  });
});

describe('widthLimit', () => {
  const box = { x: 100, y: 100, w: 300, h: 200 };

  it('reaches the border of the canvas or the neighbour in front of it', () => {
    expect(widthLimit(box, [], 1000)).toBe(1000 - NOTE_EDGE - 100);
    expect(widthLimit(box, [{ x: 600, y: 250, w: 100, h: 100 }], 1000)).toBe(600 - NOTE_GAP - 100);
  });

  it('ignores what is above, below or behind', () => {
    const others = [
      { x: 600, y: 316, w: 100, h: 100 },
      { x: 0, y: 100, w: 80, h: 100 },
    ];
    expect(widthLimit(box, others, 1000)).toBe(892);
  });
});

describe('done cards: hidden after 24 h', () => {
  const doneAt = '2026-11-04T10:00:00.000Z';
  const t0 = Date.parse(doneAt);

  it('open cards are always visible', () => {
    expect(isVisible(null, t0 + 1000 * HOUR)).toBe(true);
  });

  it('a done card is visible just before 24 h', () => {
    expect(isVisible(doneAt, t0 + DONE_VISIBLE_MS - 1)).toBe(true);
  });

  it('a done card is hidden exactly at 24 h', () => {
    expect(isVisible(doneAt, t0 + DONE_VISIBLE_MS)).toBe(false);
  });

  it('computes the remaining time without going below zero', () => {
    expect(remainingMs(doneAt, t0 + 3 * HOUR)).toBe(21 * HOUR);
    expect(remainingMs(doneAt, t0 + 30 * HOUR)).toBe(0);
  });

  it('formats the duration', () => {
    expect(formatDuration(21 * HOUR)).toBe('21 h');
    expect(formatDuration(35 * 60_000)).toBe('35 min');
    expect(formatDuration(10_000)).toBe('menos de 1 min');
  });
});

describe('readingOrder', () => {
  it('orders by row and, within a row, left to right', () => {
    const items = [
      { id: 'd', x: 500, y: 300 },
      { id: 'b', x: 500, y: 20 },
      { id: 'a', x: 10, y: 24 },
      { id: 'c', x: 10, y: 310 },
    ];
    expect(readingOrder(items).map((i) => i.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('two almost aligned notes count as the same row', () => {
    const items = [
      { id: 'derecha', x: 400, y: 20 },
      { id: 'izquierda', x: 10, y: 60 },
    ];
    expect(readingOrder(items).map((i) => i.id)).toEqual(['izquierda', 'derecha']);
  });

  it('does not modify the original list', () => {
    const items = [
      { id: 'b', x: 0, y: 200 },
      { id: 'a', x: 0, y: 0 },
    ];
    readingOrder(items);
    expect(items[0]!.id).toBe('b');
  });
});

describe('arrangeInGrid', () => {
  const card = (id: string, x: number, y: number, h = 104) => ({ id, x, y, w: 280, h });

  function noOverlap(
    items: { id: string; w: number; h: number }[],
    placed: { id: string; x: number; y: number }[],
  ) {
    const rects = placed.map((p) => {
      const item = items.find((i) => i.id === p.id)!;
      return { id: p.id, x: p.x, y: p.y, w: item.w, h: item.h };
    });
    for (const a of rects) {
      for (const b of rects) {
        if (a.id === b.id) continue;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap, `${a.id} solapa con ${b.id}`).toBe(false);
      }
    }
  }

  it('returns nothing without items', () => {
    expect(arrangeInGrid([], 1_120)).toEqual([]);
  });

  it('starts at the top left and follows the reading order', () => {
    const items = [card('c', 600, 400), card('a', 700, 30), card('b', 20, 36)];
    const placed = arrangeInGrid(items, 1_120);
    expect(placed.map((p) => p.id)).toEqual(['b', 'a', 'c']);
    expect(placed[0]).toEqual({ id: 'b', x: 24, y: 24 });
    expect(placed[1]).toEqual({ id: 'a', x: 320, y: 24 });
  });

  it('wraps to the next row when the width runs out (3 columns in 1120 px)', () => {
    const items = ['a', 'b', 'c', 'd', 'e'].map((id, i) => card(id, i * 10, 0));
    const placed = arrangeInGrid(items, 1_120);
    expect(placed.map((p) => [p.x, p.y])).toEqual([
      [24, 24],
      [320, 24],
      [616, 24],
      [24, 144],
      [320, 144],
    ]);
    noOverlap(items, placed);
  });

  it('with a narrow canvas leaves a single column', () => {
    const items = [card('a', 0, 0), card('b', 10, 10), card('c', 20, 20)];
    const placed = arrangeInGrid(items, 200);
    expect(placed.map((p) => p.x)).toEqual([24, 24, 24]);
    expect(placed.map((p) => p.y)).toEqual([24, 144, 264]);
  });

  it('each row is as tall as its tallest item (cards with long text and groups)', () => {
    const items = [
      card('alta', 0, 0, 220),
      { id: 'grupo', x: 300, y: 0, w: 420, h: 300 },
      card('x', 0, 400),
      card('y', 300, 400),
      card('z', 600, 400),
    ];
    const placed = arrangeInGrid(items, 1_120);
    noOverlap(items, placed);
    const byId = new Map(placed.map((p) => [p.id, p]));
    expect(byId.get('alta')).toEqual({ id: 'alta', x: 24, y: 24 });
    expect(byId.get('grupo')).toEqual({ id: 'grupo', x: 320, y: 24 });
    // The third still fits in the first row; the fourth goes below the group, which is the tallest (300).
    expect(byId.get('x')).toEqual({ id: 'x', x: 756, y: 24 });
    expect(byId.get('y')).toEqual({ id: 'y', x: 24, y: 24 + 300 + 16 });
  });

  it('nothing overlaps with many mixed items', () => {
    const items = Array.from({ length: 40 }, (_, i) =>
      i % 7 === 0
        ? { id: `g${i}`, x: (i * 53) % 900, y: (i * 37) % 700, w: 420, h: 300 }
        : { id: `c${i}`, x: (i * 91) % 900, y: (i * 61) % 700, w: 280, h: 104 + (i % 3) * 40 },
    );
    for (const width of [320, 700, 1_120, 1_900]) {
      const placed = arrangeInGrid(items, width);
      expect(placed).toHaveLength(items.length);
      noOverlap(items, placed);
      // Never goes past the right edge (unless it is a single column wider than the canvas).
      for (const p of placed) {
        const w = items.find((i) => i.id === p.id)!.w;
        expect(p.x + w).toBeLessThanOrEqual(Math.max(width, 24 * 2 + 420) - 24);
      }
    }
  });

  it('is stable: arranging what is already arranged changes nothing', () => {
    const items = [card('a', 0, 0), card('b', 5, 5), card('c', 9, 400), card('d', 3, 410, 150)];
    const once = arrangeInGrid(items, 1_120);
    const moved = items.map((item) => ({ ...item, ...once.find((p) => p.id === item.id)! }));
    expect(arrangeInGrid(moved, 1_120)).toEqual(once);
  });
});

describe('group stack', () => {
  const card = (id: string, x: number, y: number, createdAt = '2026-11-01T10:00:00.000Z') => ({
    id,
    x,
    y,
    createdAt,
  });

  it('orders by y, then x, then date and finally id', () => {
    const ordered = stackOrder([
      card('d', 0, 50, '2026-11-02T10:00:00.000Z'),
      card('c', 0, 50, '2026-11-01T10:00:00.000Z'),
      card('b', 5, 20),
      card('a', 0, 20),
    ]);

    expect(ordered.map((c) => c.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('does not modify the original list', () => {
    const list = [card('b', 0, 20), card('a', 0, 10)];

    stackOrder(list);

    expect(list.map((c) => c.id)).toEqual(['b', 'a']);
  });

  it('stack position advances in steps of STACK_STEP and is clamped', () => {
    expect(stackY(0)).toBe(0);
    expect(stackY(3)).toBe(3 * STACK_STEP);
    expect(stackY(1_000_000)).toBe(NOTE_COORD_MAX);
  });

  it('the end of the stack goes after the last card', () => {
    expect(stackEndY([])).toBe(0);
    expect(stackEndY([{ y: 56 }, { y: 20 }])).toBe(56 + STACK_STEP);
  });
});
