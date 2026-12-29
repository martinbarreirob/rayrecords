import { BASE_SECTIONS, sectionsOf } from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, createHarness, type Harness, type TestUser } from '../../test/harness';

const h = await createHarness();

const TEMP_PASSWORD = 'provisional y bastante larga';
const CHOSEN_PASSWORD = 'la que elegí yo misma';

// Each test signs users in (scrypt) and opens their collections: slow when every suite runs at once.
describe.skipIf(!h)('user administration (integration)', { timeout: 30_000 }, () => {
  const harness = h ?? ({} as Harness);
  const c = () => harness.database.collections;
  const idOf = async (username: string) =>
    (await c().users.findOne({ username }))!._id.toHexString();
  let root: TestUser;
  let rootId: string;
  /** Every secret typed in this suite: none may end up in the audit log. */
  const secrets: string[] = [PASSWORD, TEMP_PASSWORD, CHOSEN_PASSWORD];

  beforeAll(async () => {
    root = await harness.createUser('root', undefined, { role: 'admin' });
    rootId = await idOf('root');
  });

  afterAll(async () => {
    await h?.close();
  });

  const create = (body: Record<string, unknown>) =>
    root.call('POST', '/admin/users', {
      role: 'user',
      sections: sectionsOf('personal'),
      access: { mode: 'invite' },
      ...body,
    });

  describe('creating users', () => {
    it('creates an invited user with its own prefix, collections and a one-week link', async () => {
      const created = await create({
        username: '  Ana.Garcia ',
        displayName: 'Ana García',
        email: 'Ana@Example.com',
        phone: '600 123 456',
        address: {
          line1: 'Calle Mayor 1',
          postalCode: '15001',
          city: 'A Coruña',
          country: 'España',
        },
        notes: 'Prefers the morning',
      });
      expect(created.status).toBe(201);
      const { user, invite } = created.body;
      expect(user).toMatchObject({
        username: 'ana.garcia',
        email: 'ana@example.com',
        role: 'user',
        services: ['personal'],
        status: 'active',
        mustChangePassword: false,
        primary: false,
        activeSessions: 0,
        createdBy: { id: rootId, username: 'root' },
        notes: 'Prefers the morning',
      });
      const expiresIn = new Date(invite.expiresAt).getTime() - Date.now();
      expect(expiresIn).toBeGreaterThan(6.9 * 24 * 60 * 60 * 1000);
      expect(invite.url).toMatch(/\/restablecer\?token=/);
      secrets.push(new URL(invite.url).searchParams.get('token')!);

      const doc = await c().users.findOne({ username: 'ana.garcia' });
      expect(doc!.dataPrefix).toMatch(/^u[0-9a-f]{10}_$/);
      // Its collections were opened: indexes and the default catalog exist already.
      const names = (await harness.database.db.listCollections().toArray()).map((x) => x.name);
      expect(names).toContain(`${doc!.dataPrefix}categories`);
      expect(names).toContain(`${doc!.dataPrefix}lists`);

      // Nobody can sign in before the link sets a password; the link does it.
      const token = new URL(invite.url).searchParams.get('token')!;
      const info = await harness.app.inject({
        method: 'GET',
        url: `/api/auth/password-token/${token}`,
      });
      expect(info.json()).toMatchObject({
        purpose: 'invite',
        username: 'ana.garcia',
        displayName: 'Ana García',
      });
      const set = await harness.app.inject({
        method: 'POST',
        url: `/api/auth/password-token/${token}`,
        payload: { password: CHOSEN_PASSWORD },
      });
      expect(set.statusCode).toBe(204);
      const ana = await harness.signIn('ana.garcia', CHOSEN_PASSWORD);
      expect((await ana.call('GET', '/auth/me')).body).toMatchObject({
        services: ['personal'],
        mustChangePassword: false,
      });
      expect((await ana.call('GET', '/lists')).status).toBe(200);
      expect((await ana.call('GET', '/accounts')).status).toBe(200);
      expect((await ana.call('GET', '/stock/products')).status).toBe(403);
      expect((await ana.call('GET', '/restaurant/plans')).status).toBe(403);
    });

    it('builds the link on the origin the admin uses', async () => {
      const response = await harness.app.inject({
        method: 'POST',
        url: '/api/admin/users',
        headers: { cookie: root.cookie, origin: 'https://rr.example', host: 'rr.example' },
        payload: {
          username: 'origen',
          role: 'user',
          sections: sectionsOf('personal'),
          access: { mode: 'invite' },
        },
      });
      expect(response.statusCode).toBe(201);
      expect(response.json().invite.url).toMatch(/^https:\/\/rr\.example\/restablecer\?token=/);
    });

    it('creates a user with a temporary password that must be changed', async () => {
      const created = await create({
        username: 'temporal',
        sections: sectionsOf('management'),
        access: { mode: 'password', password: TEMP_PASSWORD },
      });
      expect(created.status).toBe(201);
      expect(created.body.invite).toBeUndefined();
      expect(created.body.user.mustChangePassword).toBe(true);
      const user = await harness.signIn('temporal', TEMP_PASSWORD);
      expect((await user.call('GET', '/stock/products')).body.error.code).toBe(
        'password_change_required',
      );
    });

    it('refuses duplicates, weak passwords, users without services and bad data', async () => {
      const dupName = await create({ username: 'ANA.GARCIA' });
      expect(dupName.status).toBe(409);
      expect(dupName.body.error.code).toBe('username_taken');

      const dupEmail = await create({ username: 'otra', email: 'ana@EXAMPLE.com' });
      expect(dupEmail.status).toBe(409);
      expect(dupEmail.body.error.code).toBe('email_taken');

      const weak = await create({
        username: 'debil',
        access: { mode: 'password', password: 'debil1234567' },
      });
      expect(weak.status).toBe(400);
      expect(weak.body.error.code).toBe('weak_password');

      const noServices = await create({ username: 'vacio', sections: [] });
      expect(noServices.status).toBe(400);
      expect(noServices.body.error.code).toBe('services_required');

      // Only known ids are written: anything else is refused.
      const unknown = await create({
        username: 'legado',
        sections: ['personal', 'personal.chess'],
      });
      expect(unknown.status).toBe(400);
      expect(unknown.body.error.code).toBe('validation_error');

      expect((await create({ username: 'ab' })).status).toBe(400);
      expect((await create({ username: 'con espacio' })).status).toBe(400);
      expect((await create({ username: 'x', role: 'owner' })).status).toBe(400);
      // None of the refused ones was created.
      for (const name of ['otra', 'debil', 'vacio', 'legado']) {
        expect(await c().users.findOne({ username: name })).toBeNull();
      }
    });

    it('creates an admin with a list, with none, or with everything (which stores no list)', async () => {
      const some = { username: 'otra-admin', role: 'admin', sections: ['personal.notes'] };
      expect((await create(some)).body.user).toMatchObject({
        sections: ['personal.notes'],
        services: ['personal'],
      });
      const none = await create({ username: 'solo-admin', role: 'admin', sections: [] });
      expect(none.status).toBe(201);
      expect(none.body.user.sections).toEqual([]);
      const all = await create({ username: 'todo-admin', role: 'admin', sections: BASE_SECTIONS });
      expect(all.body.user.sections).toEqual(BASE_SECTIONS);
      expect(await c().users.findOne({ username: 'todo-admin' })).not.toHaveProperty('sections');
      await c().users.deleteMany({ username: { $in: ['solo-admin', 'todo-admin'] } });
    });
  });

  describe('listing and detail', () => {
    it('lists every user with sessions, lock and services, and filters them', async () => {
      const all = await root.call('GET', '/admin/users');
      expect(all.status).toBe(200);
      const byName = Object.fromEntries(all.body.map((u: { username: string }) => [u.username, u]));
      expect(byName.martin).toMatchObject({ services: expect.any(Array), status: 'active' });
      expect(byName.root.activeSessions).toBeGreaterThanOrEqual(1);
      expect(byName.root).not.toHaveProperty('notes');
      // The primary account keeps every service (it has no list).
      expect(byName.martin.services).toEqual([
        'personal',
        'management',
        'restaurant',
        'appointments',
      ]);

      const admins = await root.call('GET', '/admin/users?role=admin');
      expect(admins.body.map((u: { username: string }) => u.username).sort()).toEqual([
        'otra-admin',
        'root',
      ]);
      // A missing role is `user`: those match the `user` filter.
      const plain = await root.call('GET', '/admin/users?role=user');
      const names = plain.body.map((u: { username: string }) => u.username);
      expect(names).toContain('martin');
      expect(names).not.toContain('root');
      // A new management user does not get the restaurant: it is a service of its own now.
      expect(byName.temporal.services).toEqual(['management']);
      expect((await root.call('GET', '/admin/users?role=nope')).status).toBe(400);
      expect((await root.call('GET', '/admin/users?status=disabled')).body).toEqual([]);
      expect((await root.call('GET', '/admin/users?status=active')).body).toHaveLength(
        all.body.length,
      );
    });

    it('shows the detail with the internal note and metadata; 404 for an unknown id', async () => {
      const detail = await root.call('GET', `/admin/users/${await idOf('ana.garcia')}`);
      expect(detail.status).toBe(200);
      expect(detail.body).toMatchObject({
        notes: 'Prefers the morning',
        address: { city: 'A Coruña' },
        failedLogins: 0,
        primary: false,
      });
      expect(detail.body.passwordChangedAt).toBeDefined();
      expect((await root.call('GET', `/admin/users/${'f'.repeat(24)}`)).status).toBe(404);
      expect((await root.call('GET', `/admin/users/${await idOf('martin')}`)).body.primary).toBe(
        true,
      );
    });
  });

  describe('updating users', () => {
    it('edits contact data and the note, and clears fields with null', async () => {
      const id = await idOf('temporal');
      const saved = await root.call('PATCH', `/admin/users/${id}`, {
        displayName: 'Tomás',
        phone: '+34 611 222 333',
        notes: 'Turno de tarde',
      });
      expect(saved.status).toBe(200);
      expect(saved.body).toMatchObject({ displayName: 'Tomás', notes: 'Turno de tarde' });
      const cleared = await root.call('PATCH', `/admin/users/${id}`, { phone: null, notes: null });
      expect(cleared.body).not.toHaveProperty('phone');
      expect(cleared.body).not.toHaveProperty('notes');
      const taken = await root.call('PATCH', `/admin/users/${id}`, { email: 'ana@example.com' });
      expect(taken.status).toBe(409);
      expect(taken.body.error.code).toBe('email_taken');
    });

    it('changes services and role, applied at the next request', async () => {
      const user = await harness.createUser('cambiante', undefined, { services: ['personal'] });
      const id = await idOf('cambiante');
      expect((await user.call('GET', '/restaurant/plans')).status).toBe(403);

      const sections = [...sectionsOf('restaurant'), ...sectionsOf('personal')];
      const granted = await root.call('PATCH', `/admin/users/${id}`, {
        sections: [...sections, ...sections],
      });
      expect(granted.body.services).toEqual(['personal', 'restaurant']);
      expect(granted.body.sections).toEqual([
        ...sectionsOf('personal'),
        ...sectionsOf('restaurant'),
      ]);
      expect((await user.call('GET', '/restaurant/plans')).status).toBe(200);
      expect((await root.call('PATCH', `/admin/users/${id}`, { sections: ['lists'] })).status).toBe(
        400,
      );

      expect(
        (await root.call('PATCH', `/admin/users/${id}`, { sections: [] })).body.error.code,
      ).toBe('services_required');

      const promoted = await root.call('PATCH', `/admin/users/${id}`, { role: 'admin' });
      // The list goes with the account: an admin has the same sections, and the administration.
      expect(promoted.body).toMatchObject({ role: 'admin', services: ['personal', 'restaurant'] });
      expect((await user.call('GET', '/admin/users')).status).toBe(200);
      const demoted = await root.call('PATCH', `/admin/users/${id}`, { role: 'user' });
      expect(demoted.body.services).toEqual(['personal', 'restaurant']);
      expect((await user.call('GET', '/admin/users')).status).toBe(403);
    });

    it('refuses the services an earlier version sent, instead of changing only the role', async () => {
      await harness.createUser('antiguo', undefined, { role: 'admin' });
      const id = await idOf('antiguo');
      const sent = { role: 'user', services: ['personal'] };
      expect((await root.call('PATCH', `/admin/users/${id}`, sent)).status).toBe(400);
      expect((await root.call('GET', `/admin/users/${id}`)).body.role).toBe('admin');

      const now = { role: 'user', sections: sectionsOf('personal') };
      const demoted = await root.call('PATCH', `/admin/users/${id}`, now);
      expect(demoted.body).toMatchObject({ role: 'user', services: ['personal'] });
    });

    it('lets an admin change their own sections and those of another, at once and never locked out', async () => {
      const own = `/admin/users/${await idOf('root')}`;
      const only = await root.call('PATCH', own, { sections: ['management.sales'] });
      expect(only.status).toBe(200);
      expect(only.body).toMatchObject({ role: 'admin', sections: ['management.sales'] });
      expect((await root.call('GET', '/lists')).status).toBe(403);
      expect((await root.call('GET', '/stock/products')).status).toBe(200);
      // Not even with none: the administration comes with the role.
      expect((await root.call('PATCH', own, { sections: [] })).body.sections).toEqual([]);
      expect((await root.call('GET', '/stock/products')).status).toBe(403);
      expect((await root.call('GET', '/admin/users')).status).toBe(200);

      const other = `/admin/users/${await idOf('otra-admin')}`;
      const changed = await root.call('PATCH', other, { sections: ['personal.lists'] });
      expect(changed.body.sections).toEqual(['personal.lists']);

      // Everything again is no list at all, so later sections are theirs too.
      const all = await root.call('PATCH', own, { sections: BASE_SECTIONS });
      expect(all.body.sections).toEqual(BASE_SECTIONS);
      const doc = await c().users.findOne({ username: 'root' });
      expect(doc).not.toHaveProperty('sections');
      expect(doc).not.toHaveProperty('services');
    });

    it('disables a user, closing its sessions, and enables it again', async () => {
      const user = await harness.createUser('pausa');
      const id = await idOf('pausa');
      const disabled = await root.call('PATCH', `/admin/users/${id}`, { status: 'disabled' });
      expect(disabled.body).toMatchObject({ status: 'disabled', activeSessions: 0 });
      expect((await user.call('GET', '/auth/me')).status).toBe(401);
      expect((await root.call('GET', '/admin/users?status=disabled')).body).toHaveLength(1);
      const enabled = await root.call('PATCH', `/admin/users/${id}`, { status: 'active' });
      expect(enabled.body.status).toBe('active');
      expect((await c().users.findOne({ username: 'pausa' }))!.status).toBeUndefined();
    });

    it('refuses demoting or disabling oneself (409 self_action)', async () => {
      for (const body of [{ role: 'user' }, { status: 'disabled' }]) {
        const response = await root.call('PATCH', `/admin/users/${rootId}`, body);
        expect(response.status).toBe(409);
        expect(response.body.error.code).toBe('self_action');
      }
      // Editing one's own contact data is fine.
      expect(
        (await root.call('PATCH', `/admin/users/${rootId}`, { displayName: 'Raíz' })).status,
      ).toBe(200);
      expect((await c().users.findOne({ username: 'root' }))!.role).toBe('admin');
    });

    it('never leaves the installation without an active admin, even when admins race', async () => {
      await harness.createUser('rival', undefined, { role: 'admin' });
      const rival = await harness.signIn('rival');
      const rivalId = await idOf('rival');
      // Only root, rival and otra-admin are admins: take otra-admin out of the way first.
      await c().users.updateOne({ username: 'otra-admin' }, { $set: { role: 'user' } });

      const [a, b] = await Promise.all([
        root.call('PATCH', `/admin/users/${rivalId}`, { role: 'user' }),
        rival.call('PATCH', `/admin/users/${rootId}`, { role: 'user' }),
      ]);
      for (const response of [a, b]) expect([200, 403, 409]).toContain(response.status);
      const activeAdmins = await c().users.countDocuments({
        role: 'admin',
        status: { $ne: 'disabled' },
      });
      expect(activeAdmins).toBeGreaterThanOrEqual(1);

      // Put things back: root is the admin of the rest of the suite.
      await c().users.updateOne({ username: 'root' }, { $set: { role: 'admin' } });
      await c().users.updateOne({ username: 'rival' }, { $set: { role: 'user' } });
    });

    it('tells whether an account is the last active admin', async () => {
      // Root is the only active admin now (otra-admin and rival were demoted above).
      expect((await root.call('GET', `/admin/users/${rootId}`)).body.lastActiveAdmin).toBe(true);
      const rivalId = await idOf('rival');
      expect((await root.call('GET', `/admin/users/${rivalId}`)).body.lastActiveAdmin).toBe(false);
      const promoted = await root.call('PATCH', `/admin/users/${rivalId}`, { role: 'admin' });
      expect(promoted.body.lastActiveAdmin).toBe(false);
      expect((await root.call('GET', `/admin/users/${rootId}`)).body.lastActiveAdmin).toBe(false);
      await root.call('PATCH', `/admin/users/${rivalId}`, { role: 'user' });
    });
  });

  describe('security actions', () => {
    it('counts and closes the sessions of a user', async () => {
      await harness.createUser('muchas');
      await harness.signIn('muchas');
      const id = await idOf('muchas');
      expect((await root.call('GET', `/admin/users/${id}`)).body.activeSessions).toBe(2);
      const closed = await root.call('POST', `/admin/users/${id}/sessions/revoke`);
      // The answer carries the account as it is now, so the page does not patch it by hand.
      expect(closed.body).toMatchObject({ closed: 2, user: { id, activeSessions: 0 } });
      expect((await root.call('GET', `/admin/users/${id}`)).body.activeSessions).toBe(0);
    });

    it('sets a temporary password: the old one stops working and the change is required', async () => {
      await harness.createUser('olvido');
      const id = await idOf('olvido');
      const weak = await root.call('POST', `/admin/users/${id}/password`, {
        password: 'olvido-123456',
      });
      expect(weak.body.error.code).toBe('weak_password');
      const set = await root.call('POST', `/admin/users/${id}/password`, {
        password: TEMP_PASSWORD,
      });
      expect(set.status).toBe(200);
      // The answer is the account as it is now.
      expect(set.body).toMatchObject({ username: 'olvido', mustChangePassword: true });
      expect(set.body.activeSessions).toBe(0);
      expect((await harness.login('olvido', PASSWORD)).statusCode).toBe(401);
      const user = await harness.signIn('olvido', TEMP_PASSWORD);
      expect((await user.call('GET', '/auth/me')).body.mustChangePassword).toBe(true);
      expect((await root.call('GET', `/admin/users/${id}`)).body.mustChangePassword).toBe(true);
    });

    it('answers 404 for actions on an unknown user', async () => {
      const missing = 'f'.repeat(24);
      for (const [method, url, body] of [
        ['PATCH', `/admin/users/${missing}`, { displayName: 'x' }],
        ['POST', `/admin/users/${missing}/unlock`, undefined],
        ['POST', `/admin/users/${missing}/reset-link`, undefined],
        ['POST', `/admin/users/${missing}/password`, { password: TEMP_PASSWORD }],
        ['POST', `/admin/users/${missing}/sessions/revoke`, undefined],
        ['DELETE', `/admin/users/${missing}`, { confirmUsername: 'x' }],
      ] as const) {
        expect((await root.call(method, url, body)).status, `${method} ${url}`).toBe(404);
      }
    });
  });

  describe('deleting users', () => {
    it('asks for the username, refuses oneself and the primary account', async () => {
      const id = await idOf('pausa');
      const mismatch = await root.call('DELETE', `/admin/users/${id}`, { confirmUsername: 'otro' });
      expect(mismatch.status).toBe(400);
      expect(mismatch.body.error.code).toBe('confirm_mismatch');

      const self = await root.call('DELETE', `/admin/users/${rootId}`, { confirmUsername: 'root' });
      expect(self.status).toBe(409);
      expect(self.body.error.code).toBe('self_action');

      const primary = await root.call('DELETE', `/admin/users/${await idOf('martin')}`, {
        confirmUsername: 'martin',
      });
      expect(primary.status).toBe(409);
      expect(primary.body.error.code).toBe('cannot_delete_primary');
      expect(await c().users.findOne({ username: 'martin' })).not.toBeNull();
    });

    it('deletes the user, its sessions, links and only the collections of its prefix', async () => {
      const victim = await harness.createUser('borrable', 'borrable_');
      await victim.call('POST', '/lists', { name: 'Mía', kind: 'free' });
      await victim.call('POST', '/note-cards', { text: 'nota' });
      const id = await idOf('borrable');
      await root.call('POST', `/admin/users/${id}/reset-link`);
      // Another user's data and the primary data must survive.
      const keeper = await harness.createUser('superviviente', 'keeper_');
      await keeper.call('POST', '/lists', { name: 'Mía también', kind: 'free' });
      await harness.call('POST', '/lists', { name: 'Principal', kind: 'free' });

      const before = (await harness.database.db.listCollections().toArray()).map((x) => x.name);
      expect(before.filter((name) => name.startsWith('borrable_')).length).toBeGreaterThan(3);

      const deleted = await root.call('DELETE', `/admin/users/${id}`, {
        confirmUsername: 'borrable',
      });
      expect(deleted.status).toBe(204);

      const after = (await harness.database.db.listCollections().toArray()).map((x) => x.name);
      expect(after.filter((name) => name.startsWith('borrable_'))).toEqual([]);
      expect(after.filter((name) => !name.startsWith('borrable_')).sort()).toEqual(
        before.filter((name) => !name.startsWith('borrable_')).sort(),
      );
      expect(await harness.database.db.collection('keeper_lists').countDocuments()).toBe(1);
      expect(await c().lists.countDocuments({ name: 'Principal' })).toBe(1);

      const userId = (await c().users.findOne({ username: 'borrable' }))?._id;
      expect(userId).toBeUndefined();
      expect(await c().sessions.countDocuments({ userId: new ObjectId(id) })).toBe(0);
      expect(await c().passwordTokens.countDocuments({ userId: new ObjectId(id) })).toBe(0);
      expect((await victim.call('GET', '/auth/me')).status).toBe(401);
    });
  });

  describe('audit log', () => {
    it('records what happened, newest first, with the actor, target and request data', async () => {
      const page = await root.call('GET', '/admin/audit?limit=200');
      expect(page.status).toBe(200);
      const events = page.body.events as { action: string; at: string; [k: string]: unknown }[];
      const actions = new Set(events.map((e) => e.action));
      for (const action of [
        'login.success',
        'user.create',
        'user.update',
        'user.role',
        'user.services',
        'user.disable',
        'user.enable',
        'user.delete',
        'password.link_created',
        'password.link_used',
        'password.set_by_admin',
        'session.revoke',
      ]) {
        expect(actions.has(action), action).toBe(true);
      }
      const times = events.map((e) => Date.parse(e.at));
      expect([...times].sort((x, y) => y - x)).toEqual(times);

      const update = events.find(
        (e) => e.action === 'user.update' && e.targetUsername === 'temporal',
      );
      expect(update).toMatchObject({
        actorUsername: 'root',
        details: { fields: expect.any(Array) },
      });
      expect(update!.ip).toBeDefined();
    });

    it('filters by user, action and dates, and pages with a cursor', async () => {
      const ana = await idOf('ana.garcia');
      const own = await root.call('GET', `/admin/audit?userId=${ana}`);
      expect(own.body.events.length).toBeGreaterThan(0);
      for (const e of own.body.events) expect([e.actorId, e.targetId]).toContain(ana);

      const creates = await root.call('GET', '/admin/audit?action=user.create');
      for (const e of creates.body.events) expect(e.action).toBe('user.create');

      const future = await root.call('GET', '/admin/audit?from=2999-01-01');
      expect(future.body.events).toEqual([]);

      const all = (await root.call('GET', '/admin/audit?limit=200')).body.events;
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const query = `/admin/audit?limit=7${cursor ? `&before=${encodeURIComponent(cursor)}` : ''}`;
        const next = await root.call('GET', query);
        expect(next.body.events.length).toBeLessThanOrEqual(7);
        seen.push(...next.body.events.map((e: { id: string }) => e.id));
        cursor = next.body.nextCursor;
      } while (cursor);
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen.slice(0, all.length)).toEqual(all.map((e: { id: string }) => e.id));

      expect((await root.call('GET', '/admin/audit?before=garbage')).status).toBe(400);
      expect((await root.call('GET', '/admin/audit?action=nope')).status).toBe(400);
    });

    it('never stores passwords, tokens or hashes', async () => {
      const stored = JSON.stringify(await c().auditEvents.find().toArray());
      for (const secret of secrets) expect(stored).not.toContain(secret);
      const hashes = [
        ...(await c().users.find().toArray()).map((u) => u.passwordHash),
        ...(await c().sessions.find().toArray()).map((s) => s._id),
        ...(await c().passwordTokens.find().toArray()).map((t) => t._id),
      ];
      for (const hash of hashes) expect(stored).not.toContain(hash);
      expect(stored).not.toMatch(/scrypt\$/);
    });

    it('records failed logins without storing unknown usernames', async () => {
      await harness.login('root', 'not the password at all');
      await harness.login('my secret typed as a username', 'whatever');
      const failed = (await root.call('GET', '/admin/audit?action=login.failed')).body.events;
      expect(failed.some((e: { targetUsername?: string }) => e.targetUsername === 'root')).toBe(
        true,
      );
      expect(JSON.stringify(failed)).not.toContain('my secret typed as a username');
      expect(
        failed.some((e: { details?: { reason?: string } }) => e.details?.reason === 'unknown_user'),
      ).toBe(true);
    });
  });
});
