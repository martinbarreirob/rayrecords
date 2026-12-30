import { isAhead, type AppointmentsBoard, type Now } from '@rayrecords/shared';
import type { AppointmentDoc } from '../../db/documents';
import { partOf, type IncomeTally, type Span } from './span';

const NEXT = 5;
const TOP_SERVICES = 5;
const NO_SERVICE = 'Sin servicio';

/** What is read of an appointment to count it. */
export const APPOINTMENT_FIELDS = {
  kind: 1,
  date: 1,
  time: 1,
  status: 1,
  name: 1,
  serviceName: 1,
  staffName: 1,
  priceCents: 1,
  ticketId: 1,
} as const;
export type CountedAppointment = Pick<AppointmentDoc, '_id' | keyof typeof APPOINTMENT_FIELDS>;

/**
 * What the dashboard shows of the appointments, and what they left added to the `income` of the
 * business. `appointments` go in order and hold at least both periods and all the days to come.
 * `sales` says that the tickets are in that income too: one charged at the till is already there.
 */
export function summarizeAppointments(
  appointments: readonly CountedAppointment[],
  span: Span,
  now: Now,
  income: IncomeTally,
  sales: boolean,
): AppointmentsBoard {
  const board: AppointmentsBoard = {
    attended: 0,
    previousAttended: 0,
    missed: 0,
    cancelled: 0,
    totalCents: 0,
    today: { count: 0, left: 0 },
    booked: { count: 0, totalCents: 0 },
    next: [],
    services: [],
  };
  const services = new Map<string, AppointmentsBoard['services'][number]>();

  for (const doc of appointments) {
    if (doc.kind === 'block') continue;
    const { date, time, status, name, serviceName, staffName, priceCents = 0 } = doc;
    const ahead = isAhead(doc, now);
    if (ahead) {
      board.booked.count += 1;
      board.booked.totalCents += priceCents;
      if (board.next.length < NEXT) {
        board.next.push({
          id: doc._id.toHexString(),
          date,
          time,
          name,
          ...(serviceName && { serviceName }),
          ...(staffName && { staffName }),
        });
      }
    }
    if (date === span.to && status !== 'cancelled') {
      board.today.count += 1;
      if (ahead) board.today.left += 1;
    }

    const part = partOf(span, date);
    if (!part) continue;
    if (status === 'done') {
      income.add(date, { visits: 1, totalCents: sales && doc.ticketId ? 0 : priceCents });
      if (part === 'previous') {
        board.previousAttended += 1;
        continue;
      }
      board.attended += 1;
      board.totalCents += priceCents;
      const label = serviceName ?? NO_SERVICE;
      const service = services.get(label) ?? { name: label, count: 0, totalCents: 0 };
      service.count += 1;
      service.totalCents += priceCents;
      services.set(label, service);
    } else if (part === 'period') {
      if (status === 'no_show') board.missed += 1;
      else if (status === 'cancelled') board.cancelled += 1;
    }
  }

  board.services = [...services.values()]
    .sort((a, b) => b.count - a.count || b.totalCents - a.totalCents)
    .slice(0, TOP_SERVICES);
  return board;
}
