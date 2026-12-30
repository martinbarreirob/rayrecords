import {
  SECTION_IDS,
  SERVICE_IDS,
  sectionsOf,
  type SectionId,
  type ServiceId,
} from '@rayrecords/shared';
import Fastify from 'fastify';
import { ObjectId } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness, type TestUser } from '../../test/harness';
import {
  ROUTE_ACCESS,
  accessEntry,
  classifyRoute,
  registerRouteAccess,
  type ClassifiedRoute,
} from './access';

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
  it('takes the longest entry that starts the path, segment by segment', () => {
    expect(classifyRoute('/api/items/:id/move', 'POST')).toEqual(['personal.lists']);
    expect(classifyRoute('/api/lists/:id/items', 'GET')).toEqual(['personal.lists']);
    expect(classifyRoute('/api/appointments/:id/status', 'POST')).toEqual(['appointments.agenda']);
    expect(classifyRoute('/api/appointments/page', 'PUT')).toEqual(['appointments.page']);
    expect(classifyRoute('/api/exports/preview', 'GET')).toEqual([
      'management.exports',
      'appointments.exports',
    ]);
    expect(classifyRoute('/api/appointments/clients/:id', 'DELETE')).toEqual([
      'appointments.clients',
    ]);
    expect(classifyRoute('/api/admin/users', 'POST')).toBe('admin');
    expect(classifyRoute('/api/health', 'GET')).toBe('open');
  });

  it('gives reading, writing and single methods their own access', () => {
    expect(classifyRoute('/api/business', 'GET')).toBe('open');
    expect(classifyRoute('/api/business', 'HEAD')).toBe('open');
    expect(classifyRoute('/api/business', 'PUT')).toEqual(['management.tickets']);
    expect(classifyRoute('/api/stock/products', 'GET')).toContain('management.sales');
    expect(classifyRoute('/api/stock/products/:id', 'PATCH')).toContain('management.purchases');
    expect(classifyRoute('/api/stock/products/:id', 'DELETE')).toEqual(['management.stock']);
  });

  it('leaves unknown segments unclassified, including inherited object keys', () => {
    expect(classifyRoute('/api/unknown', 'GET')).toBeUndefined();
    expect(classifyRoute('/api/constructor', 'GET')).toBeUndefined();
    expect(classifyRoute('/api', 'GET')).toBeUndefined();
    // A module whose routes are listed one by one does not open the ones that are not.
    expect(classifyRoute('/api/stock/brand-new', 'GET')).toBeUndefined();
    expect(classifyRoute('/api/stockade', 'GET')).toBeUndefined();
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

  it('classifies every registered route, with no stale entry and no empty section', () => {
    const routes: ClassifiedRoute[] = harness.app.routeAccess;
    expect(routes.length).toBeGreaterThan(80);
    for (const route of routes) {
      expect(route.url.startsWith('/api/'), route.url).toBe(true);
      expect(route.access, `${route.method} ${route.url}`).toEqual(
        classifyRoute(route.url, route.method),
      );
    }
    // Every entry of the table is used by some route: no stale rows.
    const used = new Set(routes.map((route) => accessEntry(route.url.replace('/api', ''))));
    for (const entry of Object.keys(ROUTE_ACCESS)) expect(used.has(entry), entry).toBe(true);
    // And every section opens something.
    for (const section of SECTION_IDS) {
      expect(
        routes.some((route) => Array.isArray(route.access) && route.access.includes(section)),
        section,
      ).toBe(true);
    }
  });

  it('marks only health, login, the links and the booking pages as public', async () => {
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
      'GET /api/book/:slug/privacy',
      'GET /api/book/:slug/times',
      'GET /api/health',
      'POST /api/auth/demo-link/:token',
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
        if ((route.access as SectionId[]).some((id) => sectionsOf(service).includes(id))) continue;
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

  it('gives an admin with no sections stored everything, whatever services are', async () => {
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

  it('gives an admin with sections stored only those, and always the administration', async () => {
    const admin = await harness.createUser('shy-boss', undefined, {
      services: ['management.sales'],
      role: 'admin',
    });
    expect((await admin.call('GET', '/auth/me')).body).toMatchObject({
      role: 'admin',
      sections: ['management.sales'],
      services: ['management'],
    });
    expect((await admin.call('GET', '/lists')).status).toBe(403);
    expect((await admin.call('GET', '/cash/current')).status).toBe(403);
    expect((await admin.call('GET', '/admin/users')).status).toBe(200);
  });

  describe('one section alone', () => {
    /** What each screen asks for: with only its section all of it answers (never 403). */
    const screens: Record<SectionId, string[]> = {
      'personal.notes': ['GET /note-cards', 'GET /note-cards/done', 'GET /lists', 'POST /capture'],
      'personal.lists': [
        'GET /lists',
        'GET /lists/layout',
        'GET /lists/:id/items',
        'POST /items',
        'POST /items/:id/move',
        'GET /events',
        'PATCH /events/:id',
        'POST /capture',
      ],
      'personal.calendar': [
        'GET /calendar?from=2027-01-01&to=2027-01-31',
        'POST /events',
        'GET /lists',
      ],
      'personal.expenses': [
        'GET /accounts',
        'GET /categories',
        'GET /transactions',
        'GET /imports',
        'GET /rules',
        'GET /review/pending',
        'GET /expenses/summary',
      ],
      'management.dashboard': ['GET /dashboard?days=30', 'PUT /dashboard/layout'],
      'appointments.dashboard': ['GET /dashboard?days=30', 'PUT /dashboard/layout'],
      'management.stock': [
        'GET /stock/products',
        'POST /stock/products',
        'DELETE /stock/products/:id',
        'POST /stock/categories',
        'GET /manufacturers',
        'POST /manufacturers',
        'GET /sales/top-products',
      ],
      'management.sales': [
        'GET /stock/products',
        'GET /stock/categories',
        'GET /sales/top-products',
        'GET /tickets/lookup?number=1',
        'GET /tickets/lookup?giftCode=RG-AAAAAA',
        'GET /vouchers/:code',
        'POST /tickets',
        'POST /vouchers',
      ],
      'management.tickets': [
        'GET /tickets',
        'PATCH /tickets/:id',
        'POST /tickets/:id/void',
        'POST /tickets/:id/reopen',
        'GET /vouchers',
        'GET /vouchers/:code',
        'POST /vouchers/:id/void',
        'PUT /business',
      ],
      'management.cash': [
        'GET /cash/current',
        'GET /cash-closes',
        'POST /cash-closes',
        'GET /cash-movements',
        'POST /cash-movements',
        'GET /tickets?state=open',
        'GET /tickets?close=1',
      ],
      'management.purchases': [
        'GET /purchases',
        'POST /purchases',
        'POST /purchases/:id/lines',
        'GET /stock/products',
        'POST /stock/products',
        'PATCH /stock/products/:id',
        'GET /manufacturers',
        'POST /manufacturers',
      ],
      'management.suppliers': [
        'GET /manufacturers',
        'PATCH /manufacturers/:id',
        'DELETE /manufacturers/:id',
        'GET /stock/products',
      ],
      'management.exports': [
        'GET /exports/preview?service=management&from=2026-11-01&to=2026-11-30&blocks=management.closes',
        'GET /exports/file',
      ],
      'restaurant.reservations': [
        'GET /restaurant/reservations?date=2027-01-01',
        'POST /restaurant/reservations',
        'POST /restaurant/reservations/:id/status',
        'DELETE /restaurant/reservations/:id',
        'GET /restaurant/availability',
        'GET /restaurant/plans',
        'GET /restaurant/settings',
      ],
      'restaurant.service': [
        'GET /restaurant/reservations?date=2027-01-01',
        'PATCH /restaurant/reservations/:id',
        'GET /restaurant/availability',
        'POST /restaurant/assign',
        'POST /restaurant/layout-suggestion',
        'POST /restaurant/plans/:id/duplicate',
        'GET /restaurant/plans',
        'GET /restaurant/settings',
      ],
      'restaurant.plan': [
        'GET /restaurant/plans',
        'POST /restaurant/plans',
        'PUT /restaurant/plans/:id',
        'DELETE /restaurant/plans/:id',
        'GET /restaurant/settings',
      ],
      'restaurant.settings': ['GET /restaurant/settings', 'PUT /restaurant/settings'],
      'appointments.agenda': [
        'GET /appointments?from=2027-01-01&to=2027-01-07',
        'POST /appointments',
        'POST /appointments/close-days',
        'GET /appointments/settings',
        'PATCH /appointments/settings',
      ],
      'appointments.staff': [
        'GET /appointments/settings',
        'PATCH /appointments/settings',
        'GET /appointments?from=2027-01-11&to=2027-01-17',
      ],
      'appointments.clients': [
        'GET /appointments/clients',
        'GET /appointments/clients/:id',
        'PUT /appointments/clients/:id/note',
        'DELETE /appointments/clients/:id',
      ],
      'appointments.exports': [
        'GET /exports/preview?service=appointments&from=2026-11-01&to=2026-11-30&blocks=appointments.list',
      ],
      'appointments.services': ['GET /appointments/settings', 'PATCH /appointments/settings'],
      'appointments.page': [
        'GET /appointments/page',
        'GET /appointments/page/free?slug=lua',
        'PUT /appointments/page',
        'GET /appointments/settings',
        'PATCH /appointments/settings',
      ],
    };

    /** What belongs to another screen of the same service, and a section alone must not reach. */
    const refused: Partial<Record<SectionId, string[]>> = {
      'personal.notes': ['GET /lists/:id/items', 'POST /lists', 'POST /items', 'GET /calendar'],
      'personal.lists': ['GET /note-cards', 'GET /calendar', 'GET /accounts'],
      'personal.calendar': ['GET /note-cards', 'PATCH /items/:id', 'POST /capture'],
      'personal.expenses': ['GET /lists', 'GET /note-cards', 'GET /events', 'POST /capture'],
      'management.dashboard': [
        'GET /tickets',
        'GET /stock/products',
        'GET /stock/categories',
        'GET /manufacturers',
      ],
      'appointments.dashboard': ['GET /appointments', 'GET /appointments/clients', 'GET /tickets'],
      'management.stock': ['GET /tickets', 'POST /tickets', 'GET /purchases', 'GET /dashboard'],
      'management.sales': [
        'GET /tickets',
        'GET /tickets?state=open',
        'GET /tickets?number=1',
        'PATCH /tickets/:id',
        'POST /tickets/:id/void',
        'GET /vouchers',
        'POST /vouchers/:id/void',
        'POST /stock/products',
        'PATCH /stock/products/:id',
        'POST /stock/categories',
        'GET /cash/current',
        'POST /cash-movements',
        'GET /manufacturers',
        'GET /dashboard',
        'PUT /business',
        'GET /exports/preview',
      ],
      'management.tickets': ['POST /tickets', 'GET /stock/products', 'GET /cash/current'],
      'management.cash': ['POST /tickets', 'POST /tickets/:id/void', 'GET /vouchers'],
      'management.purchases': ['DELETE /stock/products/:id', 'PATCH /manufacturers/:id'],
      'management.suppliers': ['PATCH /stock/products/:id', 'GET /purchases'],
      'management.exports': ['GET /tickets', 'GET /cash-closes'],
      'restaurant.reservations': ['POST /restaurant/assign', 'PUT /restaurant/plans/:id'],
      'restaurant.service': [
        'POST /restaurant/reservations',
        'DELETE /restaurant/reservations/:id',
        'PUT /restaurant/plans/:id',
        'PUT /restaurant/settings',
      ],
      'restaurant.plan': ['GET /restaurant/reservations', 'PUT /restaurant/settings'],
      'restaurant.settings': ['GET /restaurant/plans', 'GET /restaurant/reservations'],
      'appointments.agenda': ['GET /appointments/page', 'GET /appointments/clients'],
      'appointments.staff': ['POST /appointments', 'GET /appointments/page'],
      'appointments.clients': ['GET /appointments', 'GET /appointments/settings'],
      'appointments.exports': [
        'GET /appointments',
        'GET /exports/preview?service=management&from=2026-11-01&to=2026-11-30&blocks=management.closes',
      ],
      'appointments.services': ['GET /appointments', 'GET /appointments/page'],
      'appointments.page': ['GET /appointments', 'POST /appointments/close-days'],
    };

    it.each(SECTION_IDS)('%s opens its screen and nothing else', async (section) => {
      const user = await harness.createUser(section, undefined, { services: [section] });
      const status = async (request: string) => {
        const [method, url] = request.split(' ') as ['GET', string];
        return (await user.call(method, fill(url), method === 'GET' ? undefined : {})).status;
      };
      expect((await user.call('GET', '/auth/me')).body.sections).toEqual([section]);
      for (const request of screens[section]) {
        expect(await status(request), request).not.toBe(403);
      }
      for (const request of refused[section] ?? []) {
        expect(await status(request), request).toBe(403);
      }
    });
  });

  it('lets each screen of the appointments change only its part of the settings', async () => {
    const salon = await harness.createUser('salon', 'salon_', { services: ['appointments'] });
    const { services, staff, week, exceptions, rules } = (
      await salon.call('GET', '/appointments/settings')
    ).body;
    const parts: [SectionId, object[]][] = [
      ['appointments.agenda', [{ week }, { exceptions }]],
      ['appointments.services', [{ services }]],
      ['appointments.staff', [{ staff }]],
      ['appointments.page', [{ rules }]],
    ];
    const { users } = harness.database.collections;
    for (const [section] of parts) {
      await users.updateOne({ username: 'salon' }, { $set: { sections: [section] } });
      for (const [owner, bodies] of parts) {
        for (const body of bodies) {
          const { status } = await salon.call('PATCH', '/appointments/settings', body);
          expect(status, `${section} ${Object.keys(body)}`).toBe(owner === section ? 200 : 403);
        }
      }
    }
  });

  it('leaves the open routes to a user with no service at all', async () => {
    expect((await none.call('GET', '/auth/me')).status).toBe(200);
    expect((await none.call('GET', '/account')).status).toBe(200);
    expect((await none.call('GET', '/account/sessions')).status).toBe(200);
    expect((await none.call('GET', '/health')).status).toBe(200);
    expect((await none.call('POST', '/capture', { text: 'algo' })).status).toBe(403);
  });

  it('lets every user read the business settings, but only who has the tickets changes them', async () => {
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

  it('leaves the items of the lists out of the calendar of who has no lists', async () => {
    const user = await harness.createUser('solo-calendario', 'solocal_', {
      services: ['personal'],
    });
    const list = (await user.call('POST', '/lists', { name: 'Tareas', kind: 'free' })).body;
    await user.call('POST', '/items', { listId: list.id, title: 'DNI', dueDate: '2027-03-10' });
    await user.call('POST', '/events', { title: 'Dentista', date: '2027-03-12' });
    await harness.database.collections.users.updateOne(
      { username: 'solo-calendario' },
      { $set: { sections: ['personal.calendar'] } },
    );
    const entries = await user.call('GET', '/calendar?from=2027-03-01&to=2027-03-31');
    expect(entries.body.map((e: { kind: string }) => e.kind)).toEqual(['event']);
  });

  describe('capture', () => {
    it('only lands where the user can see it', async () => {
      const user = await harness.createUser('captora', 'captora_', { services: ['personal'] });
      await user.call('POST', '/lists', { name: 'Compra', kind: 'free', captureAlias: 'compra' });
      const only = (section: SectionId) =>
        harness.database.collections.users.updateOne(
          { username: 'captora' },
          { $set: { sections: [section] } },
        );
      await only('personal.notes');
      const note = await user.call('POST', '/capture', { text: 'compra: leche' });
      expect(note.body).toMatchObject({ kind: 'note_card', card: { text: 'compra: leche' } });

      await only('personal.lists');
      expect((await user.call('POST', '/capture', { text: 'compra: pan' })).body.kind).toBe('item');
      const loose = await user.call('POST', '/capture', { text: 'una idea suelta' });
      expect(loose.status).toBe(400);
      expect(loose.body.error.code).toBe('list_required');
    });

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
