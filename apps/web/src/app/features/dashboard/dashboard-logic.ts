import type {
  AppointmentsBoard,
  CategoryMark,
  Dashboard,
  DashboardWidget,
  Income,
  ManagementBoard,
  SalesTotals,
} from '@rayrecords/shared';
import { formatCents, formatUnits } from '../../core/format';
import type { IconName } from '../../core/ui/tabler-icons.generated';
import { NO_CATEGORY, UNCATEGORIZED_LOOK } from '../categories/uncategorized';
import type { CategoryLook } from '../categories/category-badge';
import { NO_MANUFACTURER } from '../management/manufacturers/manufacturers-logic';

export type IncomeDay = Dashboard['income']['days'][number];

export const PERIODS: readonly { days: number; label: string }[] = [
  { days: 7, label: '7 días' },
  { days: 30, label: '30 días' },
  { days: 90, label: '90 días' },
];

/** `YYYY-MM-DD` as a local date at noon, so no time zone can move it to another day. */
function dateOf(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year!, month! - 1, date!, 12);
}

const DAY_SHORT = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
const DAY_LONG = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/** "18 nov" */
export function shortDay(day: string): string {
  return DAY_SHORT.format(dateOf(day)).replace(/\./g, '');
}

/** "miércoles, 18 de noviembre" */
export function longDay(day: string): string {
  return DAY_LONG.format(dateOf(day));
}

/**
 * Change against the period before, as a whole percentage. `null` when there is nothing to
 * compare with (nothing before, or less than nothing): a percentage over that would say nothing.
 */
