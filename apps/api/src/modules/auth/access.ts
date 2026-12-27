import { EXPORT_SERVICES, type ServiceId } from '@rayrecords/shared';
import type { FastifyInstance } from 'fastify';
import { ApiError } from '../../http/errors';

/**
 * Who may reach a route, besides having a session:
 * - `open`: any signed-in user (health, sign-in, the user's own account).
 * - `admin`: only admins (the administration area).
 * - a list of services: users having at least one of them.
 */
export type RouteAccess = 'open' | 'admin' | readonly ServiceId[];

/** One access for every method, or one for reading (GET, HEAD) and another for the rest. */
export type AccessRule = RouteAccess | { read: RouteAccess; write: RouteAccess };

/**
 * The single table that decides which service each route belongs to, by the first segment of its
 * path under `/api`. A route whose segment is not here makes the app refuse to start, so a new module
 * cannot be reachable by everyone just because nobody remembered to classify it.
 */
export const ROUTE_ACCESS: Readonly<Record<string, AccessRule>> = {
  health: 'open',
  auth: 'open',
  account: 'open',
  admin: 'admin',

  // Personal: the notes canvas, lists, calendar and expenses with accounts, as one service.
  notes: ['personal'],
  'note-cards': ['personal'],
  'note-groups': ['personal'],
  lists: ['personal'],
  items: ['personal'],
  calendar: ['personal'],
  events: ['personal'],
  accounts: ['personal'],
  transactions: ['personal'],
  imports: ['personal'],
  rules: ['personal'],
  categories: ['personal'],
  expenses: ['personal'],
  review: ['personal'],
  // A capture lands in a list or in a note card, both personal.
  capture: ['personal'],

  // Management: running the business.
  stock: ['management'],
  tickets: ['management'],
  sales: ['management'],
  vouchers: ['management'],
  cash: ['management'],
  'cash-closes': ['management'],
  'cash-movements': ['management'],
  manufacturers: ['management'],
  purchases: ['management'],
  dashboard: ['management'],
  // The shell shows the business name and logo to everyone; changing them is management.
  business: { read: 'open', write: ['management'] },

  // Restaurant: floor plans, reservations, the table planner and the restaurant settings.
  restaurant: ['restaurant'],

  // Appointments: the agenda, its services and hours, and the settings of the public page.
  appointments: ['appointments'],
  // The public booking pages: every route is `config.public` and never uses the session.
  book: 'open',

  // Exports, common to every service: any service that exports reaches them, and each request
  // is checked against the service it asks for (see `modules/exports/routes.ts`).
  exports: EXPORT_SERVICES,
};

/** Methods that only read: what a read-only access (or view) lets through. */
export const READ_METHODS = new Set(['GET', 'HEAD']);

/** The first segment of a route's path under `/api` (`lists` for `/api/lists/:id`). */
export function routeSegment(url: string): string {
  return url.replace(/^\/api(?=\/|$)/, '').split('/')[1] ?? '';
}

/**
 * The access of a route from its method and full URL (`GET /api/lists/:id`); `undefined` when
 * unclassified.
 */
export function classifyRoute(url: string, method: string): RouteAccess | undefined {
  const segment = routeSegment(url);
  if (!Object.hasOwn(ROUTE_ACCESS, segment)) return undefined;
  const rule = ROUTE_ACCESS[segment]!;
  if (typeof rule === 'object' && !Array.isArray(rule) && 'read' in rule) {
    return READ_METHODS.has(method.toUpperCase()) ? rule.read : rule.write;
  }
  return rule as RouteAccess;
}

export interface ClassifiedRoute {
  method: string;
  url: string;
  access: RouteAccess;
}

declare module 'fastify' {
  interface FastifyInstance {
    /** Every route of `/api` with its access, as classified when it was registered. */
    routeAccess: ClassifiedRoute[];
  }
  interface FastifyContextConfig {
    /** Set from `ROUTE_ACCESS` when the route is registered; never written by hand. */
    access?: RouteAccess;
    /** Still answers while the user must change their password (`/auth/me`, logout, the change). */
    allowedWhilePasswordChangeRequired?: boolean;
  }
}

/**
 * Classifies each route as it is registered on `api` (and its child plugins) and adds it to `table`.
 * It throws for a route missing from `ROUTE_ACCESS`, so the gap shows at startup (and in the tests)
 * instead of in production.
 */
export function registerRouteAccess(api: FastifyInstance, table: ClassifiedRoute[]): void {
  api.addHook('onRoute', (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    const accesses = methods.map((method) => classifyRoute(route.url, method));
    const access = accesses[0];
    if (access === undefined || accesses.some((other) => other === undefined)) {
      throw new Error(`Route ${route.url} has no service: add it to ROUTE_ACCESS`);
    }
    // A route serving several methods keeps one access: they must agree.
    if (accesses.some((other) => JSON.stringify(other) !== JSON.stringify(access))) {
      throw new Error(`Route ${route.url} mixes methods with different access: split it`);
    }
    route.config = { ...route.config, access };
    for (const method of methods) table.push({ method, url: route.url, access });
  });
}

/** The error a user gets for a service they do not have. */
export function serviceForbidden(): ApiError {
  return new ApiError(403, 'service_forbidden', 'No tienes acceso a este servicio');
}

/** Throws unless the signed-in user may reach a route with `access`. */
export function assertAccess(
  user: { role: 'admin' | 'user'; services: readonly ServiceId[] },
  access: RouteAccess,
): void {
  if (access === 'open') return;
  if (access === 'admin') {
    if (user.role !== 'admin') {
      throw new ApiError(403, 'admin_only', 'Solo un administrador puede hacer esto');
    }
    return;
  }
  if (!access.some((service) => user.services.includes(service))) throw serviceForbidden();
}
