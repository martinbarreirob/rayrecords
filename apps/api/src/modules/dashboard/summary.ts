import { wallTimeIn, type Dashboard } from '@rayrecords/shared';
import { summarizeAppointments, type CountedAppointment } from './appointments';
import { summarizeManagement, type ManagementSources } from './management';
import { incomeTally, spanOf } from './span';

/** What each service of the user is worked out from; missing, the user does not have it. */
export interface DashboardSources {
  management?: ManagementSources | undefined;
  appointments?: readonly CountedAppointment[] | undefined;
}

/** The dashboard of a business: the part of each service, and what came in from all of them. */
export function summarize(
  { management, appointments }: DashboardSources,
  days: number,
  timeZone: string,
  at: Date = new Date(),
): Dashboard {
  const now = wallTimeIn(timeZone, at);
  const span = spanOf(days, now.date);
  const income = incomeTally(span);
  const parts = {
    ...(management && {
      management: summarizeManagement(management, span, timeZone, income),
    }),
    ...(appointments && {
      appointments: summarizeAppointments(appointments, span, now, income, !!management),
    }),
  };
  return {
    from: span.from,
    to: span.to,
    income: {
      days: income.days(),
      totals: income.totals,
      previous: income.previous,
      today: income.today,
    },
    ...parts,
  };
}
