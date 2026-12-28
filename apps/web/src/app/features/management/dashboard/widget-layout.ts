import {
  DASHBOARD_MAX_H,
  DASHBOARD_MAX_W,
  type DashboardTile,
  type DashboardWidget,
} from '@rayrecords/shared';
import type { MaxSpan } from '../../../core/ui/tile-grid/tile-layout';

/**
 * What the dashboard can show and how it is laid out when the user has not arranged anything. The
 * arrangement itself is an ordered list of tiles packed by `tile-layout.ts`, like the lists screen.
 */

/** Height of a row of the grid, in px: a headline figure with its two lines of context. */
export const WIDGET_ROW = 172;
export const WIDGET_MAX_SPAN: MaxSpan = { w: DASHBOARD_MAX_W, h: DASHBOARD_MAX_H };

export interface WidgetInfo {
  id: DashboardWidget;
  name: string;
  /** What it shows, for the list the user picks widgets from. */
  description: string;
  /** The size it is added with. */
  w: number;
  h: number;
}

/** Every widget, in the order of the list to pick from. */
export const WIDGETS: readonly WidgetInfo[] = [
  {
    id: 'sales',
    name: 'Ventas',
    description: 'Lo vendido en el periodo, frente al anterior, con el ticket medio.',
    w: 1,
    h: 1,
  },
  {
    id: 'profit',
    name: 'Beneficio',
    description: 'Lo que dejan las ventas sin IVA una vez pagado su coste, y el margen.',
    w: 1,
    h: 1,
  },
  { id: 'today', name: 'Hoy', description: 'Ventas, tickets y unidades de hoy.', w: 1, h: 1 },
  {
    id: 'stockValue',
    name: 'Valor del stock',
    description: 'Lo que vale el stock a precio de venta y a coste.',
    w: 1,
    h: 1,
  },
  {
    id: 'purchases',
    name: 'Compras',
    description: 'Lo comprado a proveedores en el periodo.',
    w: 1,
    h: 1,
  },
  {
    id: 'daily',
    name: 'Ventas por día',
    description: 'Gráfico de barras con las ventas de cada día.',
    w: 3,
    h: 2,
  },
  {
    id: 'topStock',
    name: 'Stock de los más vendidos',
    description: 'Estado del stock y cuánto queda de lo que más se vende.',
    w: 1,
    h: 2,
  },
  {
    id: 'topProducts',
    name: 'Más vendidos',
    description: 'Los productos con más unidades vendidas.',
    w: 1,
    h: 2,
  },
  {
    id: 'categories',
    name: 'Ventas por categoría',
    description: 'Importe vendido de cada categoría.',
    w: 1,
    h: 2,
  },
  {
    id: 'manufacturers',
    name: 'Ventas por proveedor',
    description: 'Importe vendido de los productos de cada proveedor.',
    w: 1,
    h: 2,
  },
  {
    id: 'lowStock',
    name: 'Para reponer',
    description: 'Productos agotados o en su mínimo.',
    w: 1,
    h: 2,
  },
  {
    id: 'recentTickets',
    name: 'Últimos tickets',
    description: 'Las últimas ventas, con enlace a cada ticket.',
    w: 1,
    h: 2,
  },
];

export const WIDGET_NAMES = Object.fromEntries(
  WIDGETS.map((widget) => [widget.id, widget.name]),
) as Record<DashboardWidget, string>;

/** What is shown until the user arranges the dashboard; the rest waits in the widget list. */
const DEFAULT_IDS: readonly DashboardWidget[] = [
  'sales',
  'profit',
  'today',
  'stockValue',
  'daily',
  'topStock',
  'topProducts',
  'categories',
  'manufacturers',
  'recentTickets',
];

const tileOf = ({ id, w, h }: WidgetInfo): DashboardTile => ({ id, w, h });

export const DEFAULT_LAYOUT: readonly DashboardTile[] = DEFAULT_IDS.map((id) =>
  tileOf(WIDGETS.find((widget) => widget.id === id)!),
);

/**
 * The tiles to show: the saved arrangement without what is not a widget any more, or the default
 * one when nothing is saved. A widget the saved arrangement does not mention stays hidden: the
 * user took it off, or has not added it yet.
 */
export function resolveLayout(saved: readonly DashboardTile[]): DashboardTile[] {
  const known = new Set<string>(WIDGETS.map((widget) => widget.id));
  const kept = saved.filter((tile) => known.has(tile.id));
  return kept.length ? kept : [...DEFAULT_LAYOUT];
}

/** The widgets that are not on the dashboard, to offer them. */
export function hiddenWidgets(tiles: readonly DashboardTile[]): WidgetInfo[] {
  const shown = new Set(tiles.map((tile) => tile.id));
  return WIDGETS.filter((widget) => !shown.has(widget.id));
}

/** The arrangement with a widget added at the end, at its usual size; unchanged if it is there. */
export function addWidget(tiles: readonly DashboardTile[], id: DashboardWidget): DashboardTile[] {
  const widget = WIDGETS.find((entry) => entry.id === id);
  if (!widget || tiles.some((tile) => tile.id === id)) return [...tiles];
  return [...tiles, tileOf(widget)];
}
