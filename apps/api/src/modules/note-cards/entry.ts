import { ITEM_TITLE_MAX, joinNoteText, splitNoteText } from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import type { Collections } from '../../db/client';
import type { ItemDoc, ListDoc } from '../../db/documents';
import { ApiError } from '../../http/errors';
import { validateExtra } from '../items/extra';
import { createItem, nextOrder, resolveColumn, saveItem, touchList } from '../items/service';
import { doneColumn, entryDoneAt } from './linked';

/**
 * A note can be an entry of a list. The entry is then the only source of its text and of whether it
 * is done: the card keeps `itemId` and its place on the canvas, reading a card takes the rest from
 * the entry and writing goes to the entry. The text stored in the card is only what is left when
 * the entry goes away.
 */

/** What an entry is given from the text of a note; a first line too long goes on in its notes. */
function entryText(text: string): { title: string; text: string } {
  const { title, body } = splitNoteText(text);
  if (!title) throw new ApiError(400, 'validation_error', 'Una nota de una lista necesita texto');
  return {
    title: title.slice(0, ITEM_TITLE_MAX).trim(),
    text: joinNoteText(title.slice(ITEM_TITLE_MAX), body),
  };
}

async function requireList(c: Collections, id: string): Promise<ListDoc> {
  const list = await c.lists.findOne({ _id: new ObjectId(id) });
  if (!list || list.archived) throw new ApiError(404, 'not_found', 'La lista no existe');
  return list;
}

/** Changes what the note says or its state in the entry, by the rules of its list. */
export async function updateEntry(
  c: Collections,
  itemId: ObjectId,
  change: { text?: string | undefined; done?: boolean | undefined },
  now: Date,
): Promise<void> {
  if (change.text === undefined && change.done === undefined) return;
  const item = await c.items.findOne({ _id: itemId });
  if (!item) return;
  const list = (await c.lists.findOne({ _id: item.listId })) ?? undefined;
  const $set: Partial<ItemDoc> = {};
  const $unset: Record<string, ''> = {};

  if (change.text !== undefined) {
    const { title, text } = entryText(change.text);
    $set.title = title;
    if (text) $set.text = text;
    else $unset.text = '';
  }
  if (change.done !== undefined && change.done !== (entryDoneAt(item, list) !== null)) {
    const done = doneColumn(list);
    let column = item.column;
    // On a board, done is a column: the entry moves to it, or back to the first of the others.
    if (change.done) column = done;
    else if (column === done) column = list?.board?.columns.find((col) => col.key !== done)?.key;
    if (column !== undefined && column !== item.column) {
      $set.column = column;
      $set.order = await nextOrder(c, item.listId, column);
    }
    if (!change.done) $unset.doneAt = '';
    else if (done === undefined) $set.doneAt = now;
  }

  if (Object.keys($set).length + Object.keys($unset).length === 0) return;
  await saveItem(c, item, { $set, $unset }, now);
}

/** Adds an entry for a note to a list and returns its id. */
export async function createEntry(
  c: Collections,
  listId: string,
  note: { text: string; doneAt: Date | null },
  now: Date,
): Promise<ObjectId> {
  const list = await requireList(c, listId);
  const { title, text } = entryText(note.text);
  const item = await createItem(
    c,
    list,
    { title, ...(text && { text }), tags: [], extra: {}, source: 'manual' },
    now,
  );
  if (note.doneAt) await updateEntry(c, item._id, { done: true }, now);
  return item._id;
}

/** Takes the entry of a note to another list with all it has that fits there. */
export async function moveEntry(
  c: Collections,
  itemId: ObjectId,
  listId: string,
  now: Date,
): Promise<void> {
  const item = await c.items.findOne({ _id: itemId });
  if (!item || item.listId.toHexString() === listId) return;
  const [from, to] = await Promise.all([
    c.lists.findOne({ _id: item.listId }),
    requireList(c, listId),
  ]);
  const wasDone = entryDoneAt(item, from ?? undefined) !== null;
  const extra = { ...item.extra };
  for (const { path } of validateExtra(to.fieldDefs, extra)) delete extra[path.slice(6)];
  const column = resolveColumn(to, undefined);
  await saveItem(
    c,
    item,
    {
      $set: {
        listId: to._id,
        extra,
        order: await nextOrder(c, to._id, column),
        ...(column !== undefined && { column }),
      },
      $unset: { doneAt: '', ...(column === undefined && { column: '' }) },
    },
    now,
  );
  await touchList(c, item.listId, now);
  if (wasDone) await updateEntry(c, itemId, { done: true }, now);
}
