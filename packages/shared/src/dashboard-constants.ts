/*
 * What the dashboard is made of. No Zod here, so the web can import it without pulling Zod into its
 * bundle.
 */

/**
 * What the dashboard can show; each one is a widget the user places, sizes or hides. Accounts keep
 * these names in their arrangement: `sales` and `daily` are the income of every service, not only
 * the sales.
 */
export const DASHBOARD_WIDGETS = [
  'sales',
  'profit',
  'today',
  'stockValue',
  'purchases',
  'daily',
  'topStock',
  'topProducts',
  'categories',
  'manufacturers',
  'lowStock',
  'recentTickets',
  'appointments',
  'booked',
  'nextAppointments',
  'topServices',
] as const;
export type DashboardWidget = (typeof DASHBOARD_WIDGETS)[number];

/** The dashboard grid has four columns; a widget takes one to four of them and one to three rows. */
export const DASHBOARD_MAX_W = 4;
export const DASHBOARD_MAX_H = 3;
