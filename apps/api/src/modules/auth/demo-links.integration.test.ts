import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_SESSION_MINUTES } from '@rayrecords/shared';
import { createHarness, type TestUser } from '../../test/harness';
import { hashToken } from './sessions';

const harness = await createHarness();

describe.skipIf(!harness)('the links of a demo account', () => {
  const { app, database, createUser } = harness ?? ({} as NonNullable<typeof harness>);
  let admin: TestUser;
  let visitor: string;
  let other: string;

  const idOf = async (username: string) =>
    (await database.collections.users.findOne({ username }))!._id.toHexString();
  /** The token of a new link to an account. */
  const link = async (id = visitor) => {
    const { status, body } = await admin.call('POST', `/admin/users/${id}/demo-link`);
    expect(status).toBe(200);
    return new URL(body.url).searchParams.get('token')!;
  };
  const open = async (token: string, cookie?: string) => {
    const response = await app.inject({
      method: 'POST',
      url: `/api/auth/demo-link/${token}`,
      headers: { ...(cookie && { cookie }) },
      payload: {},
    });
    const set = response.cookies.find((c) => c.name === 'rr_session');
    return {
      status: response.statusCode,
      body: response.json(),
      expires: set?.expires,
      token: set?.value ?? '',
      cookie: set ? `rr_session=${set.value}` : '',
    };
  };
  const get = (cookie: string, url = '/api/auth/me') =>
    app.inject({ method: 'GET', url, headers: { cookie } });

  beforeAll(async () => {
    admin = await createUser('jefa', undefined, { role: 'admin' });
    await createUser('visita', 'visita_', { services: ['personal'] });
    await createUser('ana', 'ana_', { services: ['personal'] });
    await database.collections.users.updateOne({ username: 'visita' }, { $set: { demo: true } });
    [visitor, other] = await Promise.all([idOf('visita'), idOf('ana')]);
  });
  afterAll(() => harness?.close());

  it('lets somebody in without a password, to look and to write', async () => {
    const entered = await open(await link());
    expect(entered.body).toMatchObject({ username: 'visita', role: 'user' });
    const left = Date.parse(entered.body.demoEndsAt) - Date.now();
    expect(left).toBeGreaterThan((DEMO_SESSION_MINUTES - 1) * 60_000);
    expect(left).toBeLessThanOrEqual(DEMO_SESSION_MINUTES * 60_000);
    // The cookie goes with the session (its date has no milliseconds).
    expect(Math.abs(entered.expires!.getTime() - Date.parse(entered.body.demoEndsAt))).toBeLessThan(
      1000,
    );
    expect((await get(entered.cookie)).json().demoEndsAt).toBe(entered.body.demoEndsAt);
    const created = await app.inject({
      method: 'POST',
      url: '/api/lists',
      headers: { cookie: entered.cookie },
      payload: { name: 'Prueba', kind: 'free' },
    });
    expect(created.statusCode).toBe(201);
    const theme = await app.inject({
      method: 'PATCH',
      url: '/api/auth/me',
      headers: { cookie: entered.cookie },
      payload: { theme: 'dark' },
    });
    expect(theme.json().demoEndsAt).toBe(entered.body.demoEndsAt);
    // Neither the account nor the administration.
    expect((await get(entered.cookie, '/api/admin/users')).statusCode).toBe(403);
    const { lastLoginAt } = (await database.collections.users.findOne({ username: 'visita' }))!;
    expect(lastLoginAt).toBeInstanceOf(Date);
  });

  it('counts from the first time it is opened, and never longer', async () => {
    const token = await link();
    const first = await open(token);
    const again = await open(token);
    expect(again.body.demoEndsAt).toBe(first.body.demoEndsAt);

    // An hour of use puts off the end of a normal session, not of this one.
    const { sessions, demoLinks } = database.collections;
    const _id = hashToken(first.token);
    await sessions.updateOne({ _id }, { $set: { lastSeenAt: new Date(Date.now() - 7_200_000) } });
    expect((await get(first.cookie)).headers['set-cookie']).toBeUndefined();
    expect((await sessions.findOne({ _id }))!.expiresAt.toISOString()).toBe(first.body.demoEndsAt);

    const past = { $set: { expiresAt: new Date(Date.now() - 1) } };
    await Promise.all([
      sessions.updateOne({ _id }, past),
      demoLinks.updateOne({ _id: hashToken(token) }, past),
    ]);
    expect((await get(first.cookie)).statusCode).toBe(401);
    expect(await open(token)).toMatchObject({
      status: 410,
      body: { error: { code: 'demo_ended' } },
    });
  });

  it('is only for demo accounts, and only an admin makes one', async () => {
    const refused = await admin.call('POST', `/admin/users/${other}/demo-link`);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('not_demo');
    const ana = await harness!.signIn('ana');
    expect((await ana.call('POST', `/admin/users/${visitor}/demo-link`)).status).toBe(403);
    const { cookie } = await open(await link());
    const own = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${visitor}/demo-link`,
      headers: { cookie },
    });
    expect(own.statusCode).toBe(403);
    expect((await open('inventado')).status).toBe(410);
  });

  it('stops with the account: no longer a demo, or its sessions closed', async () => {
    const { users } = database.collections;
    const token = await link();
    const { cookie } = await open(token);
    await users.updateOne({ username: 'visita' }, { $unset: { demo: '' } });
    expect((await get(cookie)).statusCode).toBe(401);
    expect((await open(token)).status).toBe(410);
    await users.updateOne({ username: 'visita' }, { $set: { demo: true } });
    expect((await get(cookie)).statusCode).toBe(200);

    const unopened = await link();
    await admin.call('POST', `/admin/users/${visitor}/sessions/revoke`);
    expect((await get(cookie)).statusCode).toBe(401);
    expect((await open(token)).status).toBe(410);
    expect((await open(unopened)).status).toBe(410);
  });

  it('takes the place of the session there was, and leaves both steps in the log', async () => {
    const ana = await harness!.signIn('ana');
    expect((await open(await link(), ana.cookie)).status).toBe(200);
    expect((await get(ana.cookie)).statusCode).toBe(401);
    const events = await database.collections.auditEvents
      .find({ action: { $in: ['demo.link_created', 'demo.link_opened'] } })
      .toArray();
    const opened = events.filter((e) => e.action === 'demo.link_opened');
    expect(events.find((e) => e.action === 'demo.link_created')).toMatchObject({
      actorUsername: 'jefa',
      targetUsername: 'visita',
    });
    expect(opened.every((e) => e.actorId === undefined)).toBe(true);
  });
});
