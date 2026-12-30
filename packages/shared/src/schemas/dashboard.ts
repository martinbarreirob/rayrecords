import { z } from 'zod';
import { DASHBOARD_MAX_H, DASHBOARD_MAX_W, DASHBOARD_WIDGETS } from '../dashboard-constants';
import { AppointmentSchema } from './appointments';
import { Cents, DateOnlySchema, IsoDateTime, ObjectIdString } from './common';
import { StockCategorySchema } from './stock';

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
 * What came in over some span, from every service the user has: the sales of the till and the
 * appointments attended. An appointment charged at the till is in its ticket, and its money counts
 * once. `visits` are all the appointments attended.
 */
export const IncomeSchema = z.object({ totalCents: Cents, tickets: Count, visits: Count });
export type Income = z.infer<typeof IncomeSchema>;

/** A category as it is shown next to a figure. */
const CategoryMarkSchema = StockCategorySchema.omit({ createdAt: true });
export type CategoryMark = z.infer<typeof CategoryMarkSchema>;

/** What the dashboard shows of the management. */
export const ManagementBoardSchema = z.object({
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
      category: CategoryMarkSchema.nullable(),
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
      category: CategoryMarkSchema.nullable(),
      units: z.number().int(),
      totalCents: Cents,
    }),
  ),
  /** Sales of the period by the product's current manufacturer; `null` gathers the rest. */
  manufacturers: z.array(
    z.object({
      manufacturer: z.object({ id: ObjectIdString, name: z.string() }).nullable(),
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
export type ManagementBoard = z.infer<typeof ManagementBoardSchema>;

/** What the dashboard shows of the appointments. Attended is what was marked as such. */
export const AppointmentsBoardSchema = z.object({
  /** The period, and the same number of days before it. */
  attended: Count,
  previousAttended: Count,
  missed: Count,
  cancelled: Count,
  /** The price of the ones attended, charged at the till or not. */
  totalCents: Cents,
  /** Today's, leaving out the cancelled ones, and how many of them are still to come. */
  today: z.object({ count: Count, left: Count }),
  /** Everything booked from now on, whatever the day. */
  booked: z.object({ count: Count, totalCents: Cents }),
  /** The next ones to come, at most five. */
  next: z.array(
    AppointmentSchema.pick({
      id: true,
      date: true,
      time: true,
      name: true,
      serviceName: true,
      staffName: true,
    }),
  ),
  /** The services attended most in the period, at most five. */
  services: z.array(z.object({ name: z.string(), count: Count, totalCents: Cents })),
});
export type AppointmentsBoard = z.infer<typeof AppointmentsBoardSchema>;

/**
 * The dashboard of a business, worked out by the server in one go: what came in from all the
 * services of the user together, and the part of each one they have. Days are calendar days in the
 * app's time zone; the period ends today and `days` has one entry per day, also for the quiet ones.
 */
export const DashboardSchema = z.object({
  from: DateOnlySchema,
  to: DateOnlySchema,
  income: z.object({
    days: z.array(IncomeSchema.extend({ date: DateOnlySchema })),
    totals: IncomeSchema,
    previous: IncomeSchema,
    today: IncomeSchema,
  }),
  management: ManagementBoardSchema.optional(),
  appointments: AppointmentsBoardSchema.optional(),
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
