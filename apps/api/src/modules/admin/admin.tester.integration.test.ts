import { BASE_SECTIONS, sectionsOf } from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, createHarness, type Harness, type TestUser } from '../../test/harness';
import { hashToken } from '../auth/sessions';

/*
 * Independent checks of the user administration block: privilege escalation, races, one-time
 * links, forced password change, deletion and the audit log. A failing test here is a bug report.
 */

const h = await createHarness();

const TEMP = 'provisional muy larga 2026';
const CHOSEN = 'la elegida por mí 2026';

describe.skipIf(!h)(
  'user administration, adversarial checks (integration)',
  { timeout: 60_000 },
  () => {
    const harness = h ?? ({} as Harness);
    const c = () => harness.database.collections;
    const idOf = async (username: string) =>
      (await c().users.findOne({ username }))!._id.toHexString();
    const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;
    const publicCall = async (method: 'GET' | 'POST', token: string, payload?: object) => {
      const response = await harness.app.inject({
        method,
        url: `/api/auth/password-token/${token}`,
        headers: { 'x-forwarded-for': `172.16.0.${Math.floor(Math.random() * 250)}` },
        ...(payload && { payload }),
      });
      return {
        status: response.statusCode,
        body: response.body ? JSON.parse(response.body) : null,
      };
    };
    let admin: TestUser;

    const create = (body: Record<string, unknown>) =>
      admin.call('POST', '/admin/users', {
        role: 'user',
        sections: sectionsOf('personal'),
        access: { mode: 'invite' },
        ...body,
      });

    beforeAll(async () => {
      admin = await harness.createUser('jefe', undefined, { role: 'admin' });
    });

    afterAll(async () => {
      await h?.close();
    });

    describe('privilege escalation', () => {
      it('PATCH /auth/me ignores role, services, status and mustChangePassword', async () => {
        const user = await harness.createUser('trepa', 'trepa_', { services: ['personal'] });
        const response = await user.call('PATCH', '/auth/me', {
          theme: 'dark',
          role: 'admin',
          services: ['personal', 'management', 'restaurant'],
          sections: BASE_SECTIONS,
          status: 'active',
          mustChangePassword: false,
          notes: 'x',
        });
        expect(response.status).toBe(200);
        const doc = await c().users.findOne({ username: 'trepa' });
        expect(doc!.role).toBeUndefined();
        expect(doc!.services).toEqual(['personal']);
        expect(doc!.sections).toBeUndefined();
        expect(doc!.notes).toBeUndefined();
        expect((await user.call('GET', '/admin/users')).status).toBe(403);
        expect((await user.call('GET', '/stock/products')).status).toBe(403);
        expect((await user.call('GET', '/restaurant/plans')).status).toBe(403);
      });

      it('PATCH /account ignores username, dataPrefix, status, passwordHash and mustChangePassword', async () => {
        const user = await harness.createUser('masiva', 'masiva_', { services: ['personal'] });
        const before = await c().users.findOne({ username: 'masiva' });
        const response = await user.call('PATCH', '/account', {
          displayName: 'Masiva',
          username: 'jefe',
          dataPrefix: 'jefe_',
          status: 'disabled',
          passwordHash: 'x',
          mustChangePassword: true,
          failedLogins: 0,
          lockedUntil: null,
        });
        expect(response.status).toBe(200);
        const after = await c().users.findOne({ _id: before!._id });
        expect(after).toMatchObject({
          username: 'masiva',
          dataPrefix: 'masiva_',
          passwordHash: before!.passwordHash,
        });
        expect(after!.status).toBeUndefined();
        expect(after!.mustChangePassword).toBeUndefined();
      });

      it('never returns the internal note on login, /auth/me or /account', async () => {
        await harness.createUser('notada', 'notada_');
        await admin.call('PATCH', `/admin/users/${await idOf('notada')}`, {
          notes: 'SECRETO-INTERNO',
        });
        const login = await harness.login('notada', PASSWORD);
        expect(login.body).not.toContain('SECRETO-INTERNO');
        const user = await harness.signIn('notada');
        expect(JSON.stringify((await user.call('GET', '/auth/me')).body)).not.toContain('SECRETO');
        expect(JSON.stringify((await user.call('GET', '/account')).body)).not.toContain('SECRETO');
      });

      it('a session public id cannot be replaced by the stored token hash', async () => {
        await harness.createUser('sesiones', 'sesiones_');
        const a = await harness.signIn('sesiones');
        const b = await harness.signIn('sesiones');
        const tokenB = b.cookie.split('=')[1]!;
        const byHash = await a.call('DELETE', `/account/sessions/${hashToken(tokenB)}`);
        expect(byHash.status).not.toBe(204);
        expect((await b.call('GET', '/auth/me')).status).toBe(200);
      });
    });

    describe('uniqueness and case', () => {
      it('two parallel creations with the same username: one 201, one 409', async () => {
        const [x, y] = await Promise.all([
          create({ username: 'gemelo' }),
          create({ username: 'gemelo' }),
        ]);
        expect([x.status, y.status].sort()).toEqual([201, 409]);
        expect(await c().users.countDocuments({ username: 'gemelo' })).toBe(1);
      });

      it('two parallel creations with the same email (different case): one 201, one 409', async () => {
        const [x, y] = await Promise.all([
          create({ username: 'correo-a', email: 'Mismo@Ejemplo.es' }),
          create({ username: 'correo-b', email: 'mismo@ejemplo.ES' }),
        ]);
        expect([x.status, y.status].sort()).toEqual([201, 409]);
        const loser = x.status === 409 ? x : y;
        expect(loser.body.error.code).toBe('email_taken');
      });

      it('lowercases a new username', async () => {
        const created = await create({ username: 'MayUsculas' });
        expect(created.status).toBe(201);
        expect(created.body.user.username).toBe('mayusculas');
      });

      // UsernameSchema promises that `Ana` and `ana` cannot both exist; an older account kept as typed
      // (made with the CLI) must still block the lowercase twin, or two accounts answer to one login.
      it('refuses a username that only differs in case from an existing one (409)', async () => {
        await harness.createUser('Legado', 'legado_');
        const twin = await create({ username: 'legado' });
        expect(twin.status).toBe(409);
        expect(twin.body.error.code).toBe('username_taken');
      });

      it('PATCH /admin/users refuses an email of another account (409 email_taken)', async () => {
        await create({ username: 'dueno-correo', email: 'dueno@ejemplo.es' });
        await create({ username: 'otro-correo' });
        const clash = await admin.call('PATCH', `/admin/users/${await idOf('otro-correo')}`, {
          email: 'DUENO@ejemplo.es',
        });
        expect(clash.status).toBe(409);
        expect(clash.body.error.code).toBe('email_taken');
      });

      it('normalizes repeated sections on create', async () => {
        const created = await create({
          username: 'repetidos',
          sections: ['restaurant.plan', 'personal.notes', 'restaurant.plan'],
        });
        expect(created.status).toBe(201);
        expect(await c().users.findOne({ username: 'repetidos' })).toMatchObject({
          sections: ['personal.notes', 'restaurant.plan'],
          services: ['personal', 'restaurant'],
        });
      });
    });

    describe('one-time links', () => {
      it('two parallel uses of the same link: exactly one sets the password', async () => {
        await harness.createUser('carrera', 'carrera_');
        const link = await admin.call('POST', `/admin/users/${await idOf('carrera')}/reset-link`);
        const token = tokenOf(link.body.url);
        const results = await Promise.all([
          publicCall('POST', token, { password: 'primera clave larguísima' }),
          publicCall('POST', token, { password: 'segunda clave larguísima' }),
        ]);
        expect(results.map((r) => r.status).sort()).toEqual([204, 410]);
      });

      it('a weak password does not consume the link', async () => {
        await harness.createUser('debil', 'debil_');
        const link = await admin.call('POST', `/admin/users/${await idOf('debil')}/reset-link`);
        const token = tokenOf(link.body.url);
        expect((await publicCall('POST', token, { password: 'corta' })).status).toBe(400);
        expect((await publicCall('POST', token, { password: CHOSEN })).status).toBe(204);
      });

      it('an invite link stops working once the user is deleted', async () => {
        const created = await create({ username: 'invitada-borrada' });
        const token = tokenOf(created.body.invite.url);
        expect((await publicCall('GET', token)).status).toBe(200);
        await admin.call('DELETE', `/admin/users/${created.body.user.id}`, {
          confirmUsername: 'invitada-borrada',
        });
        expect((await publicCall('GET', token)).status).toBe(404);
        expect((await publicCall('POST', token, { password: CHOSEN })).status).toBe(404);
      });

      it('a link of a disabled account does not work, and does not re-enable it', async () => {
        await harness.createUser('apagada', 'apagada_');
        const id = await idOf('apagada');
        await admin.call('PATCH', `/admin/users/${id}`, { status: 'disabled' });
        const token = tokenOf((await admin.call('POST', `/admin/users/${id}/reset-link`)).body.url);
        for (const answer of [
          await publicCall('GET', token),
          await publicCall('POST', token, { password: CHOSEN }),
        ]) {
          expect(answer.status).toBe(403);
          expect(answer.body.error.code).toBe('account_disabled');
        }
        const login = await harness.login('apagada', CHOSEN);
        expect(login.statusCode).toBe(401);
        expect((await c().users.findOne({ username: 'apagada' }))?.status).toBe('disabled');
        // The link is not spent: once the account is enabled again it still works.
        await admin.call('PATCH', `/admin/users/${id}`, { status: 'active' });
        expect((await publicCall('POST', token, { password: CHOSEN })).status).toBe(204);
      });

      it('an expired invite answers 410 token_expired on GET too', async () => {
        const created = await create({ username: 'invitada-tarde' });
        const token = tokenOf(created.body.invite.url);
        await c().passwordTokens.updateOne(
          { _id: hashToken(token) },
          { $set: { expiresAt: new Date(Date.now() - 1) } },
        );
        const info = await publicCall('GET', token);
        expect(info.status).toBe(410);
        expect(info.body.error.code).toBe('token_expired');
      });
    });

    describe('forced password change', () => {
      it('blocks the account and admin areas and the services, keeps logout, and needs a different password', async () => {
        await harness.createUser('forzado', undefined, { role: 'admin' });
        await admin.call('POST', `/admin/users/${await idOf('forzado')}/password`, {
          password: TEMP,
        });
        const user = await harness.signIn('forzado', TEMP);
        expect((await user.call('GET', '/auth/me')).body.mustChangePassword).toBe(true);
        for (const [method, url] of [
          ['GET', '/account'],
          ['PATCH', '/account'],
          ['GET', '/account/sessions'],
          ['POST', '/account/sessions/revoke-others'],
          ['GET', '/admin/users'],
          ['GET', '/admin/audit'],
          ['GET', '/lists'],
          ['POST', '/capture'],
        ] as const) {
          const response = await user.call(method, url, method === 'GET' ? undefined : { x: 1 });
          expect(response.status, `${method} ${url}`).toBe(403);
          expect(response.body.error.code, `${method} ${url}`).toBe('password_change_required');
        }
        const same = await user.call('POST', '/account/password', {
          currentPassword: TEMP,
          newPassword: TEMP,
        });
        expect(same.status).toBe(400);
        expect(same.body.error.code).toBe('weak_password');
        const done = await user.call('POST', '/account/password', {
          currentPassword: TEMP,
          newPassword: CHOSEN,
        });
        expect(done.status).toBe(204);
        expect((await user.call('GET', '/admin/users')).status).toBe(200);
      });
    });

    describe('deletion', () => {
      // A prefix written by hand with the CLI can be the start of a name of the primary data.
      it('deleting a user with prefix note_ keeps the primary note cards and cash closes', async () => {
        await harness.call('POST', '/note-cards', { text: 'del principal' });
        const victim = await harness.createUser('notas', 'note_');
        await victim.call('POST', '/note-cards', { text: 'de notas' });
        expect(await c().noteCards.countDocuments()).toBeGreaterThan(0);
        const deleted = await admin.call('DELETE', `/admin/users/${await idOf('notas')}`, {
          confirmUsername: 'notas',
        });
        expect(deleted.status).toBe(204);
        const names = (await harness.database.db.listCollections().toArray()).map((x) => x.name);
        expect(names).toContain('note_cards');
        expect(names.filter((n) => n.startsWith('note_note_'))).toEqual([]);
        expect(await c().noteCards.countDocuments({ text: 'del principal' })).toBe(1);
      });

      it('a deleted user cannot come back through an old session and its audit stays', async () => {
        const victim = await harness.createUser('fugaz', 'fugaz_');
        const id = await idOf('fugaz');
        await admin.call('DELETE', `/admin/users/${id}`, { confirmUsername: 'fugaz' });
        expect((await victim.call('GET', '/auth/me')).status).toBe(401);
        expect(
          await c().auditEvents.countDocuments({
            targetId: new ObjectId(id),
            action: 'user.delete',
          }),
        ).toBe(1);
      });
    });

    describe('lockout', () => {
      it('parallel wrong attempts still lock the account; the right password is then refused', async () => {
        await harness.createUser('asedio', 'asedio_');
        const attempts = await Promise.all(
          Array.from({ length: 8 }, () => harness.login('asedio', 'mala clave pero larga')),
        );
        expect(attempts.every((a) => a.statusCode === 401)).toBe(true);
        const doc = await c().users.findOne({ username: 'asedio' });
        expect(doc!.lockedUntil).toBeInstanceOf(Date);
        const right = await harness.login('asedio', PASSWORD);
        expect(right.statusCode).toBe(401);
        expect(JSON.parse(right.body).error.code).toBe('invalid_credentials');
        expect(
          await c().auditEvents.countDocuments({
            action: 'login.locked',
            targetUsername: 'asedio',
          }),
        ).toBeGreaterThanOrEqual(1);
      });
    });

    describe('capture', () => {
      it('a user who lost the personal service cannot capture into an existing list alias', async () => {
        const both = await harness.createUser('captura', 'captura_');
        const list = await both.call('POST', '/lists', {
          name: 'Compra',
          kind: 'free',
          captureAlias: 'compra',
        });
        expect(list.status).toBe(201);
        await c().users.updateOne(
          { username: 'captura' },
          { $set: { services: ['management', 'restaurant'] } },
        );
        const denied = await both.call('POST', '/capture', { text: 'compra: leche' });
        expect(denied.status).toBe(403);
        expect(denied.body.error.code).toBe('service_forbidden');
        expect(await harness.database.db.collection('captura_items').countDocuments()).toBe(0);
      });
    });

    describe('backwards compatibility', () => {
      it('an account without services, status or role keeps every service', async () => {
        const me = await harness.call('GET', '/auth/me');
        expect(me.body.services).toEqual(['personal', 'management', 'restaurant', 'appointments']);
        for (const url of [
          '/lists',
          '/note-cards',
          '/events',
          '/accounts',
          '/stock/products',
          '/restaurant/plans',
        ]) {
          expect((await harness.call('GET', url)).status, url).toBe(200);
        }
      });
    });

    describe('audit', () => {
      it('stores no password, token or hash after every password flow', async () => {
        await harness.createUser('auditada', 'auditada_');
        const id = await idOf('auditada');
        await harness.login('auditada', 'una clave equivocada larga');
        await admin.call('POST', `/admin/users/${id}/password`, { password: TEMP });
        const user = await harness.signIn('auditada', TEMP);
        await user.call('POST', '/account/password', {
          currentPassword: TEMP,
          newPassword: CHOSEN,
        });
        const link = await admin.call('POST', `/admin/users/${id}/reset-link`);
        const token = tokenOf(link.body.url);
        await publicCall('POST', token, { password: 'tercera clave bien larga' });
        const doc = await c().users.findOne({ _id: new ObjectId(id) });
        const all = JSON.stringify(await c().auditEvents.find().toArray());
        for (const secret of [
          TEMP,
          CHOSEN,
          'tercera clave bien larga',
          'una clave equivocada larga',
          token,
          hashToken(token),
          doc!.passwordHash,
        ]) {
          expect(all).not.toContain(secret);
        }
      });
    });
  },
);
