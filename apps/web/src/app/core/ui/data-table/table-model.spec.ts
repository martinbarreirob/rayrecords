import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTable, sortRows, type SortValue, type TableOptions } from './table-model';

interface Item {
  id: string;
  name: string | null;
  price: number | null;
}

const KEY = 'rayrecords.table.items';

const item = (id: string, name: string | null, price: number | null): Item => ({ id, name, price });

const table = (options: Partial<TableOptions<Item>> = {}) =>
  createTable<Item>({
    id: 'items',
    sort: { id: 'name', direction: 'asc' },
    resizable: true,
    columns: [
      { id: 'name', label: 'Nombre', width: 300, minWidth: 100, sort: (row) => row.name },
      { id: 'price', label: 'Precio', numeric: true, sort: (row) => row.price },
      { id: 'notes', label: 'Notas', hidden: true },
    ],
    ...options,
  });

const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown>;
const ids = (rows: readonly Item[]) => rows.map(({ id }) => id).join('');
const visible = (model: ReturnType<typeof table>) => model.visible().map(({ id }) => id);

describe('table-model', () => {
  beforeEach(() => localStorage.removeItem(KEY));
  afterEach(() => localStorage.removeItem(KEY));

  describe('sortRows', () => {
    const sorted = (values: SortValue[], direction: 'asc' | 'desc') =>
      sortRows(values, (value) => value, direction);

    it('orders text as a person reads it: accents, capitals and the numbers inside', () => {
      expect(sorted(['Ñu', 'Talla 10', 'árbol', 'Nube', 'Talla 9', 'Barco'], 'asc')).toEqual([
        'árbol',
        'Barco',
        'Nube',
        'Ñu',
        'Talla 9',
        'Talla 10',
      ]);
    });

    it('leaves the empty values last in both directions', () => {
      expect(sorted([null, 2, undefined, -1, 0], 'asc')).toEqual([-1, 0, 2, null, undefined]);
      expect(sorted([null, 2, undefined, -1, 0], 'desc')).toEqual([2, 0, -1, null, undefined]);
      expect(sorted(['', 'b', 'a'], 'desc')).toEqual(['b', 'a', '']);
      expect(sorted([Number.NaN, 1], 'desc')).toEqual([1, Number.NaN]);
    });

    it('keeps the order of the equal ones and the array it was given', () => {
      const rows = [item('a', 'x', 1), item('b', 'x', 2), item('c', 'w', 1)];
      expect(ids(sortRows(rows, (row) => row.price, 'desc'))).toBe('bac');
      expect(ids(sortRows(rows, (row) => row.name, 'desc'))).toBe('abc');
      expect(ids(rows)).toBe('abc');
    });
  });

  describe('order', () => {
    const rows = [item('a', 'Pan', 3), item('b', 'Agua', 1), item('c', null, 2)];

    it('starts with the one of the screen, or with the rows as they come', () => {
      expect(ids(table().sorted(rows))).toBe('bac');
      const plain = table({ sort: undefined });
      expect(plain.sort()).toBeNull();
      expect(plain.sorted(rows)).toBe(rows);
    });

    it('tells the first row as sorting them all would, the earliest one on a tie', () => {
      const tied = [item('a', null, 1), item('b', 'Pan', 3), item('c', 'pan', 3)];
      const model = table();
      for (const column of ['name', 'name', 'price', 'price']) {
        expect(model.first(tied)).toBe(model.sorted(tied)[0]);
        model.toggleSort(column);
      }
      expect(model.first([])).toBeUndefined();
      expect(table({ sort: undefined }).first(tied)).toBe(tied[0]);
    });

    it('puts text from the first and figures from the largest, and turns around when repeated', () => {
      const model = table();
      model.toggleSort('price');
      expect(model.sort()).toEqual({ id: 'price', direction: 'desc' });
      expect(ids(model.sorted(rows))).toBe('acb');
      model.toggleSort('price');
      expect(model.sort()).toEqual({ id: 'price', direction: 'asc' });
      model.toggleSort('name');
      expect(model.sort()).toEqual({ id: 'name', direction: 'asc' });
      model.toggleSort('name');
      expect(model.sort()).toEqual({ id: 'name', direction: 'desc' });
    });

    it('can start a column that is not a figure from the last one', () => {
      const model = table({
        columns: [{ id: 'date', label: 'Fecha', descFirst: true, sort: (row) => row.name }],
      });
      model.toggleSort('date');
      expect(model.sort()).toEqual({ id: 'date', direction: 'desc' });
    });

    it('ignores a column that cannot be sorted', () => {
      const model = table();
      model.toggleSort('notes');
      model.toggleSort('gone');
      model.sortForVisit({ id: 'notes', direction: 'asc' });
      expect(model.sort()).toEqual({ id: 'name', direction: 'asc' });
      expect(stored()).toBeNull();
    });

    it('takes the order of the address for the visit, without remembering it', () => {
      table().toggleSort('price');
      const model = table();
      model.sortForVisit({ id: 'name', direction: 'desc' });
      expect(model.sort()).toEqual({ id: 'name', direction: 'desc' });
      model.toggleColumn('notes');
      expect(table().sort()).toEqual({ id: 'price', direction: 'desc' });

      // From there the user's own presses count again.
      model.toggleSort('name');
      expect(model.sort()).toEqual({ id: 'name', direction: 'asc' });
      expect(table().sort()).toEqual({ id: 'name', direction: 'asc' });
    });
  });

  describe('columns', () => {
    it('shows the ones the screen does not hide, and remembers what the user changes', () => {
      const model = table();
      expect(visible(model)).toEqual(['name', 'price']);
      model.toggleColumn('notes');
      model.toggleColumn('price');
      expect(visible(model)).toEqual(['name', 'notes']);
      expect(visible(table())).toEqual(['name', 'notes']);
    });

    it('forgets a change that is undone', () => {
      const model = table();
      model.toggleColumn('price');
      expect(model.customised()).toBe(true);
      model.toggleColumn('price');
      expect(model.customised()).toBe(false);
      expect(stored()['shown']).toEqual({});
    });

    it('never hides the last one left nor the ones that have to stay', () => {
      const model = table();
      model.toggleColumn('name');
      expect(model.canToggle('price')).toBe(false);
      model.toggleColumn('price');
      expect(visible(model)).toEqual(['price']);
      // It can still be joined by another one.
      expect(model.canToggle('name')).toBe(true);

      const fixed = table({
        columns: [
          { id: 'name', label: 'Nombre', hideable: false },
          { id: 'price', label: 'Precio' },
        ],
      });
      fixed.toggleColumn('name');
      expect(visible(fixed)).toContain('name');
    });

    it('shows one even if what is remembered hides them all', () => {
      localStorage.setItem(KEY, JSON.stringify({ shown: { name: false, price: false } }));
      expect(visible(table())).toEqual(['name']);
    });
  });

  describe('widths', () => {
    it('holds a width over the least of its column and gives the automatic one back', () => {
      const model = table();
      model.setWidths({ name: 20 });
      expect(model.widths()).toEqual({ name: 100 });
      model.setWidths({ name: 210.6 });
      expect(model.widths()).toEqual({ name: 211 });
      expect(table().widths()).toEqual({ name: 211 });
      model.resetWidth('name');
      expect(model.widths()).toEqual({});
      expect(table().widths()).toEqual({});
    });

    it('takes the room of a wider column from the ones after it, and never more than there is', () => {
      const model = table();
      model.toggleColumn('notes');
      const ids = visible(model);
      const now = [300, 200, 200];
      const after = (at: number, delta: number) => {
        model.moveEdge(ids[at]!, delta, now);
        return ids.map((id) => model.widths()[id]);
      };
      expect(after(0, 50)).toEqual([350, 150, 200]);
      // The next one is at its least: the one after it gives the rest.
      expect(after(0, 150)).toEqual([450, 72, 178]);
      expect(after(0, 5000)).toEqual([556, 72, 72]);
      expect(after(0, -5000)).toEqual([100, 400, 200]);
      // The ones before do not move, and the last one has no edge.
      expect(after(1, 60)).toEqual([300, 260, 140]);
      expect(after(2, 60)).toEqual([300, 260, 140]);
    });

    it('does not write a width that is still being dragged', () => {
      const model = table();
      model.setWidths({ name: 200 }, false);
      expect(model.widths()).toEqual({ name: 200 });
      expect(stored()).toBeNull();
    });

    it('shares the whole box among the columns, the chosen widths included', () => {
      // What the tracks come to in a box of `box` pixels.
      const inPixels = (model: ReturnType<typeof table>, box: number, extra = 0) =>
        model.tracks(extra).map((track) => {
          const numbers =
            /^calc\(([\d.]+)px \+ max\(0px, 100cqw - ([\d.]+)px\) \* ([\d.]+) \+ min\(0px, .*\) \* ([\d.]+)\)$/
              .exec(track)!
              .slice(1)
              .map(Number);
          const left = box - numbers[1]!;
          return Math.round(
            numbers[0]! + Math.max(0, left) * numbers[2]! + Math.min(0, left) * numbers[3]!,
          );
        });
      const sum = (widths: number[]) => widths.reduce((total, width) => total + width, 0);
      const model = table();
      expect(sum(inPixels(model, 900, 60))).toBe(840);
      model.setWidths({ name: 500, price: 200 });
      expect(inPixels(model, 700)).toEqual([500, 200]);
      expect(sum(inPixels(model, 1400))).toBe(1400);
      // Not even the least of all fits: they shrink, the table does not grow.
      expect(sum(inPixels(model, 100))).toBe(100);
    });

    it('has no widths when the screen does not let them change', () => {
      localStorage.setItem(KEY, JSON.stringify({ widths: { name: 200 } }));
      const model = table({ resizable: false });
      model.setWidths({ name: 300 });
      model.moveEdge('name', 20, [300, 200]);
      expect(model.widths()).toEqual({});
      expect(model.customised()).toBe(false);
    });
  });

  describe('what is remembered', () => {
    it('goes back to the screen with a reset, for good', () => {
      const model = table();
      model.toggleSort('price');
      model.toggleColumn('notes');
      model.setWidths({ name: 200 });
      expect(model.customised()).toBe(true);
      model.reset();
      for (const each of [model, table()]) {
        expect(each.sort()).toEqual({ id: 'name', direction: 'asc' });
        expect(visible(each)).toEqual(['name', 'price']);
        expect(each.widths()).toEqual({});
        expect(each.customised()).toBe(false);
      }
    });

    it.each([
      ['not JSON', '{oops'],
      ['another kind of value', '[1, 2]'],
      ['null', 'null'],
      ['the wrong shapes', '{"sort":"name","shown":7,"widths":{"name":"wide","price":null}}'],
      [
        'columns that no longer exist',
        '{"sort":{"id":"gone","direction":"asc"},"shown":{"gone":false},"widths":{"gone":90}}',
      ],
      ['an unknown direction', '{"sort":{"id":"price","direction":"up"}}'],
    ])('starts as the screen says when it holds %s', (_, content) => {
      localStorage.setItem(KEY, content);
      const model = table();
      expect(model.sort()).toEqual({ id: 'name', direction: 'asc' });
      expect(visible(model)).toEqual(['name', 'price']);
      expect(model.widths()).toEqual({});
      expect(model.customised()).toBe(false);
    });

    it('lasts for the visit when the storage is blocked', () => {
      const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('quota');
      });
      try {
        const model = table();
        model.toggleSort('price');
        expect(model.sort()?.id).toBe('price');
      } finally {
        blocked.mockRestore();
      }
    });
  });
});
