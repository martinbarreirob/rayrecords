import { DASHBOARD_WIDGETS } from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import { packTiles } from '../../core/ui/tile-grid/tile-layout';
import {
  WIDGETS,
  WIDGET_NAMES,
  addWidget,
  defaultLayout,
  hiddenWidgets,
  resolveLayout,
  type BoardService,
} from './widget-layout';

const SHOP: BoardService[] = ['management'];
const SALON: BoardService[] = ['appointments'];
const BOTH: BoardService[] = ['management', 'appointments'];
const ids = (tiles: readonly { id: string }[]) => tiles.map((tile) => tile.id);

describe('widget layout', () => {
  it('shows by default the widgets of the services there are', () => {
    expect(ids(resolveLayout([], SHOP))).toContain('manufacturers');
    expect(ids(resolveLayout([], SHOP))).not.toContain('nextAppointments');
    expect(ids(resolveLayout([], SALON))).toEqual([
      ...['sales', 'today', 'appointments', 'booked'],
      ...['daily', 'nextAppointments', 'topServices'],
    ]);
    expect(ids(resolveLayout([], BOTH))).toEqual(
      expect.arrayContaining(['profit', 'appointments', 'topProducts', 'topServices']),
    );
  });

  it.each([SALON, BOTH])('fills the four columns with no gap (%s)', (...services) => {
    const placed = packTiles(defaultLayout(services as BoardService[]), 4);
    const cells = placed.reduce((sum, { w, h }) => sum + w * h, 0);
    const rows = Math.max(...placed.map(({ row, h }) => row + h));
    expect(cells).toBe(rows * 4);
  });

  it('keeps a saved arrangement as it is, without adding what it does not mention', () => {
    const saved = [
      { id: 'daily' as const, w: 4, h: 3 },
      { id: 'sales' as const, w: 2, h: 1 },
    ];
    expect(resolveLayout(saved, BOTH)).toEqual(saved);
  });

  it('leaves out of a saved arrangement what the user does not have any more', () => {
    const saved = [
      { id: 'booked' as const, w: 1, h: 1 },
      { id: 'sales' as const, w: 2, h: 1 },
    ];
    expect(ids(resolveLayout(saved, SHOP))).toEqual(['sales']);
    expect(resolveLayout(saved.slice(0, 1), SHOP)).toEqual(defaultLayout(SHOP));
  });

  it('offers the widgets of the user that are not on the dashboard', () => {
    expect(ids(hiddenWidgets(defaultLayout(SHOP), SHOP))).toEqual(['purchases', 'lowStock']);
    expect(hiddenWidgets(defaultLayout(SALON), SALON)).toEqual([]);
    expect(ids(hiddenWidgets([], BOTH))).toHaveLength(WIDGETS.length);
  });

  it('adds a widget at the end at its usual size, once', () => {
    const added = addWidget(defaultLayout(SHOP), 'lowStock');
    expect(added.at(-1)).toEqual({ id: 'lowStock', w: 1, h: 2 });
    expect(addWidget(added, 'lowStock')).toEqual(added);
  });

  it('knows and names every widget an account can keep', () => {
    expect(new Set(ids(WIDGETS))).toEqual(new Set(DASHBOARD_WIDGETS));
    for (const widget of WIDGETS) expect(WIDGET_NAMES[widget.id]).toBe(widget.name);
  });
});
