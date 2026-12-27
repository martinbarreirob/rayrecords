import { z } from 'zod';
import { DASHBOARD_MAX_H, DASHBOARD_MAX_W, DASHBOARD_WIDGETS } from '../dashboard-constants';
import { Cents, DateOnlySchema, IsoDateTime, ObjectIdString } from './common';

const Count = z.number().int().nonnegative();

/**
 * What was sold over some span: money (VAT included), number of tickets and units. `totalCents`
 * is what the till counts as sales (`ticketSalesCents`); `goodsCents` is what the goods that left are worth,
 * however they were paid, and `vatCents` (the VAT inside it) and `costCents` (what those units cost
 * the business, before VAT) go with it: the profit is `goodsCents - vatCents - costCents`. All of
 * them can be below zero, on a day with more given back than sold.
 */
export const SalesTotalsSchema = z.object({
  totalCents: Cents,
  goodsCents: Cents,
  vatCents: Cents,
  costCents: Cents,
  tickets: Count,
  units: z.number().int(),
});
export type SalesTotals = z.infer<typeof SalesTotalsSchema>;

/** How many days the dashboard can look back. */
export const DASHBOARD_PERIODS = [7, 30, 90] as const;
export const DashboardQuerySchema = z.object({
  days: z.coerce
    .number()
    .refine((value) => (DASHBOARD_PERIODS as readonly number[]).includes(value), 'Invalid period')
    .default(30),
});

/**
 * Everything the management dashboard shows, worked out by the server in one go. Days are
 * calendar days in the app's time zone; the period ends today and `days` has one entry per day,
 * also for the days with no sales.
 */
export const DashboardSchema = z.object({
  from: DateOnlySchema,
  to: DateOnlySchema,
  days: z.array(SalesTotalsSchema.extend({ date: DateOnlySchema })),
  totals: SalesTotalsSchema,
  /** The same number of days right before the period, to compare against. */
  previous: SalesTotalsSchema,
  today: SalesTotalsSchema,
  /** Best sellers of the period by units, at most five. */
  topProducts: z.array(
    z.object({
      productId: ObjectIdString,
      name: z.string(),
      /** The product's current category; `null` when it has none or was deleted. */
      categoryId: ObjectIdString.nullable(),
      units: Count,
      totalCents: Cents,
    }),
  ),
  /**
   * Sales of the period by the product's current category; `null` gathers the rest. Below zero when
   * more was given back than sold.
   */
  categories: z.array(
    z.object({
      categoryId: ObjectIdString.nullable(),
      units: z.number().int(),
      totalCents: Cents,
    }),
  ),
  /** Sales of the period by the product's current manufacturer; `null` gathers the rest. */
  manufacturers: z.array(
    z.object({
      manufacturerId: ObjectIdString.nullable(),
      units: z.number().int(),
      totalCents: Cents,
    }),
  ),
  /** What was bought in the period: number of purchases, units and amount with VAT. */
  purchases: z.object({ count: Count, units: Count, totalCents: Cents.nonnegative() }),
  /** Products sold out or at their minimum, the emptiest first; at most eight. */
  lowStock: z.array(
    z.object({ id: ObjectIdString, name: z.string(), quantity: Count, minQuantity: Count }),
  ),
  /** The stock as it is now, whatever the period. */
  stock: z.object({
    products: Count,
    units: Count,
    /** What the stock would sell for at the unit price. */
    valueCents: Cents.nonnegative(),
    /** What the stock cost the business, at the unit cost. */
    costValueCents: Cents.nonnegative(),
    ok: Count,
    low: Count,
    out: Count,
  }),
  /**
   * The best sellers of the period still in the catalogue, most sold first, with the stock left
   * of each (`quantity`, against its `minQuantity`); at most six.
   */
  topStock: z.array(
    z.object({
      id: ObjectIdString,
      name: z.string(),
      units: Count,
      quantity: Count,
      minQuantity: Count,
    }),
  ),
  /** The last six tickets. */
  recentTickets: z.array(
    z.object({
      id: ObjectIdString,
      number: z.number().int().positive(),
      createdAt: IsoDateTime,
      /** Below zero on an exchange that gave back more than it took (the rest became a voucher). */
      totalCents: Cents,
      /** Units sold minus units given back: below zero on such an exchange too. */
      units: z.number().int(),
    }),
  ),
});
export type Dashboard = z.infer<typeof DashboardSchema>;

export const DashboardTileSchema = z.object({
  id: z.enum(DASHBOARD_WIDGETS),
  w: z.number().int().min(1).max(DASHBOARD_MAX_W),
  h: z.number().int().min(1).max(DASHBOARD_MAX_H),
});
export type DashboardTile = z.infer<typeof DashboardTileSchema>;

/**
 * The arrangement of the dashboard, in reading order: only the widgets in it are shown. Empty
 * means the user has not arranged anything and the web shows its default arrangement.
 */
export const DashboardLayoutSchema = z.object({
  tiles: z.array(DashboardTileSchema).max(DASHBOARD_WIDGETS.length),
});
export type DashboardLayout = z.infer<typeof DashboardLayoutSchema>;
