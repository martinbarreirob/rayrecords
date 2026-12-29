import { EXPORT_SECTIONS, type SectionId } from '@rayrecords/shared';
import type { FastifyInstance } from 'fastify';
import { ApiError } from '../../http/errors';

/**
 * Who may reach a route, besides having a session:
 * - `open`: any signed-in user (health, sign-in, the user's own account).
 * - `admin`: only admins (the administration area).
 * - a list of sections: users having at least one of them.
 */
export type RouteAccess = 'open' | 'admin' | readonly SectionId[];

type Method = 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * One access for every method, or one for reading (GET, HEAD) and another for the rest, where a
 * method may have its own.
 */
export type AccessRule =
  RouteAccess | ({ read: RouteAccess; write: RouteAccess } & Partial<Record<Method, RouteAccess>>);

/**
 * The single table that decides which sections reach each route, by its path under `/api`. The
 * longest entry that starts the path wins, segment by segment. A route with no entry makes the app
 * refuse to start, so a new module cannot be reachable by everyone just because nobody remembered to
 * classify it.
 *
 * A screen reads what other screens own (the till reads the stock), so a list names every section
 * whose screen calls the route, its owner first. A call added to a screen adds its section here.
 */
export const ROUTE_ACCESS: Readonly<Record<string, AccessRule>> = {
  '/health': 'open',
  '/auth': 'open',
  '/account': 'open',
  '/admin': 'admin',

  // Notes. A capture goes to a list or to a note: its handler keeps to what the user has.
  '/notes': ['personal.notes'],
  '/note-cards': ['personal.notes'],
  '/note-groups': ['personal.notes'],
  '/capture': ['personal.notes', 'personal.lists'],

  // Lists. A note names the list it belongs to and the calendar opens an item with its list; the
  // events are also a locked list of the lists screen.
  '/lists': {
    read: ['personal.lists', 'personal.notes', 'personal.calendar'],
    write: ['personal.lists'],
  },
  '/lists/layout': ['personal.lists'],
  '/lists/:id/items': ['personal.lists'],
  '/items': ['personal.lists'],
  '/events': ['personal.calendar', 'personal.lists'],
  '/calendar': ['personal.calendar'],

  '/accounts': ['personal.expenses'],
  '/transactions': ['personal.expenses'],
  '/imports': ['personal.expenses'],
  '/rules': ['personal.expenses'],
  '/categories': ['personal.expenses'],
  '/expenses': ['personal.expenses'],
  '/review': ['personal.expenses'],

  // The dashboard adds everything up itself; it only reads the names of categories and suppliers.
  '/dashboard': ['management.dashboard'],

  // Stock. The till and a purchase pick products, a supplier counts theirs; a purchase also creates
  // the products that arrive and updates their prices.
  '/stock/products': {
    read: ['management.stock', 'management.sales', 'management.purchases', 'management.suppliers'],
    write: ['management.stock', 'management.purchases'],
    DELETE: ['management.stock'],
  },
  '/stock/categories': {
    read: ['management.stock', 'management.sales', 'management.dashboard'],
    write: ['management.stock'],
  },
  '/sales/top-products': ['management.stock', 'management.sales'],

  // Selling makes the ticket; everything done to it afterwards belongs to Tickets. The till looks up
  // the ticket or voucher a customer brings, by its number or code, and hands out compensation
  // vouchers; Caja lists the tickets of a close.
  '/tickets': {
    read: ['management.tickets', 'management.cash'],
    write: ['management.sales'],
  },
  '/tickets/lookup': ['management.sales'],
  '/tickets/:id': ['management.tickets'],
  '/vouchers': {
    read: ['management.tickets'],
    write: ['management.sales'],
  },
  '/vouchers/:code': ['management.tickets', 'management.sales'],
  '/vouchers/:id': ['management.tickets'],

  '/cash': ['management.cash'],
  '/cash-closes': ['management.cash'],
  '/cash-movements': ['management.cash'],

  '/purchases': ['management.purchases'],
  // Suppliers. A product and a purchase choose one, and create it when it is new.
  '/manufacturers': {
    read: [
      'management.suppliers',
      'management.stock',
      'management.purchases',
      'management.dashboard',
    ],
    write: ['management.suppliers'],
    POST: ['management.suppliers', 'management.stock', 'management.purchases'],
  },

  // The shell shows the business name and logo to everyone; «Formato de ticket» changes them.
  '/business': { read: 'open', write: ['management.tickets'] },

  // Any section that exports something; each block asked for is checked (`modules/exports/routes.ts`).
  '/exports': EXPORT_SECTIONS,

  // Restaurant. The book and the service both show the plan and assign tables; the service can keep
  // a suggested layout as a new plan.
  '/restaurant/settings': {
    read: [
      'restaurant.settings',
      'restaurant.reservations',
      'restaurant.service',
      'restaurant.plan',
    ],
    write: ['restaurant.settings'],
  },
  '/restaurant/plans': {
    read: ['restaurant.plan', 'restaurant.reservations', 'restaurant.service'],
    write: ['restaurant.plan'],
  },
  '/restaurant/plans/:id/duplicate': ['restaurant.plan', 'restaurant.service'],
  '/restaurant/reservations': {
    read: ['restaurant.reservations', 'restaurant.service'],
    write: ['restaurant.reservations'],
    PATCH: ['restaurant.reservations', 'restaurant.service'],
  },
  '/restaurant/availability': ['restaurant.reservations', 'restaurant.service'],
  '/restaurant/assign': ['restaurant.service'],
  '/restaurant/layout-suggestion': ['restaurant.service'],

  // Appointments. Each screen keeps its part of the settings: the handler checks which one is
  // changed.
  '/appointments': {
    // «Personal» looks at who has appointments on the days somebody is away.
    read: ['appointments.agenda', 'appointments.staff'],
    write: ['appointments.agenda'],
  },
  '/appointments/settings': [
    'appointments.agenda',
    'appointments.staff',
    'appointments.services',
    'appointments.page',
  ],
  '/appointments/clients': ['appointments.clients'],
  '/appointments/close-days': ['appointments.agenda'],
  '/appointments/page': ['appointments.page'],
  '/appointments/page/free': ['appointments.page'],
  // The public booking pages: every route is `config.public` and never uses the session.
  '/book': 'open',
};

