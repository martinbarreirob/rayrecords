import {
  CARD_ESTIMATED_HEIGHT,
  DONE_VISIBLE_MS,
  NOTE_CARD_WIDTH,
  NOTE_GROUP_HEIGHT,
  NOTE_GROUP_WIDTH,
  clampCoord,
  isVisible,
  nextFreePosition,
  toAbsolute,
  type CreateNoteCard,
  type CreateNoteGroup,
  type MoveNoteCards,
  type Rect,
  type UpdateNoteCard,
  type UpdateNoteGroup,
} from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import type { Collections } from '../../db/client';
import type { NoteCardDoc, NoteGroupDoc } from '../../db/documents';
import { ApiError } from '../../http/errors';
import { createEntry, moveEntry, updateEntry } from './entry';
import { withEntries, type NoteCardView } from './linked';

/** Default position inside a group (below its title). */
const IN_GROUP_DEFAULT = { x: 16, y: 56 };

const shown = (card: NoteCardView, now: Date) =>
  isVisible(card.doneAt?.toISOString() ?? null, now.getTime());

/**
 * What is drawn: pending cards and those done less than 24 h ago. Filtered on read, with no
 * background job deleting or hiding anything; a done card stays in the database. A card with an
 * entry in a list is always read, because its state is in the entry.
 */
export async function listBoard(c: Collections, now = new Date()) {
  const recent = new Date(now.getTime() - DONE_VISIBLE_MS);
  const [cards, groups] = await Promise.all([
    c.noteCards
      .find({
        $or: [{ doneAt: null }, { doneAt: { $gt: recent } }, { itemId: { $exists: true } }],
      })
      .sort({ y: 1, x: 1, _id: 1 })
      .toArray(),
    c.noteGroups.find().sort({ _id: 1 }).toArray(),
  ]);
  return { cards: (await withEntries(c, cards)).filter((card) => shown(card, now)), groups };
}

/** Done more than 24 h ago: no longer on the canvas, but still listable and recoverable. */
export async function listDone(c: Collections, now = new Date()): Promise<NoteCardView[]> {
  const limit = new Date(now.getTime() - DONE_VISIBLE_MS);
  const cards = await c.noteCards
    .find({ $or: [{ doneAt: { $lte: limit } }, { itemId: { $exists: true } }] })
    .toArray();
  return (await withEntries(c, cards))
    .filter((card) => !shown(card, now))
    .sort((a, b) => b.doneAt!.getTime() - a.doneAt!.getTime())
    .slice(0, 200);
}

/** Occupied canvas rectangles (visible loose cards and groups), used to find a free spot. */
async function occupiedRects(c: Collections, now: Date): Promise<Rect[]> {
  const { cards, groups } = await listBoard(c, now);
  return [
    ...cards
      .filter((card) => card.groupId === null)
      .map((card) => ({ x: card.x, y: card.y, w: card.w, h: CARD_ESTIMATED_HEIGHT })),
    ...groups.map((g) => ({ x: g.x, y: g.y, w: g.w, h: g.h })),
  ];
}

const findEntry = (c: Collections, id: string | undefined) =>
  id === undefined ? null : c.items.findOne({ _id: new ObjectId(id) });

async function requireGroup(c: Collections, id: string): Promise<NoteGroupDoc> {
  const group = await c.noteGroups.findOne({ _id: new ObjectId(id) });
  if (!group) throw new ApiError(404, 'not_found', 'El grupo no existe');
  return group;
}

