import { TEAM_SECTION } from '@rayrecords/shared';
import { afterAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import { accessOf } from '../modules/auth/users';
import { createHarness } from '../test/harness';
import { DEMO_ACCOUNTS, seedDemoAccount } from './demo-accounts';

const harness = await createHarness();
const account = (username: string) => DEMO_ACCOUNTS.find((a) => a.username === username)!;

describe.skipIf(!harness)('the demo accounts', { timeout: 30_000 }, () => {
  // Without a Mongo the tests are skipped, but this block still runs.
  const database = harness?.database as Database;
  const users = database?.collections.users;

  afterAll(() => harness?.close());

  it('has one per service besides the one with everything, all of them with Personal', () => {
    const services = DEMO_ACCOUNTS.map((a) => accessOf({ sections: [...a.sections] }).services);
    expect(services).toEqual([
      ['personal', 'management', 'restaurant', 'appointments'],
      ['personal'],
      ['personal', 'management'],
      ['personal', 'restaurant'],
      ['personal', 'appointments'],
    ]);
    expect(account('demo-citas').sections).not.toContain(TEAM_SECTION);
  });

  it('fills an account, and resets only that one', async () => {
    const citas = account('demo-citas');
    await seedDemoAccount(database, citas);
    const doc = (await users.findOne({ username: 'demo-citas' }))!;
    expect(doc).toMatchObject({ demo: true, dataPrefix: 'democitas_' });
    expect(doc.role ?? 'user').toBe('user');
    const data = await database.forUser(citas.dataPrefix);
    const before = await data.appointments.countDocuments();
    expect(before).toBeGreaterThan(20);
    expect(await data.noteCards.countDocuments()).toBeGreaterThan(0);

    await data.noteCards.deleteMany({});
    await database.collections.noteCards.deleteMany({});
    await seedDemoAccount(database, citas);
    expect(await data.noteCards.countDocuments()).toBeGreaterThan(0);
    // Those of the first user of the installation, without a prefix.
    expect(await database.collections.noteCards.countDocuments()).toBe(0);
    expect(await database.collections.bookingPages.countDocuments({ userId: doc._id })).toBe(1);
  });

  it('gives the one with everything the agenda of a team', async () => {
    const demo = account('demo');
    await seedDemoAccount(database, demo);
    const data = await database.forUser(demo.dataPrefix);
    const settings = (await data.appointmentSettings.findOne({}))!;
    expect(settings.staff?.length).toBeGreaterThan(1);
    expect((await data.appointments.distinct('staffId')).length).toBeGreaterThan(1);
    expect((await harness!.signIn('demo', 'demo')).cookie).toBeTruthy();
  });

  it('lets a visitor change the data but not the account', async () => {
    await seedDemoAccount(database, account('demo'));
    const visitor = await harness!.signIn('demo', 'demo');
    const refused = [
      await visitor.call('PATCH', '/account', { displayName: 'Otro' }),
      await visitor.call('POST', '/account/password', {
        currentPassword: 'demo',
        newPassword: 'otra-clave-larga-2027',
      }),
      await visitor.call('PUT', '/business', { name: 'Otro' }),
    ];
    expect(refused.map((r) => r.body.error?.code)).toEqual(Array(3).fill('demo_locked'));
    expect((await visitor.call('GET', '/account')).status).toBe(200);
    expect((await visitor.call('PATCH', '/auth/me', { theme: 'dark' })).status).toBe(200);
  });

  it('leaves alone an account of somebody else with that name', async () => {
    await harness!.createUser('demo-gestion', 'gestoria_');
    expect(await seedDemoAccount(database, account('demo-gestion'))).toBeNull();
    const doc = (await users.findOne({ username: 'demo-gestion' }))!;
    expect(doc.demo).toBeUndefined();
    expect(doc.dataPrefix).toBe('gestoria_');
  });
});