/** Methods that only read: what a read-only access (or view) lets through. */
export const READ_METHODS = new Set(['GET', 'HEAD']);

/** The first segment of a route's path under `/api` (`lists` for `/api/lists/:id`). */
export function routeSegment(url: string): string {
  return url.replace(/^\/api(?=\/|$)/, '').split('/')[1] ?? '';
}

/** The entry of `ROUTE_ACCESS` that covers a path under `/api`: the longest one that starts it. */
export function accessEntry(path: string): string | undefined {
  for (let entry = path; entry; entry = entry.slice(0, entry.lastIndexOf('/'))) {
    if (Object.hasOwn(ROUTE_ACCESS, entry)) return entry;
  }
  return undefined;
}

/**
 * The access of a route from its method and full URL (`GET /api/lists/:id`); `undefined` when
 * unclassified.
 */
export function classifyRoute(url: string, method: string): RouteAccess | undefined {
  const entry = accessEntry(url.replace(/^\/api(?=\/|$)/, ''));
  if (entry === undefined) return undefined;
  const rule = ROUTE_ACCESS[entry]!;
  if (typeof rule === 'string' || !('read' in rule)) return rule;
  const verb = method.toUpperCase();
  if (READ_METHODS.has(verb)) return rule.read;
  return rule[verb as Method] ?? rule.write;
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
      throw new Error(`Route ${route.url} has no section: add it to ROUTE_ACCESS`);
    }
    // A route serving several methods keeps one access: they must agree.
    if (accesses.some((other) => JSON.stringify(other) !== JSON.stringify(access))) {
      throw new Error(`Route ${route.url} mixes methods with different access: split it`);
    }
    route.config = { ...route.config, access };
    for (const method of methods) table.push({ method, url: route.url, access });
  });
}

/** The error a user gets for a section they do not have. */
export function serviceForbidden(): ApiError {
  return new ApiError(403, 'service_forbidden', 'No tienes acceso a esta sección');
}

/** Whether the user has one of `sections`: for a handler that depends on what else they may use. */
export function hasSection(
  user: { sections: readonly SectionId[] } | null,
  ...sections: readonly SectionId[]
): boolean {
  return !!user && sections.some((section) => user.sections.includes(section));
}

/** Throws unless the signed-in user may reach a route with `access`. */
export function assertAccess(
  user: { role: 'admin' | 'user'; sections: readonly SectionId[] },
  access: RouteAccess,
): void {
  if (access === 'open') return;
  if (access === 'admin') {
    if (user.role !== 'admin') {
      throw new ApiError(403, 'admin_only', 'Solo un administrador puede hacer esto');
    }
    return;
  }
  if (!hasSection(user, ...access)) throw serviceForbidden();
}

/** What says who an account is and how to enter it: its details, its sessions and its business. */
const DEMO_LOCKED = new Set(['account', 'business']);

/**
 * Strangers use a demo account, and the next one has to find it as it was: its data can be changed,
 * the account itself cannot.
 */
export function assertDemoAllows(method: string, routeUrl: string): void {
  if (READ_METHODS.has(method.toUpperCase()) || !DEMO_LOCKED.has(routeSegment(routeUrl))) return;
  throw new ApiError(
    403,
    'demo_locked',
    'En una cuenta de demostración no se pueden cambiar los datos de la cuenta',
  );
}
