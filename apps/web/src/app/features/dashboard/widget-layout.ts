import {
  DASHBOARD_MAX_H,
  DASHBOARD_MAX_W,
  type DashboardTile,
  type DashboardWidget,
} from '@rayrecords/shared';
import type { MaxSpan } from '../../core/ui/tile-grid/tile-layout';

/**
 * What the dashboard can show, by the services the user has, and how it is laid out when they have
 * not arranged anything. The arrangement itself is an ordered list of tiles packed by
 * `tile-layout.ts`, like the lists screen.
 */

/** Height of a row of the grid, in px: a headline figure with its two lines of context. */
export const WIDGET_ROW = 172;
export const WIDGET_MAX_SPAN: MaxSpan = { w: DASHBOARD_MAX_W, h: DASHBOARD_MAX_H };

/** The services whose figures the dashboard gathers, as its sections name them. */
export type BoardService = 'management' | 'appointments';

export interface WidgetInfo {
  id: DashboardWidget;
  name: string;
  /** What it shows, for the list the user picks widgets from. */
  description: string;
  /** The service it is of; missing, it adds up those there are. */
  service?: BoardService;
  /** The size it is added with. */
  w: number;
  h: number;
}

/** Every widget, in the order of the list to pick from. */
export const WIDGETS: readonly WidgetInfo[] = [
  {
    id: 'sales',
    name: 'Ingresos',
    description: 'Todo lo que ha entrado en el periodo, frente al anterior.',
    w: 1,
    h: 1,
  },
  {
    id: 'today',
    name: 'Hoy',
    description: 'Lo que ha entrado hoy y lo que queda del día.',
    w: 1,
    h: 1,
  },
  {
    id: 'daily',
    name: 'Ingresos por día',
    description: 'Gráfico de barras con lo que entró cada día.',
    w: 3,
    h: 2,
  },
  {
    id: 'appointments',
    service: 'appointments',
    name: 'Citas atendidas',
    description: 'Las del periodo, con las que no vinieron y las canceladas.',
    w: 1,
    h: 1,
  },
  {
    id: 'booked',
    service: 'appointments',
    name: 'Citas por venir',
    description: 'Cuántas hay reservadas desde ahora y lo que suman.',
    w: 1,
    h: 1,
  },
  {
    id: 'nextAppointments',
    service: 'appointments',
    name: 'Próximas citas',
    description: 'Las siguientes de la agenda, con su cliente y su servicio.',
    w: 1,
    h: 2,
  },
  {
    id: 'topServices',
    service: 'appointments',
    name: 'Servicios más pedidos',
    description: 'Los servicios con más citas atendidas.',
    w: 1,
    h: 2,
  },
  {
    id: 'profit',
    service: 'management',
    name: 'Beneficio',
    description: 'Lo que dejan las ventas sin IVA una vez pagado su coste, y el margen.',
    w: 1,
    h: 1,
  },
  {
    id: 'stockValue',
    service: 'management',
    name: 'Valor del stock',
    description: 'Lo que vale el stock a precio de venta y a coste.',
    w: 1,
    h: 1,
  },
  {
    id: 'purchases',
    service: 'management',
    name: 'Compras',
    description: 'Lo comprado a proveedores en el periodo.',
    w: 1,
    h: 1,
  },
  {
    id: 'topStock',
    service: 'management',
    name: 'Stock de los más vendidos',
    description: 'Estado del stock y cuánto queda de lo que más se vende.',
    w: 1,
    h: 2,
  },
  {
    id: 'topProducts',
    service: 'management',
    name: 'Más vendidos',
    description: 'Los productos con más unidades vendidas.',
    w: 1,
    h: 2,
  },
  {
    id: 'categories',
    service: 'management',
    name: 'Ventas por categoría',
    description: 'Importe vendido de cada categoría.',
    w: 1,
    h: 2,
  },
  {
    id: 'manufacturers',
    service: 'management',
    name: 'Ventas por proveedor',
    description: 'Importe vendido de los productos de cada proveedor.',
    w: 1,
    h: 2,
  },
  {
    id: 'lowStock',
    service: 'management',
    name: 'Para reponer',
    description: 'Productos agotados o en su mínimo.',
    w: 1,
    h: 2,
  },
  {
    id: 'recentTickets',
    service: 'management',
    name: 'Últimos tickets',
    description: 'Las últimas ventas, con enlace a cada ticket.',
    w: 1,
    h: 2,
  },
];

const WIDGET_BY_ID = new Map(WIDGETS.map((widget) => [widget.id, widget]));

export const WIDGET_NAMES = Object.fromEntries(
  WIDGETS.map((widget) => [widget.id, widget.name]),
) as Record<DashboardWidget, string>;

const tileOf = ({ id, w, h }: WidgetInfo): DashboardTile => ({ id, w, h });

/** The widgets there are for whoever has `services`. */
const available = (services: readonly BoardService[]) =>
  WIDGETS.filter(({ service }) => !service || services.includes(service));

/** What is shown until the user arranges the dashboard; the rest waits in the widget list. */
const DEFAULT_IDS: Record<'management' | 'appointments' | 'both', readonly DashboardWidget[]> = {
  management: [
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
  ],
  appointments: [
    'sales',
    'today',
    'appointments',
    'booked',
    'daily',
    'nextAppointments',
    'topServices',
  ],
  both: [
    'sales',
    'profit',
    'today',
    'appointments',
    'daily',
    'nextAppointments',
    'topProducts',
    'topServices',
    'topStock',
    'recentTickets',
  ],
};

export function defaultLayout(services: readonly BoardService[]): DashboardTile[] {
  const kind = services.length > 1 ? 'both' : (services[0] ?? 'management');
  return DEFAULT_IDS[kind].map((id) => {
    const tile = tileOf(WIDGET_BY_ID.get(id)!);
    // With the appointments alone the chart shares its rows with two lists.
    return id === 'daily' && kind === 'appointments' ? { ...tile, w: 2 } : tile;
  });
}

/**
 * The tiles to show: the saved arrangement without what the user does not have (any more), or the
 * default one when nothing is saved. A widget the saved arrangement does not mention stays hidden:
 * the user took it off, or has not added it yet.
 */
export function resolveLayout(
  saved: readonly DashboardTile[],
  services: readonly BoardService[],
): DashboardTile[] {
  const known = new Set(available(services).map(({ id }) => id));
  const kept = saved.filter((tile) => known.has(tile.id));
  return kept.length ? kept : defaultLayout(services);
}

/** The widgets that are not on the dashboard, to offer them. */
export function hiddenWidgets(
  tiles: readonly DashboardTile[],
  services: readonly BoardService[],
): WidgetInfo[] {
  const shown = new Set(tiles.map((tile) => tile.id));
  return available(services).filter((widget) => !shown.has(widget.id));
}

/** The arrangement with a widget added at the end, at its usual size; unchanged if it is there. */
export function addWidget(tiles: readonly DashboardTile[], id: DashboardWidget): DashboardTile[] {
  const widget = WIDGET_BY_ID.get(id);
  if (!widget || tiles.some((tile) => tile.id === id)) return [...tiles];
  return [...tiles, tileOf(widget)];
}
