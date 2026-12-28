import { z } from 'zod';
import { ITEM_TEXT_MAX, ITEM_TITLE_MAX } from '../item-constants';
import { NOTE_COORD_MAX, NOTE_GROUP_HEIGHT, NOTE_GROUP_WIDTH } from '../note-constants';
import { IsoDateTime, ObjectIdString } from './common';

/** Notes are cards placed on a canvas; they can be grouped and marked as done. */

const Coord = z.number().int().min(0).max(NOTE_COORD_MAX);
const CardWidth = z.number().int().min(160).max(1_000);
const GroupSize = z.number().int().min(160).max(4_000);
/** A title and a description, as long as those of a list entry: a note can be one. */
const CardText = z.string().max(ITEM_TITLE_MAX + 1 + ITEM_TEXT_MAX);

export const NoteCardSchema = z.object({
  id: ObjectIdString,
  text: CardText,
  /** With a `groupId`, `x` and `y` are relative to the group corner; otherwise to the canvas. */
  x: Coord,
  y: Coord,
  w: CardWidth,
  groupId: ObjectIdString.nullable(),
  doneAt: IsoDateTime.nullable(),
  /**
   * The list the note belongs to and the entry it is there; missing on a note of its own. The text
   * and `doneAt` of the note are then those of the entry.
   */
  listId: ObjectIdString.optional(),
  itemId: ObjectIdString.optional(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type NoteCard = z.infer<typeof NoteCardSchema>;

export const NoteGroupSchema = z.object({
  id: ObjectIdString,
  title: z.string().max(120),
  x: Coord,
  y: Coord,
  w: GroupSize,
  h: GroupSize,
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type NoteGroup = z.infer<typeof NoteGroupSchema>;

/** What is drawn on the canvas: without cards done more than 24 h ago. */
export const NoteBoardSchema = z.object({
  cards: z.array(NoteCardSchema),
  groups: z.array(NoteGroupSchema),
});
export type NoteBoard = z.infer<typeof NoteBoardSchema>;

/**
 * How a note joins a list: `listId` adds an entry to that list (or takes the entry it already has
 * there), `itemId` ties the note back to an entry that exists (undoing).
 */
const ListLink = { listId: ObjectIdString.optional(), itemId: ObjectIdString.optional() };

/** Without `x`/`y` the server picks the first free spot (quick capture, mobile). */
export const CreateNoteCardSchema = z.object({
  text: CardText.default(''),
  ...ListLink,
  x: Coord.optional(),
  y: Coord.optional(),
  groupId: ObjectIdString.nullable().optional(),
});
export type CreateNoteCard = z.input<typeof CreateNoteCardSchema>;

export const UpdateNoteCardSchema = z
  .object({
    text: CardText,
    x: Coord,
    y: Coord,
    w: CardWidth,
    groupId: ObjectIdString.nullable(),
    /** `true` sets `doneAt` (once); `false` clears it. */
    done: z.boolean(),
    ...ListLink,
    /** `null` unties the note from its entry, which stays in the list. */
    listId: ObjectIdString.nullable(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');
export type UpdateNoteCard = z.infer<typeof UpdateNoteCardSchema>;

/** Move several cards at once (e.g. when grouping a selection). */
export const MoveNoteCardsSchema = z.object({
  moves: z
    .array(
      z.object({
        id: ObjectIdString,
        x: Coord,
        y: Coord,
        groupId: ObjectIdString.nullable().optional(),
      }),
    )
    .min(1)
    .max(200),
});
export type MoveNoteCards = z.infer<typeof MoveNoteCardsSchema>;

export const CreateNoteGroupSchema = z.object({
  title: z.string().max(120).default(''),
  x: Coord.optional(),
  y: Coord.optional(),
  w: GroupSize.default(NOTE_GROUP_WIDTH),
  h: GroupSize.default(NOTE_GROUP_HEIGHT),
});
export type CreateNoteGroup = z.input<typeof CreateNoteGroupSchema>;

export const UpdateNoteGroupSchema = z
  .object({
    title: z.string().max(120),
    x: Coord,
    y: Coord,
    w: GroupSize,
    h: GroupSize,
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');
export type UpdateNoteGroup = z.infer<typeof UpdateNoteGroupSchema>;
