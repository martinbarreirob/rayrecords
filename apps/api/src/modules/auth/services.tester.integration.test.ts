import { BASE_SECTIONS, compactSections, sectionsOf, type SectionId } from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { UserDoc } from '../../db/documents';
import { PASSWORD, createHarness, type Harness, type TestUser } from '../../test/harness';

/*
 * Independent checks of the three services (personal, management, restaurant). A failing test here
 * is a bug report.
 */

const h = await createHarness();

const SOME_ID = 'a'.repeat(24);
const fill = (url: string) =>
  url
    .replace(/^\/api/, '')
    .replace(/:id\b|:productId\b/g, SOME_ID)
    .replace(/:date\b/g, '2026-01-01')
    .replace(/:[a-zA-Z]+/g, 'x');

describe.skipIf(!h)('services, adversarial checks (integration)', { timeout: 60_000 }, () => {
  const harness = h ?? ({} as Harness);
  const users = () => harness.database.collections.users;
  const idOf = async (username: string) => (await users().findOne({ username }))!._id.toHexString();
  let admin: TestUser;

  /** Stores a copy of `base` with `fields`. */
  const insertLike = async (username: string, fields: Partial<UserDoc>) => {
    const base = (await users().findOne({ username: 'jefa' }))!;
    const { role: _r, services: _s, sections: _x, ...rest } = base;
    await users().insertOne({ ...rest, _id: new ObjectId(), username, ...fields });
    return fields.status === 'disabled' ? undefined : harness.signIn(username);
  };

  const restaurantRoutes = () =>
    harness.app.routeAccess.filter(
      (route) =>
        route.method !== 'HEAD' &&
        Array.isArray(route.access) &&
        (route.access as SectionId[]).some((id) => sectionsOf('restaurant').includes(id)),
    );

  beforeAll(async () => {
    admin = await harness.createUser('jefa', undefined, { role: 'admin' });
  });

  afterAll(async () => {
    await h?.close();
  });

  describe('route access by stored model', () => {
    it('refuses every restaurant route to a current management-only user', async () => {
      const user = await harness.createUser('gestora', undefined, { services: ['management'] });
      const routes = restaurantRoutes();
      expect(routes.length).toBeGreaterThan(5);
      for (const route of routes) {
        const response = await user.call(route.method as 'GET', fill(route.url));
        expect(response.status, `${route.method} ${route.url}`).toBe(403);
        expect(response.body.error.code).toBe('service_forbidden');
      }
    });

    it('ignores unknown sections too, and the sections win over the services', async () => {
      const user = (await insertLike('viejo', {
        services: ['personal'],
        sections: ['management.chess', 'management.sales'],
      }))!;
      expect((await user.call('GET', '/auth/me')).body).toMatchObject({
        sections: ['management.sales'],
        services: ['management'],
      });
      expect((await user.call('GET', '/lists')).status).toBe(403);
    });

    it('ignores unknown ids in a stored list', async () => {
      const user = (await insertLike('marcado', { services: ['notes', 'management'] }))!;
      expect((await user.call('GET', '/auth/me')).body.services).toEqual(['management']);
      expect((await user.call('GET', '/restaurant/plans')).status).toBe(403);
      expect((await user.call('GET', '/lists')).status).toBe(403);
    });

    it('a user with an empty list signs in, sees no service and keeps the open routes', async () => {
      await insertLike('nadie', { services: [] });
      const login = await harness.login('nadie', PASSWORD);
      expect(login.statusCode).toBe(200);
      const user = await harness.signIn('nadie');
      expect((await user.call('GET', '/auth/me')).body.services).toEqual([]);
      expect((await user.call('GET', '/account')).body.services).toEqual([]);
      expect((await user.call('GET', '/business')).status).toBe(200);
      for (const url of ['/lists', '/stock/products', '/restaurant/plans']) {
        expect((await user.call('GET', url)).status, url).toBe(403);
      }
    });
  });

  describe('a user cannot grant themselves services', () => {
    it('neither /auth/me nor /account write role or services', async () => {
      const user = await harness.createUser('lista', 'lista_', { services: ['management'] });
      const before = await users().findOne({ username: 'lista' });
      const sneaky = {
        role: 'admin',
        services: ['personal', 'management', 'restaurant'],
        sections: BASE_SECTIONS,
      };
      expect((await user.call('PATCH', '/auth/me', { theme: 'dark', ...sneaky })).status).toBe(200);
      expect(
        (await user.call('PATCH', '/account', { displayName: 'Lista', ...sneaky })).status,
      ).toBe(200);
      const after = await users().findOne({ username: 'lista' });
      expect(after!.role).toBeUndefined();
      expect(after!.services).toEqual(before!.services);
      expect(after!.sections).toBeUndefined();
      expect((await user.call('GET', '/auth/me')).body.services).toEqual(['management']);
      expect((await user.call('GET', '/restaurant/plans')).status).toBe(403);
    });
  });

  describe('admin edits', () => {
    it('a real change stores the ids in canonical order and audits them once', async () => {
      await insertLike('recorte', { services: ['management', 'restaurant'] });
      const id = await idOf('recorte');
      const sections: SectionId[] = [...sectionsOf('personal'), 'management.sales'];
      const narrowed = await admin.call('PATCH', `/admin/users/${id}`, {
        sections: [...sections].reverse(),
      });
      expect(narrowed.body).toMatchObject({ sections, services: ['personal', 'management'] });
      expect(await users().findOne({ username: 'recorte' })).toMatchObject({
        sections,
        services: ['personal', 'management'],
      });
      const audit = await admin.call('GET', `/admin/audit?action=user.services&userId=${id}`);
      expect(audit.status).toBe(200);
      const events = audit.body.events;
      expect(events[0].details.services).toEqual(['personal', 'management.sales']);
      expect(events[0].details.services).toEqual(compactSections(sections));
      // Sending it again is no change: no second event.
      await admin.call('PATCH', `/admin/users/${id}`, { sections });
      const again = await admin.call('GET', `/admin/audit?action=user.services&userId=${id}`);
      expect(again.body.events.length).toBe(events.length);
    });

    it('demoting an admin stored without services needs some (no user is left with none)', async () => {
      await insertLike('sinservicios', { role: 'admin', services: [] });
      const id = await idOf('sinservicios');
      const refused = await admin.call('PATCH', `/admin/users/${id}`, { role: 'user' });
      expect(refused.status).toBe(400);
      expect(refused.body.error.code).toBe('services_required');
      expect((await users().findOne({ username: 'sinservicios' }))!.role).toBe('admin');
      const ok = await admin.call('PATCH', `/admin/users/${id}`, {
        role: 'user',
        sections: sectionsOf('restaurant'),
      });
      expect(ok.status).toBe(200);
      expect(ok.body.services).toEqual(['restaurant']);
    });
  });
});
