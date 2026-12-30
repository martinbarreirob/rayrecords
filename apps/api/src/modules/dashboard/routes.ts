import {
  DEFAULT_TIME_ZONE,
  DashboardLayoutSchema,
  DashboardQuerySchema,
  DashboardSchema,
  startOfDayIn,
  todayIn,
} from '@rayrecords/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ObjectId } from 'mongodb';
import type { Collections } from '../../db/client';
import { hasSection } from '../auth/access';
import { APPOINTMENT_FIELDS, type CountedAppointment } from './appointments';
import type { ManagementSources } from './management';
import { spanOf, type Span } from './span';
import { summarize } from './summary';

async function managementSources(c: Collections, span: Span): Promise<ManagementSources> {
  // The newest tickets of all are among those of both periods, or there are none: a shop with no
  // sale in twice the period shows no recent tickets.
  const since = startOfDayIn(span.previousFrom, DEFAULT_TIME_ZONE);
  const [tickets, products, purchases, categories, manufacturers] = await Promise.all([
    c.tickets.find({ createdAt: { $gte: since }, voidedAt: { $exists: false } }).toArray(),
    c.products.find().toArray(),
    c.purchases.find({ date: { $gte: span.from, $lte: span.to } }).toArray(),
    c.stockCategories.find().toArray(),
    c.manufacturers.find().project<{ _id: ObjectId; name: string }>({ name: 1 }).toArray(),
  ]);
  return { tickets, products, purchases, categories, manufacturers };
}

const appointmentsSource = (c: Collections, span: Span) =>
  c.appointments
    .find({ kind: 'appointment', date: { $gte: span.previousFrom } })
    .project<CountedAppointment>(APPOINTMENT_FIELDS)
    .sort({ date: 1, time: 1 })
    .toArray();

export const dashboardRoutes: FastifyPluginAsyncZod = async (app) => {
  const c = app.data;

  /**
   * The dashboard in one request: what came in over the last `days` days (7, 30 or 90) against the
   * same span before, and the part of each service whose dashboard the user has.
   */
  app.get(
    '/dashboard',
    { schema: { querystring: DashboardQuerySchema, response: { 200: DashboardSchema } } },
    async ({ query: { days }, user }) => {
      const now = new Date();
      const span = spanOf(days, todayIn(DEFAULT_TIME_ZONE, now));
      const [management, appointments] = await Promise.all([
        hasSection(user, 'management.dashboard') ? managementSources(c, span) : undefined,
        hasSection(user, 'appointments.dashboard') ? appointmentsSource(c, span) : undefined,
      ]);
      return summarize({ management, appointments }, days, DEFAULT_TIME_ZONE, now);
    },
  );

  /**
   * The arrangement of the dashboard (which widgets, in what order and at what size). It is a
   * preference of the user, kept on the account like the arrangement of the lists.
   */
  app.get(
    '/dashboard/layout',
    { schema: { response: { 200: DashboardLayoutSchema } } },
    async (request) => {
      const user = await app.db.collections.users.findOne(
        { _id: new ObjectId(request.user!.id) },
        { projection: { dashboardLayout: 1 } },
      );
      return { tiles: user?.dashboardLayout ?? [] };
    },
  );

  /** Replaces the whole arrangement; an empty one goes back to the default. */
  app.put(
    '/dashboard/layout',
    { schema: { body: DashboardLayoutSchema, response: { 200: DashboardLayoutSchema } } },
    async (request) => {
      // A widget appears once: the first mention wins.
      const seen = new Set<string>();
      const tiles = request.body.tiles.filter((tile) => !seen.has(tile.id) && seen.add(tile.id));
      await app.db.collections.users.updateOne(
        { _id: new ObjectId(request.user!.id) },
        { $set: { dashboardLayout: tiles } },
      );
      return { tiles };
    },
  );
};