export function changePercent(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/** "+12 % frente a los 30 días anteriores", or what to say when there is no earlier data. */
export function changeLabel(
  current: number,
  previous: number,
  days: number,
  nothing = 'Sin ingresos todavía',
): string {
  const change = changePercent(current, previous);
  if (change === null) return current === 0 ? nothing : 'Sin datos anteriores';
  const sign = change > 0 ? '+' : change < 0 ? '−' : '';
  return `${sign}${Math.abs(change)} % frente a los ${days} días anteriores`;
}

/** The goods sold without their VAT, however they were paid: what the shop earns from them. */
export function netSales(totals: SalesTotals): number {
  return totals.goodsCents - totals.vatCents;
}

/** What the goods sold left once their VAT was set aside and the units were paid for. */
export function profitOf(totals: SalesTotals): number {
  return netSales(totals) - totals.costCents;
}

/** Profit as a whole percentage of the goods without VAT; `null` when none was sold. */
export function marginPercent(totals: SalesTotals): number | null {
  const net = netSales(totals);
  return net === 0 ? null : Math.round((profitOf(totals) / net) * 100);
}

/** What each one of `count` left on average; 0 when there are none. */
export const average = (cents: number, count: number) =>
  count === 0 ? 0 : Math.round(cents / count);

/** A bar of the daily chart: its height as a percentage of the best day. */
export interface DayBar extends IncomeDay {
  /** 0–100; a day with income never drops below a visible sliver. */
  height: number;
}

const MIN_BAR = 2;

export function dayBars(days: readonly IncomeDay[]): DayBar[] {
  const max = Math.max(0, ...days.map((day) => day.totalCents));
  return days.map((day) => ({
    ...day,
    height:
      max === 0 || day.totalCents === 0
        ? 0
        : Math.max(MIN_BAR, Math.round((day.totalCents / max) * 100)),
  }));
}

/** The best day of the period, or `null` when nothing came in. */
export function bestDay(days: readonly IncomeDay[]): IncomeDay | null {
  const best = days.reduce((top, day) => (day.totalCents > top.totalCents ? day : top), days[0]!);
  return best && best.totalCents > 0 ? best : null;
}

/** Dates under the daily chart: the first, the middle one and the last. */
export function axisDays(days: readonly IncomeDay[]): string[] {
  if (days.length === 0) return [];
  const picks = [0, Math.floor((days.length - 1) / 2), days.length - 1];
  return [...new Set(picks)].map((index) => shortDay(days[index]!.date));
}

/** «1 ticket», «1.234 tickets». */
const amount = (count: number, one: string, many: string) =>
  `${formatUnits(count)} ${count === 1 ? one : many}`;
export const ticketsLabel = (count: number) => amount(count, 'ticket', 'tickets');
export const visitsLabel = (count: number) => amount(count, 'cita', 'citas');
const unitsLabel = (count: number) => amount(count, 'unidad', 'unidades');

/** «3 tickets · 2 citas»: where the money of a day came from. */
export function originLabel({ tickets, visits }: Income): string {
  return [tickets && ticketsLabel(tickets), visits && visitsLabel(visits)]
    .filter(Boolean)
    .join(' · ');
}

/** Where a widget leads; whoever may not go there sees no link. */
export interface Link {
  label: string;
  url: string;
  query?: Record<string, string | number>;
}

/** A widget that is one headline figure with a line or two of context. */
export interface Figure {
  title: string;
  icon: IconName;
  value: number;
  format: (value: number) => string;
  details: string[];
  link?: Link;
}

function salesFigures(
  board: ManagementBoard,
  days: number,
  shared: boolean,
): Partial<Record<DashboardWidget, Figure>> {
  const { totals, previous, stock, purchases } = board;
  return {
    profit: {
      title: `Beneficio · ${days} días`,
      icon: 'coins',
      value: profitOf(totals),
      format: formatCents,
      details:
        totals.totalCents === 0
          ? ['Sin ventas todavía']
          : totals.costCents === 0
            ? ['Sin costes: añádelos a los productos en Stock']
            : [
                // The services have no cost to take off: with them, it says whose profit this is.
                shared
                  ? `De las ventas · margen ${marginPercent(totals)} %`
                  : `Margen ${marginPercent(totals)} % · coste ${formatCents(totals.costCents)}`,
                changeLabel(profitOf(totals), profitOf(previous), days),
              ],
    },
    stockValue: {
      title: 'Valor del stock',
      icon: 'box',
      value: stock.valueCents,
      format: formatCents,
      details: [
        `${amount(stock.products, 'producto', 'productos')} · ${unitsLabel(stock.units)}`,
        ...(stock.costValueCents > 0 ? [`A coste ${formatCents(stock.costValueCents)}`] : []),
      ],
    },
    purchases: {
      title: `Compras · ${days} días`,
      icon: 'truck-delivery',
      value: purchases.totalCents,
      format: formatCents,
      details: [`${amount(purchases.count, 'compra', 'compras')} · ${unitsLabel(purchases.units)}`],
      link: { label: 'Ver compras', url: '/gestion/compras' },
    },
  };
}

function visitFigures(
  board: AppointmentsBoard,
  days: number,
): Partial<Record<DashboardWidget, Figure>> {
  const { attended, previousAttended, missed, cancelled, booked } = board;
  return {
    appointments: {
      title: `Citas · ${days} días`,
      icon: 'users',
      value: attended,
      format: formatUnits,
      details: [
        changeLabel(attended, previousAttended, days, 'Ninguna atendida todavía'),
        `${formatUnits(missed)} no ${missed === 1 ? 'vino' : 'vinieron'} · ${amount(cancelled, 'cancelada', 'canceladas')}`,
      ],
    },
    booked: {
      title: 'Citas por venir',
      icon: 'notebook',
      value: booked.count,
      format: formatUnits,
      details: [`Suman ${formatCents(booked.totalCents)}`],
      link: { label: 'Ver la agenda', url: '/citas/agenda' },
    },
  };
}

/** What each service left of the income: their share when there are two, else its average. */
function incomeOrigin({ income, management, appointments }: Dashboard): string {
  const { totalCents, tickets, visits } = income.totals;
  if (management && appointments) {
    const sales = management.totals.totalCents;
    return `Ventas ${formatCents(sales)} · Citas ${formatCents(totalCents - sales)}`;
  }
  return management
    ? `${ticketsLabel(tickets)} · ticket medio ${formatCents(average(totalCents, tickets))}`
    : `${visitsLabel(visits)} · media ${formatCents(average(totalCents, visits))}`;
}

/** The headline figures of the services there are, by the widget that shows each. */
export function figuresOf(data: Dashboard): Partial<Record<DashboardWidget, Figure>> {
  const { income, management, appointments } = data;
  const days = income.days.length;
  const visits = appointments?.today;
  return {
    sales: {
      title: `Ingresos · ${days} días`,
      icon: 'receipt',
      value: income.totals.totalCents,
      format: formatCents,
      details: [
        changeLabel(income.totals.totalCents, income.previous.totalCents, days),
        incomeOrigin(data),
      ],
    },
    today: {
      title: 'Hoy',
      icon: 'calendar',
      value: income.today.totalCents,
      format: formatCents,
      details: [
        ...(management
          ? [`${ticketsLabel(management.today.tickets)} · ${unitsLabel(management.today.units)}`]
          : []),
        ...(visits
          ? [
              visits.left
                ? `${visitsLabel(visits.count)} · ${visits.left === 1 ? 'queda' : 'quedan'} ${visits.left}`
                : visitsLabel(visits.count),
            ]
          : []),
      ],
    },
    ...(management && salesFigures(management, days, !!appointments)),
    ...(appointments && visitFigures(appointments, days)),
  };
}

/** A row of a ranked list: the bar under it is relative to the largest one. */
export interface RankRow {
  id: string;
  label: string;
  value: string;
  /** 0–100 */
  width: number;
  look?: CategoryLook;
  link?: Omit<Link, 'label'>;
}

/** A widget that ranks something, the largest first. */
export interface Rank {
  title: string;
  /** What the figures are, when nothing else is across the title. */
  note?: string;
  link?: Link;
  rows: RankRow[];
}

function ranked<T>(
  items: readonly T[],
  size: (item: T) => number,
  row: (item: T) => Omit<RankRow, 'width'>,
): RankRow[] {
  const max = Math.max(0, ...items.map(size));
  return items.map((item) => ({
    ...row(item),
    width: max === 0 ? 0 : Math.max(MIN_BAR, Math.round((size(item) / max) * 100)),
  }));
}

const lookOf = (category: CategoryMark | null): CategoryLook => category ?? UNCATEGORIZED_LOOK;

/** The ranked lists of the services there are, by the widget that shows each. */
export function ranksOf({
  management,
  appointments,
}: Dashboard): Partial<Record<DashboardWidget, Rank>> {
  return {
    ...(management && {
      topProducts: {
        title: 'Más vendidos',
        link: { label: 'Ver en stock', url: '/gestion/stock', query: { orden: 'vendidos' } },
        rows: ranked(
          management.topProducts,
          (product) => product.units,
          ({ productId, name, units, category }) => ({
            id: productId,
            label: name,
            value: `${formatUnits(units)} uds.`,
            look: lookOf(category),
            link: { url: '/gestion/stock', query: { buscar: name, orden: 'vendidos' } },
          }),
        ),
      },
      categories: {
        title: 'Ventas por categoría',
        note: 'importe',
        rows: ranked(
          management.categories,
          (group) => group.totalCents,
          ({ category, totalCents }) => ({
            id: category?.id ?? 'none',
            label: category?.name ?? NO_CATEGORY,
            value: formatCents(totalCents),
            look: lookOf(category),
          }),
        ),
      },
      manufacturers: {
        title: 'Ventas por proveedor',
        link: { label: 'Proveedores', url: '/gestion/proveedores' },
        rows: ranked(
          management.manufacturers,
          (group) => group.totalCents,
          ({ manufacturer, totalCents }) => ({
            id: manufacturer?.id ?? 'none',
            label: manufacturer?.name ?? NO_MANUFACTURER,
            value: formatCents(totalCents),
            ...(manufacturer && {
              link: {
                url: '/gestion/stock',
                query: { proveedor: manufacturer.id, orden: 'vendidos' },
              },
            }),
          }),
        ),
      },
    }),
    ...(appointments && {
      topServices: {
        title: 'Servicios más pedidos',
        link: { label: 'Servicios', url: '/citas/servicios' },
        rows: ranked(
          appointments.services,
          (service) => service.count,
          ({ name, count }) => ({ id: name, label: name, value: visitsLabel(count) }),
        ),
      },
    }),
  };
}

/** A slice of the stock bar: how many products are in that state. */
export interface StockSlice {
  id: 'ok' | 'low' | 'out';
  label: string;
  count: number;
}

export const stockSlices = ({ ok, low, out }: ManagementBoard['stock']): StockSlice[] => [
  { id: 'ok', label: 'Con stock', count: ok },
  { id: 'low', label: 'Stock bajo', count: low },
  { id: 'out', label: 'Agotado', count: out },
];
