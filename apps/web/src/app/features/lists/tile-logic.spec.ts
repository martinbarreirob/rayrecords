import type { BoardColumn, CalendarEvent, Item, ListTile } from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import {
  boardCards,
  boardPreview,
  previewCount,
  previewItems,
  previewRows,
  progressOf,
  progressText,
  resolveTiles,
  tableFields,
  tableRowCount,
  tileIcon,
  tileKind,
  upcomingEvents,
} from './tile-logic';

const item = (title: string, extra: Partial<Item> = {}): Item => ({
  id: title.padEnd(24, '0'),
  listId: 'l'.repeat(24),
  title,
  tags: [],
  extra: {},
  order: 0,
  source: 'manual',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...extra,
});
const DONE = '2026-11-01T10:00:00.000Z';

describe('resolveTiles', () => {
  const tile = (id: string, w: 1 | 2 = 1, h: 1 | 2 = 1): ListTile => ({ id, w, h });

  it('lays the lists out by itself while nothing is saved: two big ones, the calendar, the rest', () => {
    expect(resolveTiles([], ['a', 'b', 'c', 'd'], 'ev')).toEqual([
      tile('a', 2, 2),
      tile('b', 2, 2),
      tile('ev'),
      tile('c'),
      tile('d'),
    ]);
    expect(resolveTiles([], [], 'ev')).toEqual([tile('ev')]);
  });

  it('keeps the saved order and sizes, drops what is gone and adds new lists at the end', () => {
    const saved = [tile('c', 2, 1), tile('gone', 2, 2), tile('ev', 1, 2), tile('a')];
    expect(resolveTiles(saved, ['a', 'b', 'c'], 'ev')).toEqual([
      tile('c', 2, 1),
      tile('ev', 1, 2),
      tile('a'),
      tile('b'),
    ]);
  });

  it('goes back to the automatic layout when nothing saved still exists', () => {
    expect(resolveTiles([tile('gone', 2, 2)], ['a'], 'ev')).toEqual([tile('a', 2, 2), tile('ev')]);
  });
});

describe('what fits in a tile', () => {
  it('previews more items the taller and the wider the tile is', () => {
    expect(previewCount({ w: 1, h: 1 })).toBe(2);
    expect(previewCount({ w: 2, h: 1 })).toBe(4);
    expect(previewCount({ w: 1, h: 2 })).toBe(9);
    expect(previewCount({ w: 2, h: 2 })).toBe(18);
  });

  it('a table keeps a line for its header when tall, and shows more fields when wide', () => {
    expect(tableRowCount({ w: 2, h: 1 })).toBe(2);
    expect(tableRowCount({ w: 2, h: 2 })).toBe(8);
    const fields = ['a', 'b', 'c', 'd'].map((key) => ({ key, label: key, type: 'text' as const }));
    expect(tableFields(fields, { w: 1, h: 2 }).map((f) => f.key)).toEqual(['a']);
    expect(tableFields(fields, { w: 2, h: 1 }).map((f) => f.key)).toEqual(['a', 'b', 'c']);
  });

  it('a board only shows cards when tall, fewer when its columns are stacked', () => {
    expect(boardCards({ w: 1, h: 1 }, 3)).toBe(0);
    expect(boardCards({ w: 2, h: 1 }, 3)).toBe(0);
    expect(boardCards({ w: 2, h: 2 }, 5)).toBe(6);
    expect(boardCards({ w: 1, h: 2 }, 2)).toBe(3);
    expect(boardCards({ w: 1, h: 2 }, 3)).toBe(1);
    expect(boardCards({ w: 1, h: 2 }, 4)).toBe(0);
  });

  it('tells the three kinds of list apart', () => {
    const field = { key: 'a', label: 'A', type: 'text' as const };
    expect(tileKind({ fieldDefs: [] })).toBe('simple');
    expect(tileKind({ fieldDefs: [field] })).toBe('table');
    expect(tileKind({ fieldDefs: [field], board: { columns: [{ key: 'c', label: 'C' }] } })).toBe(
      'board',
    );
  });
});

