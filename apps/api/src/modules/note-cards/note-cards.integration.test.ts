import {
  DONE_VISIBLE_MS,
  type Item,
  type NoteBoard,
  type NoteCard,
  type NoteGroup,
} from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import { afterAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../../test/harness';
import { listBoard, listDone, updateCard } from './service';
import { migrateDailyNotes } from './migrate';

const h = await createHarness();

describe.skipIf(!h)('notes as cards (integration)', () => {
  const { call } = h ?? ({} as Harness);
  const collections = h?.database.collections;

  afterAll(async () => {
    await h?.close();
  });

  const board = async () => (await call('GET', '/note-cards')).body as NoteBoard;

  describe('cards', () => {
    it('creates with an explicit position and stores it', async () => {
      const created = await call('POST', '/note-cards', { text: 'Call', x: 100, y: 200 });
      expect(created.status).toBe(201);
      expect(created.body).toMatchObject({
        text: 'Call',
        x: 100,
        y: 200,
        groupId: null,
        doneAt: null,
      });
      const found = (await board()).cards.find((c) => c.id === created.body.id);
      expect(found).toMatchObject({ x: 100, y: 200 });
    });

    it('without a position it picks a free spot that does not overlap another card', async () => {
      const a = (await call('POST', '/note-cards', { text: 'a' })).body as NoteCard;
      const b = (await call('POST', '/note-cards', { text: 'b' })).body as NoteCard;
      expect([a.x, a.y]).not.toEqual([b.x, b.y]);
    });

    it('moving updates the position, which is the order the cards come in', async () => {
      const first = (await call('POST', '/note-cards', { text: 'p', x: 10, y: 10 })).body;
      const second = (await call('POST', '/note-cards', { text: 'q', x: 500, y: 10 })).body;
      const moved = await call('PATCH', `/note-cards/${first.id}`, { x: 40, y: 60 });
      expect(moved.body).toMatchObject({ x: 40, y: 60 });
      const order = (await board()).cards.map((card) => card.id);
      expect(order.indexOf(second.id)).toBeLessThan(order.indexOf(first.id));
    });

    it('rejects out-of-range coordinates and empty bodies', async () => {
      const card = (await call('POST', '/note-cards', { text: 'r', x: 1, y: 1 })).body;
      expect((await call('PATCH', `/note-cards/${card.id}`, { x: -5 })).status).toBe(400);
      expect((await call('PATCH', `/note-cards/${card.id}`, { y: 99_999 })).status).toBe(400);
      expect((await call('PATCH', `/note-cards/${card.id}`, {})).status).toBe(400);
    });

    it('edits the text and deletes; a missing note gives 404', async () => {
      const card = (await call('POST', '/note-cards', { text: 'old', x: 1, y: 1 })).body;
      const edited = await call('PATCH', `/note-cards/${card.id}`, { text: 'new' });
      expect(edited.body.text).toBe('new');
      expect((await call('DELETE', `/note-cards/${card.id}`)).status).toBe(204);
      expect((await call('DELETE', `/note-cards/${card.id}`)).status).toBe(404);
      expect((await call('PATCH', `/note-cards/${card.id}`, { text: 'x' })).status).toBe(404);
    });

    it('a change writes nothing it does not say, so it does not undo one saved meanwhile', async () => {
      const list = (await call('POST', '/lists', { name: 'Meanwhile', kind: 'free' })).body;
      const card = (await call('POST', '/note-cards', { text: 'before', x: 1, y: 1 })).body;
      const cards = collections!.noteCards;
      // The other change is saved between the read of the card and its write.
      const late = new Proxy(cards, {
        get(target, key) {
          if (key === 'findOne')
            return async (filter: { _id: ObjectId }) => {
              const read = await target.findOne(filter);
              await call('PATCH', `/note-cards/${card.id}`, { text: 'after', listId: list.id });
              return read;
            };
          const value: unknown = Reflect.get(target, key, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      const moved = await updateCard({ ...collections!, noteCards: late }, card.id, { x: 90 });
      expect(moved).toMatchObject({ text: 'after', x: 90 });
      expect(moved.itemId).toBeDefined();
    });

    it('moves several at once, and changes nothing if one does not exist', async () => {
      const a = (await call('POST', '/note-cards', { text: 'm1', x: 1, y: 1 })).body;
      const b = (await call('POST', '/note-cards', { text: 'm2', x: 2, y: 2 })).body;
      const ok = await call('PATCH', '/note-cards', {
        moves: [
          { id: a.id, x: 300, y: 300 },
          { id: b.id, x: 400, y: 400 },
        ],
      });
      expect(ok.status).toBe(200);
      const after = (await board()).cards;
      expect(after.find((c) => c.id === a.id)).toMatchObject({ x: 300, y: 300 });
      expect(after.find((c) => c.id === b.id)).toMatchObject({ x: 400, y: 400 });

      const missing = await call('PATCH', '/note-cards', {
        moves: [
          { id: a.id, x: 9, y: 9 },
          { id: new ObjectId().toHexString(), x: 9, y: 9 },
        ],
      });
      expect(missing.status).toBe(404);
      expect((await board()).cards.find((c) => c.id === a.id)).toMatchObject({ x: 300, y: 300 });
    });
  });

  describe('done cards and the 24 h hiding', () => {
    it('marking done stores the date; marking again keeps it; unmarking clears it', async () => {
      const card = (await call('POST', '/note-cards', { text: 'task', x: 5, y: 5 })).body;
      const done = await call('PATCH', `/note-cards/${card.id}`, { done: true });
      expect(done.body.doneAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

      const again = await call('PATCH', `/note-cards/${card.id}`, { done: true });
      expect(again.body.doneAt).toBe(done.body.doneAt);

      const undone = await call('PATCH', `/note-cards/${card.id}`, { done: false });
      expect(undone.body.doneAt).toBeNull();
    });

    it('a done card is visible until just before 24 h and hidden exactly at 24 h', async () => {
      const card = (await call('POST', '/note-cards', { text: 'expires', x: 7, y: 7 })).body;
      const doneAt = new Date('2026-11-04T10:00:00.000Z');
      await collections!.noteCards.updateOne({ _id: new ObjectId(card.id) }, { $set: { doneAt } });

      const justBefore = new Date(doneAt.getTime() + DONE_VISIBLE_MS - 1);
      const atLimit = new Date(doneAt.getTime() + DONE_VISIBLE_MS);

      const visibleBefore = (await listBoard(collections!, justBefore)).cards;
      expect(visibleBefore.some((c) => c._id.toHexString() === card.id)).toBe(true);

      const visibleAt = (await listBoard(collections!, atLimit)).cards;
      expect(visibleAt.some((c) => c._id.toHexString() === card.id)).toBe(false);

      // It is not lost: it shows up in the done list and can be recovered.
      const done = await listDone(collections!, atLimit);
      expect(done.some((c) => c._id.toHexString() === card.id)).toBe(true);
    });

    it('GET /note-cards/done lists cards done over 24 h ago and recovering one puts it back on the canvas', async () => {
      const card = (await call('POST', '/note-cards', { text: 'older', x: 8, y: 8 })).body;
      await collections!.noteCards.updateOne(
        { _id: new ObjectId(card.id) },
        { $set: { doneAt: new Date(Date.now() - 3 * DONE_VISIBLE_MS) } },
      );
      expect((await board()).cards.some((c) => c.id === card.id)).toBe(false);
      const done = (await call('GET', '/note-cards/done')).body as NoteCard[];
      expect(done.some((c) => c.id === card.id)).toBe(true);

      await call('PATCH', `/note-cards/${card.id}`, { done: false });
      expect((await board()).cards.some((c) => c.id === card.id)).toBe(true);
    });
  });

  describe('groups', () => {
    it('creates a group and moves cards in and out using relative coordinates', async () => {
      const group = (await call('POST', '/note-groups', { title: 'Renovation', x: 50, y: 50 }))
        .body as NoteGroup;
      expect(group).toMatchObject({ title: 'Renovation', x: 50, y: 50, w: 420, h: 300 });

      const card = (await call('POST', '/note-cards', { text: 'inside', x: 0, y: 0 })).body;
      const inside = await call('PATCH', `/note-cards/${card.id}`, {
        groupId: group.id,
        x: 16,
        y: 56,
      });
      expect(inside.body).toMatchObject({ groupId: group.id, x: 16, y: 56 });

      const out = await call('PATCH', `/note-cards/${card.id}`, { groupId: null, x: 900, y: 900 });
      expect(out.body.groupId).toBeNull();
    });

    it('a card cannot point to a group that does not exist', async () => {
      const card = (await call('POST', '/note-cards', { text: 'x', x: 0, y: 0 })).body;
      const response = await call('PATCH', `/note-cards/${card.id}`, {
        groupId: new ObjectId().toHexString(),
      });
      expect(response.status).toBe(404);
    });

    it('moving the group does not change its cards coordinates', async () => {
      const group = (await call('POST', '/note-groups', { x: 10, y: 10 })).body;
      const card = (
        await call('POST', '/note-cards', { text: 'child', x: 30, y: 70, groupId: group.id })
      ).body;
      await call('PATCH', `/note-groups/${group.id}`, { x: 600, y: 400 });
      const after = (await board()).cards.find((c) => c.id === card.id);
      expect(after).toMatchObject({ x: 30, y: 70, groupId: group.id });
    });

    it('grouping a selection: move several cards into the group at once', async () => {
      const group = (await call('POST', '/note-groups', { x: 100, y: 100 })).body;
      const a = (await call('POST', '/note-cards', { text: 'g1', x: 120, y: 140 })).body;
      const b = (await call('POST', '/note-cards', { text: 'g2', x: 160, y: 260 })).body;
      await call('PATCH', '/note-cards', {
        moves: [
          { id: a.id, x: 20, y: 40, groupId: group.id },
          { id: b.id, x: 60, y: 160, groupId: group.id },
        ],
      });
      const cards = (await board()).cards.filter((c) => c.groupId === group.id);
      expect(cards.map((c) => c.id).sort()).toEqual([a.id, b.id].sort());
    });

    it('dissolving a group leaves its cards loose at the same canvas spot', async () => {
      const group = (await call('POST', '/note-groups', { x: 200, y: 300 })).body;
      const card = (
        await call('POST', '/note-cards', { text: 'loose', x: 16, y: 56, groupId: group.id })
      ).body;
      const dissolved = await call('DELETE', `/note-groups/${group.id}`);
      expect(dissolved.status).toBe(200);
      expect(dissolved.body[0]).toMatchObject({ id: card.id, groupId: null, x: 216, y: 356 });
      expect((await board()).groups.some((g) => g.id === group.id)).toBe(false);
      expect((await call('DELETE', `/note-groups/${group.id}`)).status).toBe(404);
    });

    it('validates the group size', async () => {
      expect((await call('POST', '/note-groups', { w: 10 })).status).toBe(400);
    });
  });

  it('deletes a group with its notes when asked to', async () => {
    const group = (await call('POST', '/note-groups', { x: 10, y: 10 })).body;
    const card = (await call('POST', '/note-cards', { text: 'gone', groupId: group.id })).body;
    const response = await call('DELETE', `/note-groups/${group.id}?notes=true`);
    expect(response).toMatchObject({ status: 200, body: [] });
    const after = await board();
    expect(after.groups.some((g) => g.id === group.id)).toBe(false);
    expect(after.cards.some((c) => c.id === card.id)).toBe(false);
  });

  describe('notes that belong to a list', () => {
    const newList = async (extra: object = {}) =>
      (await call('POST', '/lists', { name: `Lista ${Math.random()}`, kind: 'free', ...extra }))
        .body as { id: string };
    const newNote = async (body: object) =>
      (await call('POST', '/note-cards', { text: 'The Bear\nLa recomienda Ana', ...body }))
        .body as NoteCard;
    const entries = async (listId: string) =>
      (await call('GET', `/lists/${listId}/items`)).body as Item[];
    const read = async (id: string) => (await board()).cards.find((c) => c.id === id);
    const columns = [
      { key: 'todo', label: 'Por hacer' },
      { key: 'doing', label: 'En curso' },
      { key: 'done', label: 'Hecho' },
    ];

    it('attaching a note adds an entry with its title, description and state', async () => {
      const list = await newList();
      const note = await newNote({});
      await call('PATCH', `/note-cards/${note.id}`, { done: true });
      const attached = await call('PATCH', `/note-cards/${note.id}`, { listId: list.id });

      const [entry] = await entries(list.id);
      expect(entry).toMatchObject({ title: 'The Bear', text: 'La recomienda Ana' });
      expect(entry!.doneAt).toBeDefined();
      expect(attached.body).toMatchObject({ listId: list.id, itemId: entry!.id, text: note.text });
    });

    it('a change refused for its group leaves the list as it was', async () => {
      const list = await newList();
      const note = await newNote({});
      const body = { listId: list.id, groupId: new ObjectId().toHexString() };
      expect((await call('PATCH', `/note-cards/${note.id}`, body)).status).toBe(404);
      expect(await entries(list.id)).toEqual([]);
    });

    it('a change on either side is seen on the other', async () => {
      const list = await newList();
      const note = await newNote({ listId: list.id });

      await call('PATCH', `/note-cards/${note.id}`, { text: 'The Bear T2', done: true });
      const [entry] = await entries(list.id);
      expect(entry).toMatchObject({ title: 'The Bear T2' });
      expect(entry!.text).toBeUndefined();
      expect(entry!.doneAt).toBeDefined();

      await call('PATCH', `/items/${entry!.id}`, {
        title: 'Severance',
        text: 'Apple',
        done: false,
      });
      expect(await read(note.id)).toMatchObject({ text: 'Severance\nApple', doneAt: null });
    });

    it('on a board, done is its done column', async () => {
      const list = await newList({ kind: 'board', board: { columns } });
      const note = await newNote({ listId: list.id });
      expect((await entries(list.id))[0]!.column).toBe('todo');

      await call('PATCH', `/note-cards/${note.id}`, { done: true });
      const [entry] = await entries(list.id);
      expect(entry!.column).toBe('done');
      expect((await read(note.id))!.doneAt).not.toBeNull();

      await call('POST', `/items/${entry!.id}/move`, { afterId: null, column: 'doing' });
      expect((await read(note.id))!.doneAt).toBeNull();

      await call('POST', `/items/${entry!.id}/move`, { afterId: null, column: 'done' });
      await call('PATCH', `/note-cards/${note.id}`, { done: false });
      expect((await entries(list.id))[0]!.column).toBe('todo');
    });

    it('changing the list takes the same entry to the other one, with what fits there', async () => {
      const from = await newList({
        fieldDefs: [{ key: 'precio', label: 'Precio', type: 'money' }],
      });
      const to = await newList({
        kind: 'board',
        board: { columns },
        fieldDefs: [{ key: 'precio', label: 'Precio', type: 'text' }],
      });
      const note = await newNote({ listId: from.id });
      await call('PATCH', `/items/${note.itemId}`, {
        tags: ['tv'],
        extra: { precio: 5 },
        done: true,
      });

      const moved = await call('PATCH', `/note-cards/${note.id}`, { listId: to.id });
      expect(moved.body).toMatchObject({ listId: to.id, itemId: note.itemId });
      expect(moved.body.doneAt).not.toBeNull();
      expect(await entries(from.id)).toEqual([]);
      expect((await entries(to.id))[0]).toMatchObject({
        id: note.itemId,
        tags: ['tv'],
        extra: {},
        column: 'done',
      });
    });

    it('untying leaves the note with its last text and the entry in the list, and can be undone', async () => {
      const list = await newList();
      const note = await newNote({ listId: list.id });
      await call('PATCH', `/items/${note.itemId}`, { title: 'Otro título' });

      const loose = await call('PATCH', `/note-cards/${note.id}`, { listId: null });
      expect(loose.body.text).toBe('Otro título\nLa recomienda Ana');
      expect(loose.body.itemId).toBeUndefined();
      expect(await entries(list.id)).toHaveLength(1);

      const tied = await call('PATCH', `/note-cards/${note.id}`, { itemId: note.itemId });
      expect(tied.body).toMatchObject({ listId: list.id, itemId: note.itemId });
      expect(await entries(list.id)).toHaveLength(1);
    });

    it('deleting the entry, or its list, leaves the note with the last text', async () => {
      const list = await newList();
      const a = await newNote({ listId: list.id });
      const b = await newNote({ listId: list.id });
      await call('PATCH', `/items/${a.itemId}`, { title: 'A final' });
      await call('PATCH', `/items/${b.itemId}`, { title: 'B final', done: true });

      await call('DELETE', `/items/${a.itemId}`);
      expect((await read(a.id))!.text).toBe('A final\nLa recomienda Ana');
      expect((await read(a.id))!.itemId).toBeUndefined();
      expect((await read(b.id))!.itemId).toBe(b.itemId);

      await call('DELETE', `/lists/${list.id}`);
      expect((await read(b.id))!.text).toBe('B final\nLa recomienda Ana');
      expect((await read(b.id))!.doneAt).not.toBeNull();
    });

    it('deleting the note leaves the entry, and a note can take it back', async () => {
      const list = await newList();
      const note = await newNote({ listId: list.id });
      await call('DELETE', `/note-cards/${note.id}`);
      expect(await entries(list.id)).toHaveLength(1);

      const again = await newNote({ itemId: note.itemId });
      expect(again).toMatchObject({ itemId: note.itemId, listId: list.id });
      expect(await entries(list.id)).toHaveLength(1);
    });

    it('a first line longer than a title goes on in the description, and a blank note is refused', async () => {
      const list = await newList();
      const note = await newNote({ text: 'a'.repeat(320), listId: list.id });
      const [entry] = await entries(list.id);
      expect(entry!.title).toHaveLength(300);
      expect(entry!.text).toBe('a'.repeat(20));
      expect((await call('PATCH', `/note-cards/${note.id}`, { text: '  ' })).status).toBe(400);
      expect((await call('POST', '/note-cards', { text: '', listId: list.id })).status).toBe(400);
    });
  });

  describe('daily notes migration', () => {
    it('turns each non-empty note into a card and does not repeat', async () => {
      const now = new Date('2026-11-04T09:00:00.000Z');
      await collections!.noteCards.deleteMany({});
      await collections!.dailyNotes.insertMany([
        {
          _id: new ObjectId(),
          date: '2026-11-03',
          content: 'Call the dentist',
          createdAt: now,
          updatedAt: now,
        },
        { _id: new ObjectId(), date: '2026-11-02', content: '', createdAt: now, updatedAt: now },
      ]);

      const first = await migrateDailyNotes(collections!, now);
      expect(first).toEqual({ migrated: 1, skippedBecauseNotEmpty: false });
      const cards = (await board()).cards;
      expect(cards).toHaveLength(1);
      expect(cards[0]!.text).toBe('2026-11-03\nCall the dentist');

      const second = await migrateDailyNotes(collections!, now);
      expect(second).toEqual({ migrated: 0, skippedBecauseNotEmpty: true });
      expect((await board()).cards).toHaveLength(1);
    });
  });
});
