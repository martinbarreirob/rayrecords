import { z } from 'zod';
import { EVENTS_LIST_SLUG } from '../event-constants';
import {
  BOARD_COLORS,
  COLUMN_ICONS,
  HEX_COLOR,
  LABEL_COLORS,
  MAX_LIST_LABELS,
} from '../presets/list-presets';
import { FieldKey, IsoDateTime, ObjectIdString, TagSchema } from './common';

/**
 * A list describes itself: it carries its own field definitions (`fieldDefs`) and, if it is a board,
 * its columns. Creating a new kind of list means creating data, not code. `kind` only records which
 * preset it started from; it does not change behavior.
 */
export const FieldType = z.enum([
  'text',
  'number',
  'money', // stored in cents
  'select',
  'rating',
  'date',
  'url',
  'boolean',
]);
export type FieldType = z.infer<typeof FieldType>;

export const FieldDef = z.object({
  key: FieldKey,
  label: z.string().trim().min(1).max(60),
  type: FieldType,
  options: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
});
export type FieldDef = z.infer<typeof FieldDef>;

export const BoardColumn = z.object({
  key: FieldKey,
  label: z.string().trim().min(1).max(60),
  /** Accent colour (one of the named tones or any `#rrggbb`); without it the web picks one. */
  color: z.union([z.enum(BOARD_COLORS), z.string().regex(HEX_COLOR)]).optional(),
  /** State icon; without it the web shows one by position (first, middle, last). */
  icon: z.enum(COLUMN_ICONS).optional(),
});
export type BoardColumn = z.infer<typeof BoardColumn>;

/**
 * A label of a list: a tag its items can carry, with a colour. Items still hold plain tags, so one
 * that was never given a colour here (typed in a capture, say) works just the same, in grey.
 */
export const ListLabelSchema = z.object({ name: TagSchema, color: z.enum(LABEL_COLORS) });
export type ListLabel = z.infer<typeof ListLabelSchema>;

export const ListKind = z.enum(['media', 'shopping', 'board', 'free']);
export type ListKind = z.infer<typeof ListKind>;

/** Quick-capture alias: letters and digits, no spaces (`peli`, `compra`...). */
export const CaptureAlias = z.string().regex(/^[a-z][a-z0-9]{1,19}$/);

export const ListSchema = z.object({
  id: ObjectIdString,
  name: z.string().trim().min(1).max(80),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  kind: ListKind,
  icon: z.string().max(40).optional(),
  captureAlias: CaptureAlias.optional(),
  fieldDefs: z.array(FieldDef).max(30),
  board: z.object({ columns: z.array(BoardColumn).min(1).max(12) }).optional(),
  /** The labels kept in the list, each name once; missing when it has none yet. */
  labels: z.array(ListLabelSchema).max(MAX_LIST_LABELS).optional(),
  order: z.number(),
  archived: z.boolean(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type List = z.infer<typeof ListSchema>;

export const CreateListSchema = ListSchema.pick({
  name: true,
  kind: true,
  icon: true,
  captureAlias: true,
  fieldDefs: true,
  board: true,
}).extend({
  fieldDefs: z.array(FieldDef).max(30).default([]),
});
export type CreateList = z.infer<typeof CreateListSchema>;

export const UpdateListSchema = CreateListSchema.partial().extend({
  /** No default: a PATCH that does not mention it must not empty the list fields. */
  fieldDefs: z.array(FieldDef).max(30).optional(),
  /** `null` removes the capture alias. */
  captureAlias: CaptureAlias.nullable().optional(),
  archived: z.boolean().optional(),
  order: z.number().optional(),
});
export type UpdateList = z.infer<typeof UpdateListSchema>;

/** How many grid cells a tile of the lists screen takes on one axis: one or two (half the grid). */
export const TileSpan = z.union([z.literal(1), z.literal(2)]);
export type TileSpan = z.infer<typeof TileSpan>;

/**
 * A tile of the lists screen: a list (its id) or the locked calendar list (its reserved slug),
 * `w` columns wide and `h` rows tall.
 */
export const ListTileSchema = z.object({
  id: z.union([ObjectIdString, z.literal(EVENTS_LIST_SLUG)]),
  w: TileSpan,
  h: TileSpan,
});
export type ListTile = z.infer<typeof ListTileSchema>;

/**
 * The arrangement of the lists screen, in reading order; the grid packs the tiles from it. Empty
 * means the user has not arranged anything: the web lays the lists out by itself.
 */
export const ListsLayoutSchema = z.object({ tiles: z.array(ListTileSchema).max(300) });
export type ListsLayout = z.infer<typeof ListsLayoutSchema>;
