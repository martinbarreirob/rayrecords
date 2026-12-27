import { SERVICE_IDS, type ServiceId } from '@rayrecords/shared';
import Fastify from 'fastify';
import { ObjectId } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness, type TestUser } from '../../test/harness';
import { ROUTE_ACCESS, classifyRoute, registerRouteAccess, type ClassifiedRoute } from './access';

const h = await createHarness();

const SOME_ID = 'a'.repeat(24);

/** A URL that reaches the route: parameters filled with something of the right shape. */
const fill = (url: string) =>
  url
    .replace(/^\/api/, '')
    .replace(/:id\b|:productId\b/g, SOME_ID)
    .replace(/:date\b/g, '2026-01-01')
    .replace(/:[a-zA-Z]+/g, 'x');

describe('classifyRoute', () => {
  it('reads the first segment under /api', () => {
    expect(classifyRoute('/api/lists/:id/items', 'GET')).toEqual(['personal']);
    expect(classifyRoute('/api/exports/preview', 'GET')).toEqual(['management']);
    expect(classifyRoute('/api/restaurant/plans', 'GET')).toEqual(['restaurant']);
    expect(classifyRoute('/api/admin/users', 'POST')).toBe('admin');
    expect(classifyRoute('/api/health', 'GET')).toBe('open');
    expect(classifyRoute('/api/capture', 'POST')).toEqual(['personal']);
  });

  it('gives the business settings one access for reading and another for writing', () => {
    expect(classifyRoute('/api/business', 'GET')).toBe('open');
    expect(classifyRoute('/api/business', 'HEAD')).toBe('open');
    expect(classifyRoute('/api/business', 'PUT')).toEqual(['management']);
  });

  it('leaves unknown segments unclassified, including inherited object keys', () => {
    expect(classifyRoute('/api/unknown', 'GET')).toBeUndefined();
    expect(classifyRoute('/api/constructor', 'GET')).toBeUndefined();
    expect(classifyRoute('/api', 'GET')).toBeUndefined();
  });

  it('makes the app refuse to start with an unclassified route', async () => {
    const app = Fastify();
    const start = async () => {
      await app.register(
        async (api) => {
          registerRouteAccess(api, []);
          api.get('/brand-new', async () => ({}));
        },
        { prefix: '/api' },
      );
      await app.ready();
    };
    await expect(start()).rejects.toThrow(/ROUTE_ACCESS/);
    await app.close().catch(() => {});
  });
});