export async function createCard(
  c: Collections,
  input: CreateNoteCard,
  now = new Date(),
): Promise<NoteCardView> {
  const groupId = input.groupId ? (await requireGroup(c, input.groupId))._id : null;

  let position: { x: number; y: number };
  if (input.x !== undefined && input.y !== undefined) position = { x: input.x, y: input.y };
  else if (groupId) position = IN_GROUP_DEFAULT;
  else position = nextFreePosition(await occupiedRects(c, now));

  const text = input.text ?? '';
  // An entry that no longer exists (undoing late) leaves the note on its own.
  const itemId = input.listId
    ? await createEntry(c, input.listId, { text, doneAt: null }, now)
    : (await findEntry(c, input.itemId))?._id;

  const doc: NoteCardDoc = {
    _id: new ObjectId(),
    text,
    ...position,
    w: NOTE_CARD_WIDTH,
    groupId,
    ...(itemId && { itemId }),
    doneAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await c.noteCards.insertOne(doc);
  return (await withEntries(c, [doc]))[0]!;
}

export async function updateCard(
  c: Collections,
  id: string,
  patch: UpdateNoteCard,
  now = new Date(),
): Promise<NoteCardView> {
  const _id = new ObjectId(id);
  const stored = await c.noteCards.findOne({ _id });
  const [current] = await withEntries(c, stored ? [stored] : []);
  if (!current) throw new ApiError(404, 'not_found', 'La nota no existe');

  // Before the entry is touched: a change that is refused leaves the list as it was.
  const group = patch.groupId ? await requireGroup(c, patch.groupId) : null;

  const text = patch.text ?? current.text;
  // Marking it done again keeps the date: the 24 h window counts from the first time.
  let doneAt = current.doneAt;
  if (patch.done !== undefined) doneAt = patch.done ? (doneAt ?? now) : null;

  let itemId = current.itemId;
  if (patch.listId === null) {
    itemId = undefined;
  } else {
    if (itemId) await updateEntry(c, itemId, patch, now);
    if (patch.itemId) itemId = (await findEntry(c, patch.itemId))?._id ?? itemId;
    else if (patch.listId && itemId) await moveEntry(c, itemId, patch.listId, now);
    else if (patch.listId) itemId = await createEntry(c, patch.listId, { text, doneAt }, now);
  }

  // Only what changes is written: another change may have been saved since the card was read. Untied,
  // the card keeps what its entry said last.
  const untied = patch.listId === null;
  const $set: Partial<NoteCardDoc> = { updatedAt: now };
  if (untied || patch.text !== undefined) $set.text = text;
  if (untied || patch.done !== undefined) $set.doneAt = doneAt;
  if (itemId && itemId !== current.itemId) $set.itemId = itemId;
  if (patch.w !== undefined) $set.w = patch.w;
  if (patch.x !== undefined) $set.x = patch.x;
  if (patch.y !== undefined) $set.y = patch.y;
  if (patch.groupId !== undefined) $set.groupId = group?._id ?? null;

  const updated = await c.noteCards.findOneAndUpdate(
    { _id },
    { $set, ...(untied && { $unset: { itemId: '' } }) },
    { returnDocument: 'after' },
  );
  const [card] = await withEntries(c, updated ? [updated] : []);
  if (!card) throw new ApiError(404, 'not_found', 'La nota no existe');
  return card;
}

/** Moves several cards at once (all or none if one does not exist). */
export async function moveCards(
  c: Collections,
  { moves }: MoveNoteCards,
  now = new Date(),
): Promise<NoteCardView[]> {
  const ids = moves.map((m) => new ObjectId(m.id));
  const found = await c.noteCards.countDocuments({ _id: { $in: ids } });
  if (found !== new Set(moves.map((m) => m.id)).size) {
    throw new ApiError(404, 'not_found', 'Alguna de las notas no existe');
  }

  const groupIds = new Map<string, ObjectId>();
  for (const id of new Set(moves.flatMap((m) => (m.groupId ? [m.groupId] : [])))) {
    groupIds.set(id, (await requireGroup(c, id))._id);
  }

  await c.noteCards.bulkWrite(
    moves.map((move) => ({
      updateOne: {
        filter: { _id: new ObjectId(move.id) },
        update: {
          $set: {
            x: move.x,
            y: move.y,
            updatedAt: now,
            ...(move.groupId !== undefined && {
              groupId: move.groupId === null ? null : groupIds.get(move.groupId)!,
            }),
          },
        },
      },
    })),
  );
  return withEntries(c, await c.noteCards.find({ _id: { $in: ids } }).toArray());
}

export async function deleteCard(c: Collections, id: string): Promise<void> {
  const result = await c.noteCards.deleteOne({ _id: new ObjectId(id) });
  if (result.deletedCount === 0) throw new ApiError(404, 'not_found', 'La nota no existe');
}

export async function createGroup(
  c: Collections,
  input: CreateNoteGroup,
  now = new Date(),
): Promise<NoteGroupDoc> {
  const w = input.w ?? NOTE_GROUP_WIDTH;
  const h = input.h ?? NOTE_GROUP_HEIGHT;
  const position =
    input.x !== undefined && input.y !== undefined
      ? { x: input.x, y: input.y }
      : nextFreePosition(await occupiedRects(c, now), { w, h });

  const doc: NoteGroupDoc = {
    _id: new ObjectId(),
    title: input.title ?? '',
    ...position,
    w,
    h,
    createdAt: now,
    updatedAt: now,
  };
  await c.noteGroups.insertOne(doc);
  return doc;
}

export async function updateGroup(
  c: Collections,
  id: string,
  patch: UpdateNoteGroup,
  now = new Date(),
): Promise<NoteGroupDoc> {
  const updated = await c.noteGroups.findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: { ...patch, updatedAt: now } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new ApiError(404, 'not_found', 'El grupo no existe');
  return updated;
}

/**
 * Deletes a group and the notes seen in it; the entries they have in a list stay there. Those done
 * long ago, no longer on the canvas, are only released, so they can still be recovered.
 */
export async function deleteGroup(
  c: Collections,
  id: string,
  now = new Date(),
): Promise<NoteCardView[]> {
  const group = await requireGroup(c, id);
  const cards = await withEntries(c, await c.noteCards.find({ groupId: group._id }).toArray());
  const seen = cards.filter((card) => shown(card, now)).map((card) => card._id);
  await c.noteCards.deleteMany({ _id: { $in: seen } });
  return dissolveGroup(c, id, now);
}

/**
 * Dissolves a group: its cards are kept and stay at the same place on the canvas (coordinates go
 * from relative to absolute). Returns the released cards.
 */
export async function dissolveGroup(
  c: Collections,
  id: string,
  now = new Date(),
): Promise<NoteCardView[]> {
  const group = await requireGroup(c, id);
  const children = await c.noteCards.find({ groupId: group._id }).toArray();

  if (children.length > 0) {
    await c.noteCards.bulkWrite(
      children.map((card) => {
        const abs = toAbsolute(card, group);
        return {
          updateOne: {
            filter: { _id: card._id },
            update: {
              $set: { groupId: null, x: clampCoord(abs.x), y: clampCoord(abs.y), updatedAt: now },
            },
          },
        };
      }),
    );
  }
  await c.noteGroups.deleteOne({ _id: group._id });
  const released = { _id: { $in: children.map((card) => card._id) } };
  return withEntries(c, await c.noteCards.find(released).toArray());
}
