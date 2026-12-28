import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { DEFAULT_TRUSTED_PROXIES, type Config } from './config';
import type { Collections, Database } from './db/client';
import { scopedCollections } from './db/scope';
import { registerErrorHandling } from './http/errors';
import { accountRoutes } from './modules/account/routes';
import { adminRoutes } from './modules/admin/routes';
import { registerRouteAccess, type ClassifiedRoute } from './modules/auth/access';
import { authRoutes } from './modules/auth/routes';
import { businessRoutes } from './modules/business/routes';
import { registerAuthGuard } from './modules/auth/guard';
import { dashboardRoutes } from './modules/dashboard/routes';
import { expensesRoutes } from './modules/expenses/routes';
import { reviewRoutes } from './modules/expenses/review-routes';
import { healthRoutes } from './modules/health/routes';
import { accountsRoutes } from './modules/accounts/routes';
import { calendarRoutes } from './modules/calendar/routes';
import { eventsRoutes } from './modules/calendar/events';
import { captureRoutes } from './modules/capture/routes';
import { itemsRoutes } from './modules/items/routes';
import { listsRoutes } from './modules/lists/routes';
import { manufacturersRoutes } from './modules/manufacturers/routes';
import { noteCardsRoutes } from './modules/note-cards/routes';
import { notesRoutes } from './modules/notes/routes';
import { purchasesRoutes } from './modules/purchases/routes';
import { restaurantRoutes } from './modules/restaurant/routes';
import { exportsRoutes } from './modules/exports/routes';
import { salesRoutes } from './modules/sales/routes';
import { vouchersRoutes } from './modules/vouchers/routes';
import { appointmentsRoutes } from './modules/appointments/routes';
import { bookRoutes } from './modules/appointments/public-routes';
import { appointmentClientsRoutes } from './modules/appointments/client-routes';
import { AppointmentMails } from './modules/appointments/mails';
import { silentMailer, type Mailer } from './mail/mailer';
import { cashRoutes } from './modules/cash/routes';
import { stockRoutes } from './modules/stock/routes';

declare module 'fastify' {
  interface FastifyInstance {
    db: Database;
    /** The data of the user making the request (see `db/scope.ts`). */
    data: Collections;
    appointmentMails: AppointmentMails;
  }
}

export interface AppOptions {
  config: Pick<Config, 'nodeEnv' | 'logLevel'> &
    Partial<Pick<Config, 'allowedOrigins' | 'trustProxy' | 'publicUrl'>>;
  database: Database;
  /** How emails leave; without one, none does. */
  mailer?: Mailer;
}

export async function buildApp({
  config,
  database,
  mailer = silentMailer,
}: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    // Runs behind a reverse proxy: X-Forwarded-* gives the client IP and protocol, but only when the
    // peer is a trusted proxy (by default loopback and private networks). The client address is
    // the rightmost untrusted entry, so a header written by the client cannot dodge the rate limits.
    trustProxy: config.trustProxy ?? [...DEFAULT_TRUSTED_PROXIES],
    logger:
      config.nodeEnv === 'development'
        ? { level: config.logLevel, transport: { target: 'pino-pretty' } }
        : { level: config.logLevel },
  });

  // Zod schemas from @rayrecords/shared validate input and serialize output.
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandling(app);

  app.decorate('db', database);
  app.decorate('data', scopedCollections());
  // Emails go out behind the answer; closing waits for the ones on their way.
  const mails = new AppointmentMails(mailer, config.publicUrl ?? '', app.log);
  app.decorate('appointmentMails', mails);
  app.addHook('onClose', () => mails.idle());
  const routeAccess: ClassifiedRoute[] = [];
  app.decorate('routeAccess', routeAccess);
  await app.register(cookie);

  // Responses are tied to the session, so they must never be cached. The other security headers
  // (nosniff, framing, referrer, CSP) are set once, by nginx.
  app.addHook('onSend', (_request, reply, payload, done) => {
    reply.header('Cache-Control', 'no-store');
    done(null, payload);
  });

  // No global limit: only routes that set `config.rateLimit` (login) are limited.
  await app.register(rateLimit, { global: false });

  // Every module lives under /api, the path the proxy forwards here.
  await app.register(
    async (api) => {
      // Registered first so its hooks cover every route added after it. All of /api requires a
      // session except routes marked `config.public`.
      registerAuthGuard(api, { allowedOrigins: config.allowedOrigins ?? [] });
      // Every route gets the service it belongs to from one table (see `modules/auth/access.ts`).
      registerRouteAccess(api, routeAccess);

      await api.register(healthRoutes);
      await api.register(authRoutes);
      await api.register(accountRoutes);
      await api.register(adminRoutes);
      await api.register(listsRoutes);
      await api.register(itemsRoutes);
      await api.register(notesRoutes);
      await api.register(noteCardsRoutes);
      await api.register(captureRoutes);
      await api.register(calendarRoutes);
      await api.register(eventsRoutes);
      await api.register(accountsRoutes);
      await api.register(expensesRoutes);
      await api.register(reviewRoutes);
      await api.register(stockRoutes);
      await api.register(salesRoutes);
      await api.register(vouchersRoutes);
      await api.register(cashRoutes);
      await api.register(manufacturersRoutes);
      await api.register(purchasesRoutes);
      await api.register(dashboardRoutes);
      await api.register(businessRoutes);
      await api.register(restaurantRoutes);
      await api.register(appointmentsRoutes);
      await api.register(appointmentClientsRoutes);
      await api.register(bookRoutes);
      await api.register(exportsRoutes);
    },
    { prefix: '/api' },
  );

  return app;
}