describe('previewRows', () => {
  it('gives each item the text of the fields shown, open items first', () => {
    const price = { key: 'price', label: 'Precio', type: 'money' as const };
    const shop = { key: 'shop', label: 'Tienda', type: 'text' as const };
    const rows = previewRows(
      [
        item('pan', { doneAt: DONE, extra: { price: 120, shop: 'Horno' } }),
        item('leche', { extra: { price: 95 } }),
        item('sal'),
      ],
      [price, shop],
      2,
    );
    expect(rows.map((row) => row.title)).toEqual(['leche', 'sal']);
    expect(rows[0]!.values[0]).toContain('0,95');
    expect(rows[0]!.values[1]).toBe('');
    expect(rows[1]!.values).toEqual(['', '']);
  });
});

describe('tileIcon', () => {
  it('uses the icon chosen for the list', () => {
    expect(tileIcon({ icon: 'book', fieldDefs: [] })).toBe('book');
  });

  it('tells a board, a table and a plain list apart when no icon is chosen', () => {
    const board = { columns: [{ key: 'todo', label: 'To do' }] };
    expect(tileIcon({ board, fieldDefs: [] })).toBe('layout-kanban');
    expect(tileIcon({ fieldDefs: [{ key: 'a', label: 'A', type: 'text' }] })).toBe('table');
    expect(tileIcon({ fieldDefs: [] })).toBe('list');
  });

  it('ignores a stored icon the set does not have', () => {
    expect(tileIcon({ icon: 'kanban', board: { columns: [] }, fieldDefs: [] })).toBe(
      'layout-kanban',
    );
  });
});

describe('progressOf', () => {
  it('counts the done items and rounds the percentage', () => {
    const progress = progressOf([item('a', { doneAt: DONE }), item('b'), item('c')]);
    expect(progress).toEqual({ total: 3, done: 1, percent: 33 });
  });

  it('an empty list is at 0 %', () => {
    expect(progressOf([])).toEqual({ total: 0, done: 0, percent: 0 });
  });
});

describe('progressText', () => {
  it('reads the progress in Spanish', () => {
    expect(progressText({ total: 12, done: 5, percent: 42 })).toBe('5 de 12 hechos');
    expect(progressText({ total: 1, done: 1, percent: 100 })).toBe('1 de 1 hecho');
    expect(progressText({ total: 0, done: 0, percent: 0 })).toBe('Sin elementos');
  });
});

describe('previewItems', () => {
  it('shows what is open first, then what is done, up to the limit', () => {
    const preview = previewItems(
      [item('hecho', { doneAt: DONE }), item('a'), item('b'), item('c')],
      3,
    );
    expect(preview.map((p) => [p.title, p.done])).toEqual([
      ['a', false],
      ['b', false],
      ['c', false],
    ]);
    expect(
      previewItems([item('hecho', { doneAt: DONE }), item('a')], 5).map((p) => p.title),
    ).toEqual(['a', 'hecho']);
  });
});

describe('boardPreview', () => {
  const columns: BoardColumn[] = [
    { key: 'todo', label: 'Por hacer' },
    { key: 'doing', label: 'En curso', color: '#112233' },
    { key: 'done', label: 'Hecho' },
  ];

  it('counts each column and keeps its first cards', () => {
    const preview = boardPreview(
      columns,
      [
        item('a', { column: 'todo' }),
        item('b', { column: 'todo' }),
        item('c', { column: 'todo' }),
        item('d', { column: 'done' }),
      ],
      2,
    );
    expect(preview.map((c) => [c.key, c.count, c.titles])).toEqual([
      ['todo', 3, ['a', 'b']],
      ['doing', 0, []],
      ['done', 1, ['d']],
    ]);
  });

  it('gives each column its state icon and colour', () => {
    const [todo, doing, done] = boardPreview(columns, [], 2);
    expect([todo!.icon, doing!.icon, done!.icon]).toEqual(['todo', 'progress', 'done']);
    expect(todo!.hue).toBe('blue');
    expect(doing!.hue).toBe('custom');
    expect(doing!.style).toMatchObject({ '--hue': '#112233' });
    expect(done!.hue).toBe('green');
  });
});

describe('upcomingEvents', () => {
  const event = (title: string, date: string): CalendarEvent => ({
    id: title.padEnd(24, '0'),
    title,
    date,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });

  it('keeps what is still to come, soonest first, and drops the past', () => {
    const next = upcomingEvents(
      [event('pasado', '2026-11-01'), event('tarde', '2026-12-20'), event('pronto', '2026-11-30')],
      '2026-11-28',
      2,
    );
    expect(next.map((e) => e.title)).toEqual(['pronto', 'tarde']);
  });
});
