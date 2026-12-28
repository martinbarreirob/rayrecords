import { columnIcon, joinNoteText } from '@rayrecords/shared';
import type { ObjectId } from 'mongodb';
import type { Collections } from '../../db/client';
import type { ItemDoc, ListDoc, NoteCardDoc } from '../../db/documents';

/**
 * Reads the notes that are entries of a list. Apart from `entry.ts`, which writes them, because the
 * items service needs `releaseNotes`.
 */

/** A card as it is read: with an entry, the text and the date done are those of the entry. */
export type NoteCardView = NoteCardDoc & { listId?: ObjectId };

/** The column that means done on a board: the one shown with a tick. */
export function doneColumn(list: ListDoc | undefined): string | undefined {
  const columns = list?.board?.columns ?? [];
  return columns.find((column, i) => columnIcon(column, i, columns.length) === 'done')?.key;
}

/** Done as its list has it: ticked, or in the done column of a board. */
export function entryDoneAt(item: ItemDoc, list: ListDoc | undefined): Date | null {
  if (item.doneAt) return item.doneAt;
  return item.column !== undefined && item.column === doneColumn(list) ? item.updatedAt : null;
}

const fromEntry = (item: ItemDoc, list: ListDoc | undefined) => ({
  text: joinNoteText(item.title, item.text),
  doneAt: entryDoneAt(item, list),
});

/** Reads the entries of the cards that have one. */
export async function withEntries(
  c: Collections,
  cards: readonly NoteCardDoc[],
): Promise<NoteCardView[]> {
  const ids = cards.flatMap((card) => (card.itemId ? [card.itemId] : []));
  if (ids.length === 0) return [...cards];
  const items = await c.items.find({ _id: { $in: ids } }).toArray();
  const lists = await c.lists.find({ _id: { $in: items.map((item) => item.listId) } }).toArray();
  const itemOf = new Map(items.map((item) => [item._id.toHexString(), item]));
  const listOf = new Map(lists.map((list) => [list._id.toHexString(), list]));
  return cards.map(({ itemId, ...card }) => {
    const item = itemId && itemOf.get(itemId.toHexString());
    if (!item) return card;
    const list = listOf.get(item.listId.toHexString());
    return { ...card, ...fromEntry(item, list), itemId: item._id, listId: item.listId };
  });
}

/** Entries about to be deleted: their notes keep the last text and become notes of their own. */
export async function releaseNotes(c: Collections, itemIds: readonly ObjectId[]): Promise<void> {
  const cards = await c.noteCards.find({ itemId: { $in: itemIds } }).toArray();
  if (cards.length === 0) return;
  await c.noteCards.bulkWrite(
    (await withEntries(c, cards)).map(({ _id, text, doneAt }) => ({
      updateOne: { filter: { _id }, update: { $set: { text, doneAt }, $unset: { itemId: '' } } },
    })),
  );
}