// Each test signs users in (scrypt) and opens their collections: slow when every suite runs at once.
describe.skipIf(!h)('route access (integration)', { timeout: 30_000 }, () => {
  const harness = h ?? ({} as Harness);
  const only = {} as Record<ServiceId, TestUser>;
  let none: TestUser;

  beforeAll(async () => {
    for (const service of SERVICE_IDS) {
      only[service] = await harness.createUser(`only-${service}`, undefined, {
        services: [service],
      });
    }
    // A user whose list is empty (only an admin could leave it so by hand): reaches only the open routes.
    await harness.database.collections.users.insertOne({
      ...(await harness.database.collections.users.findOne({ username: 'only-personal' }))!,
      _id: new ObjectId(),
      username: 'nothing',
      services: [],
    });
    none = await harness.signIn('nothing');
  });

  afterAll(async () => {
    await h?.close();
  });

  it('classifies every registered route, with the expected service', () => {
    const routes: ClassifiedRoute[] = harness.app.routeAccess;
    expect(routes.length).toBeGreaterThan(80);
    for (const route of routes) {
      expect(route.url.startsWith('/api/'), route.url).toBe(true);
      expect(route.access, `${route.method} ${route.url}`).toEqual(
        classifyRoute(route.url, route.method),
      );
    }
    const accessOf = (key: string) => {
      // `METHOD /url` for one method, a bare URL for whichever route has it.
      const [method, url] = key.includes(' ') ? key.split(' ') : [undefined, key];
      return routes.find((r) => r.url === url && (!method || r.method === method))?.access;
    };
    const expected: Record<string, unknown> = {
      '/api/health': 'open',
      'POST /api/auth/login': 'open',
      'POST /api/auth/password-reset-request': 'open',
      '/api/auth/me': 'open',
      '/api/auth/password-token/:token': 'open',
      '/api/account': 'open',
      '/api/account/sessions': 'open',
      '/api/admin/users': 'admin',
      '/api/admin/audit': 'admin',
      '/api/admin/password-reset-requests': 'admin',
      '/api/notes': ['personal'],
      '/api/note-cards': ['personal'],
      '/api/note-groups': ['personal'],
      '/api/lists': ['personal'],
      '/api/items': ['personal'],
      '/api/lists/layout': ['personal'],
      '/api/calendar': ['personal'],
      '/api/events': ['personal'],
      '/api/accounts': ['personal'],
      '/api/transactions': ['personal'],
      '/api/imports': ['personal'],
      '/api/rules': ['personal'],
      '/api/categories': ['personal'],
      '/api/expenses/summary': ['personal'],
      '/api/review/queue': ['personal'],
      '/api/capture': ['personal'],
      '/api/stock/products': ['management'],
      '/api/tickets': ['management'],
      '/api/sales/top-products': ['management'],
      '/api/vouchers': ['management'],
      '/api/cash/current': ['management'],
      '/api/cash-closes': ['management'],
      '/api/cash-movements': ['management'],
      '/api/manufacturers': ['management'],
      '/api/purchases': ['management'],
      '/api/dashboard': ['management'],
      'GET /api/business': 'open',
      'PUT /api/business': ['management'],
      '/api/restaurant/plans': ['restaurant'],
      'POST /api/restaurant/assign': ['restaurant'],
      '/api/appointments': ['appointments'],
      'PUT /api/appointments/page': ['appointments'],
      '/api/book/:slug': 'open',
    };
    for (const [url, access] of Object.entries(expected))
      expect(accessOf(url), url).toEqual(access);
    // Every entry of the table is used by some route: no stale rows.
    const used = new Set(routes.map((route) => route.url.split('/')[2]));
    for (const segment of Object.keys(ROUTE_ACCESS)) expect(used.has(segment), segment).toBe(true);
  });

  it('marks only health, login, the password links and the booking pages as public', async () => {
    const publicRoutes: string[] = [];
    for (const route of harness.app.routeAccess) {
      if (route.method === 'HEAD') continue;
      const response = await harness.app.inject({
        method: route.method as 'GET',
        url: `/api${fill(route.url)}`,
      });
      if (response.statusCode !== 401) publicRoutes.push(`${route.method} ${route.url}`);
    }
    expect(publicRoutes.sort()).toEqual([
      'GET /api/auth/password-token/:token',
      'GET /api/book/:slug',
      'GET /api/book/:slug/appointments/:token',
      'GET /api/book/:slug/appointments/:token/calendar.ics',
      'GET /api/book/:slug/times',
      'GET /api/health',
      'POST /api/auth/login',
      'POST /api/auth/password-reset-request',
      'POST /api/auth/password-token/:token',
      'POST /api/book/:slug/appointments',
      'POST /api/book/:slug/appointments/:token/cancel',
    ]);
  });

  /** Several routes of each service: every personal module, a business one and the restaurant. */
  const probes: Record<ServiceId, string[]> = {
    personal: ['/note-cards', '/lists', '/events', '/accounts', '/expenses/summary'],
    management: ['/stock/products', '/tickets', '/cash/current'],
    restaurant: ['/restaurant/plans', '/restaurant/settings'],
    appointments: ['/appointments/settings', '/appointments/page'],
  };
  const probe = Object.entries(probes).flatMap(([service, urls]) =>
    urls.map((url) => [service as ServiceId, url] as const),
  );

  it('lets each user reach only the services granted', async () => {
    for (const service of SERVICE_IDS) {
      for (const [other, url] of probe) {
        const response = await only[service].call('GET', url);
        if (other === service) {
          expect(response.status, `${service} -> ${url}`).not.toBe(403);
        } else {
          expect(response.status, `${service} -> ${url}`).toBe(403);
          expect(response.body.error.code).toBe('service_forbidden');
        }
      }
    }
  });

  it('enforces services on every route of the other services, not just one per module', async () => {
    for (const service of SERVICE_IDS) {
      let refused = 0;
      for (const route of harness.app.routeAccess) {
        if (route.method === 'HEAD' || !Array.isArray(route.access)) continue;
        if ((route.access as ServiceId[]).includes(service)) continue;
        const response = await only[service].call(route.method as 'GET', fill(route.url));
        expect(response.status, `${service}: ${route.method} ${route.url}`).toBe(403);
        expect(response.body.error.code).toBe('service_forbidden');
        refused++;
      }
      expect(refused, service).toBeGreaterThan(10);
    }
  });

  it('keeps a personal-only user out of management and restaurant, and the reverse', async () => {
    for (const url of ['/stock/products', '/tickets', '/restaurant/plans']) {
      const response = await only.personal.call('GET', url);
      expect(response.status, url).toBe(403);
      expect(response.body.error.code).toBe('service_forbidden');
    }
    for (const user of [only.management, only.restaurant]) {
      for (const url of ['/note-cards', '/lists', '/events', '/accounts']) {
        const response = await user.call('GET', url);
        expect(response.status, url).toBe(403);
        expect(response.body.error.code).toBe('service_forbidden');
      }
    }
    // Management and restaurant are separate services now.
    expect((await only.management.call('GET', '/restaurant/plans')).status).toBe(403);
    expect((await only.restaurant.call('GET', '/stock/products')).status).toBe(403);
  });

  it('keeps every service for accounts without a list (backwards compatible)', async () => {
    for (const [, url] of probe) {
      expect((await harness.call('GET', url)).status, url).not.toBe(403);
    }
    expect((await harness.call('GET', '/auth/me')).body.services).toEqual([...SERVICE_IDS]);
  });

  it('gives an admin every service whatever is stored', async () => {
    const admin = await harness.createUser('boss', undefined, {
      services: ['personal'],
      role: 'admin',
    });
    expect((await admin.call('GET', '/auth/me')).body.services).toEqual([...SERVICE_IDS]);
    expect((await admin.call('GET', '/stock/products')).status).toBe(200);
    expect((await admin.call('GET', '/restaurant/plans')).status).toBe(200);
  });

  it('applies a change of services at the next request', async () => {
    const user = await harness.createUser('switch', undefined, { services: ['personal'] });
    expect((await user.call('GET', '/restaurant/plans')).status).toBe(403);
    await harness.database.collections.users.updateOne(
      { username: 'switch' },
      { $set: { services: ['personal', 'restaurant'] } },
    );
    expect((await user.call('GET', '/restaurant/plans')).status).toBe(200);
    expect((await user.call('GET', '/auth/me')).body.services).toEqual(['personal', 'restaurant']);
  });

  it('leaves the open routes to a user with no service at all', async () => {
    expect((await none.call('GET', '/auth/me')).status).toBe(200);
    expect((await none.call('GET', '/account')).status).toBe(200);
    expect((await none.call('GET', '/account/sessions')).status).toBe(200);
    expect((await none.call('GET', '/health')).status).toBe(200);
    expect((await none.call('POST', '/capture', { text: 'algo' })).status).toBe(403);
  });

  it('lets every user read the business settings, but only management change them', async () => {
    expect((await only.personal.call('GET', '/business')).status).toBe(200);
    expect((await none.call('GET', '/business')).status).toBe(200);
    const put = await only.restaurant.call('PUT', '/business', {});
    expect(put.status).toBe(403);
    expect(put.body.error.code).toBe('service_forbidden');
    expect((await only.management.call('PUT', '/business', {})).status).not.toBe(403);
  });

  it('shows dated list items and events in the calendar to a personal user', async () => {
    const user = only.personal;
    const list = (await user.call('POST', '/lists', { name: 'Agenda', kind: 'free' })).body;
    const item = await user.call('POST', '/items', {
      listId: list.id,
      title: 'Renovar el DNI',
      dueDate: '2027-03-10',
    });
    expect(item.status).toBe(201);
    expect(
      (await user.call('POST', '/events', { title: 'Dentista', date: '2027-03-12' })).status,
    ).toBe(201);
    const range = '/calendar?from=2027-03-01&to=2027-03-31';
    expect((await user.call('GET', range)).body.map((e: { kind: string }) => e.kind)).toEqual([
      'item',
      'event',
    ]);
  });

  describe('capture', () => {
    it('saves a note and a list item for a personal user', async () => {
      const user = only.personal;
      const note = await user.call('POST', '/capture', { text: 'una idea suelta' });
      expect(note.status).toBe(200);
      expect(note.body.kind).toBe('note_card');

      expect(
        (
          await user.call('POST', '/lists', {
            name: 'Compra',
            kind: 'free',
            captureAlias: 'compra',
          })
        ).status,
      ).toBe(201);
      const item = await user.call('POST', '/capture', { text: 'compra: leche' });
      expect(item.status).toBe(200);
      expect(item.body.kind).toBe('item');

      // The list of the prefix does not exist: it becomes a note.
      const missing = await user.call('POST', '/capture', { text: 'hoy: sin lista de tareas' });
      expect(missing.status).toBe(200);
      expect(missing.body.kind).toBe('note_card');
    });

    it('is closed to users without the personal service', async () => {
      for (const user of [only.management, only.restaurant]) {
        const response = await user.call('POST', '/capture', { text: 'algo' });
        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe('service_forbidden');
      }
    });
  });

  it('answers 403 admin_only to a non-admin on every /admin route', async () => {
    const adminRoutes = harness.app.routeAccess.filter(
      (route) => route.access === 'admin' && route.method !== 'HEAD',
    );
    expect(adminRoutes.length).toBeGreaterThanOrEqual(10);
    for (const user of [only.personal, { call: harness.call } as TestUser]) {
      for (const route of adminRoutes) {
        const response = await user.call(route.method as 'GET', fill(route.url), {});
        expect(response.status, `${route.method} ${route.url}`).toBe(403);
        expect(response.body.error.code).toBe('admin_only');
      }
    }
  });
});
