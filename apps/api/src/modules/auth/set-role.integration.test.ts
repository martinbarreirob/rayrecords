import { SERVICE_IDS } from '@rayrecords/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../../test/harness';
import { setUserRole } from './users';

// What the `set-role` CLI runs, against a real database.
const h = await createHarness();

describe.skipIf(!h)('setUserRole (set-role CLI, integration)', () => {
  const { database } = h ?? ({} as Harness);
  const users = () => database.collections.users;
  const find = (username: string) => users().findOne({ username });

  afterAll(async () => {
    await h?.close();
  });

  it('promotes and demotes without touching the password or the sessions', async () => {
    await h!.createUser('rolf');
    const before = await find('rolf');
    const sessions = await database.collections.sessions.countDocuments({ userId: before!._id });

    expect(await setUserRole(database.collections, 'rolf', 'admin')).toEqual([
      'personal',
      'management',
      'restaurant',
      'appointments',
    ]);
    expect((await find('rolf'))?.role).toBe('admin');

    // No stored list means every service, so a plain user keeps them all.
    expect(await setUserRole(database.collections, 'rolf', 'user')).toEqual([
      'personal',
      'management',
      'restaurant',
      'appointments',
    ]);
    const after = await find('rolf');
    expect(after).toMatchObject({ role: 'user', passwordHash: before!.passwordHash });
    expect(after?.services).toBeUndefined();
    expect(await database.collections.sessions.countDocuments({ userId: before!._id })).toBe(
      sessions,
    );
  });

  it('finds the user whatever the case of the name', async () => {
    await h!.createUser('Clara');
    await setUserRole(database.collections, 'clara', 'admin');
    expect((await find('Clara'))?.role).toBe('admin');
  });

  it('refuses an unknown user', async () => {
    await expect(setUserRole(database.collections, 'nobody', 'admin')).rejects.toThrow(
      'There is no user "nobody".',
    );
  });

  it('refuses to demote to user an account whose stored list grants no service', async () => {
    await h!.createUser('empty', undefined, { role: 'admin' });
    await users().updateOne({ username: 'empty' }, { $set: { services: [] } });
    await expect(setUserRole(database.collections, 'empty', 'user')).rejects.toThrow(
      /at least one service: add --services personal/,
    );
    // Nothing changed.
    expect((await find('empty'))?.role).toBe('admin');

    // A list of unknown ids is just as empty.
    await users().updateOne({ username: 'empty' }, { $set: { services: ['chess'] } });
    await expect(setUserRole(database.collections, 'empty', 'user')).rejects.toThrow(
      /at least one service/,
    );

    // Promoting is fine: an admin has every service whatever is stored.
    await expect(setUserRole(database.collections, 'empty', 'admin')).resolves.toHaveLength(
      SERVICE_IDS.length,
    );
  });

  it('sets the services in the same step, stored as the API stores them', async () => {
    await h!.createUser('mixed', undefined, { role: 'admin' });
    await users().updateOne({ username: 'mixed' }, { $set: { services: [] } });

    expect(
      await setUserRole(database.collections, 'mixed', 'user', {
        services: ['restaurant', 'personal', 'personal'],
      }),
    ).toEqual(['personal', 'restaurant']);
    expect(await find('mixed')).toMatchObject({
      role: 'user',
      services: ['personal', 'restaurant'],
    });

    // The user signs in with exactly those.
    const mixed = await h!.signIn('mixed');
    expect((await mixed.call('GET', '/auth/me')).body).toMatchObject({
      role: 'user',
      services: ['personal', 'restaurant'],
    });
  });

  it('writes the services only when they really change', async () => {
    await h!.createUser('same', undefined, { services: ['personal'] });
    const before = await find('same');
    expect(
      await setUserRole(database.collections, 'same', 'user', { services: ['personal'] }),
    ).toEqual(['personal']);
    expect((await find('same'))?.services).toEqual(before?.services);

    await setUserRole(database.collections, 'same', 'user', { services: ['management'] });
    expect((await find('same'))?.services).toEqual(['management']);
  });
});
