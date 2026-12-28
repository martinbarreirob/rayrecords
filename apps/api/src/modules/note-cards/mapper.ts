import type { NoteCard, NoteGroup } from '@rayrecords/shared';
import type { NoteGroupDoc } from '../../db/documents';
import type { NoteCardView } from './linked';

export function toNoteCard(doc: NoteCardView): NoteCard {
  return {
    id: doc._id.toHexString(),
    text: doc.text,
    x: doc.x,
    y: doc.y,
    w: doc.w,
    groupId: doc.groupId ? doc.groupId.toHexString() : null,
    doneAt: doc.doneAt ? doc.doneAt.toISOString() : null,
    ...(doc.listId && { listId: doc.listId.toHexString() }),
    ...(doc.itemId && { itemId: doc.itemId.toHexString() }),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function toNoteGroup(doc: NoteGroupDoc): NoteGroup {
  return {
    id: doc._id.toHexString(),
    title: doc.title,
    x: doc.x,
    y: doc.y,
    w: doc.w,
    h: doc.h,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}
