import type { List } from '@rayrecords/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../../test/harness';

const h = await createHarness();

describe.skipIf(!h)('labels of a list (integration)', () => {
  const { call } = h ?? ({} as Harness);

  afterAll(async () => {
    await h?.close();
  });

  const create = async (name: string) =>
    (await call('POST', '/lists', { name, kind: 'free' })).body as List;
  const save = (id: string, name: string, color: string) =>
    call('PUT', `/lists/${id}/labels`, { name, color });

  it('keeps each once, recolours it, and leaves the other lists alone', async () => {
    const list = await create('Una');
    const other = await create('Otra');
    expect(list.labels).toBeUndefined();
    await save(list.id, ' Web ', 'blue');
    await save(list.id, 'api', 'red');
    const saved = await save(list.id, 'web', 'green');
    expect(saved.status).toBe(200);
    expect((saved.body as List).labels).toEqual([
      { name: 'web', color: 'green' },
      { name: 'api', color: 'red' },
    ]);
    // Editing the list keeps them.
    const renamed = await call('PATCH', `/lists/${list.id}`, { name: 'Uno' });
    expect((renamed.body as List).labels).toHaveLength(2);
    const lists = (await call('GET', '/lists')).body as List[];
    expect(lists.find(({ id }) => id === other.id)!.labels).toBeUndefined();
  });

  it('keeps every one of several saved at once, up to its limit', async () => {
    const list = await create('Muchas');
    await Promise.all(Array.from({ length: 100 }, (_, i) => save(list.id, `l${i}`, 'grey')));
    expect((await save(list.id, 'otra', 'red')).status).toBe(409);
    const recoloured = await save(list.id, 'l7', 'pink');
    expect((recoloured.body as List).labels).toHaveLength(100);
  });

  it('refuses a colour it does not have and a list that is not there', async () => {
    const list = await create('Errores');
    expect((await save(list.id, 'web', 'black')).status).toBe(400);
    expect((await save(list.id, '  ', 'red')).status).toBe(400);
    expect((await save('f'.repeat(24), 'web', 'red')).status).toBe(404);
  });
});
