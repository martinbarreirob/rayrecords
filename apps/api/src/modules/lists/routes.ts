import {
  CreateListSchema,
  ListLabelSchema,
  ListSchema,
  MAX_LIST_LABELS,
  ListsLayoutSchema,
  ObjectIdString,
  UpdateListSchema,
  EVENTS_LIST_SLUG,
  slugify,
} from '@rayrecords/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import type { Collections } from '../../db/client';
import type { ListDoc } from '../../db/documents';
import { ApiError } from '../../http/errors';
import { isDuplicateKey } from '../../http/mongo';
import { ORDER_STEP } from '../items/ordering';
import { toList } from './mapper';

const IdParams = z.object({ id: ObjectIdString });

/** Unique slug from the name: `peliculas`, `peliculas-2`, and so on. */
async function uniqueSlug(c: Collections, name: string): Promise<string> {
  const base = slugify(name) || 'lista';
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    // The slug of the events list belongs to the calendar's locked list.
    if (slug === EVENTS_LIST_SLUG) continue;
    if (!(await c.lists.findOne({ slug }, { projection: { _id: 1 } }))) return slug;
  }
}

/** Turns the unique alias index violation into a 409 naming the list that uses it. */
async function aliasConflict(c: Collections, alias: string | undefined): Promise<ApiError> {
  const owner = alias ? await c.lists.findOne({ captureAlias: alias }) : null;
  return new ApiError(
    409,
    'alias_in_use',
    owner
      ? `El alias «${alias}» ya lo usa la lista «${owner.name}»`
      : `El alias «${alias}» ya está en uso`,
  );
}

export const listsRoutes: FastifyPluginAsyncZod = async (app) => {
  const c = app.data;

  app.get(
    '/lists',
    {
      schema: {
        querystring: z.object({ archived: z.enum(['true', 'false']).default('false') }),
        response: { 200: z.array(ListSchema) },
      },
    },
    async (request) => {
      const docs = await c.lists
        .find({ archived: request.query.archived === 'true' })
        // Most recently edited first (the list or any of its items); `order` only breaks ties.
        .sort({ updatedAt: -1, order: 1 })
        .toArray();
      return docs.map(toList);
    },
  );

  /**
   * The arrangement of the lists screen (order and size of each tile). It is a preference of the
   * user, kept on the account like the theme: saving it never counts as editing a list.
   */
  app.get(
    '/lists/layout',
    { schema: { response: { 200: ListsLayoutSchema } } },
    async (request) => {
      const user = await app.db.collections.users.findOne(
        { _id: new ObjectId(request.user!.id) },
        { projection: { listsLayout: 1 } },
      );
      return { tiles: user?.listsLayout ?? [] };
    },
  );

  /** Replaces the whole arrangement; an empty one goes back to the automatic layout. */
  app.put(
    '/lists/layout',
    { schema: { body: ListsLayoutSchema, response: { 200: ListsLayoutSchema } } },
    async (request) => {
      // A tile appears once: the first mention wins.
      const seen = new Set<string>();
      const tiles = request.body.tiles.filter((tile) => !seen.has(tile.id) && seen.add(tile.id));
      await app.db.collections.users.updateOne(
        { _id: new ObjectId(request.user!.id) },
        { $set: { listsLayout: tiles } },
      );
      return { tiles };
    },
  );

  app.post(
    '/lists',
    { schema: { body: CreateListSchema, response: { 201: ListSchema } } },
    async (request, reply) => {
      const body = request.body;
      const keys = body.fieldDefs.map((f) => f.key);
      if (new Set(keys).size !== keys.length) {
        throw new ApiError(400, 'validation_error', 'Hay campos con la clave repetida');
      }

      const last = await c.lists.find({}).sort({ order: -1 }).limit(1).next();
      const now = new Date();
      const doc: ListDoc = {
        _id: new ObjectId(),
        name: body.name,
        slug: await uniqueSlug(c, body.name),
        kind: body.kind,
        ...(body.icon !== undefined && { icon: body.icon }),
        ...(body.captureAlias !== undefined && { captureAlias: body.captureAlias }),
        fieldDefs: body.fieldDefs,
        ...(body.board !== undefined && { board: body.board }),
        order: (last?.order ?? 0) + ORDER_STEP,
        archived: false,
        createdAt: now,
        updatedAt: now,
      };
      try {
        await c.lists.insertOne(doc);
      } catch (error) {
        if (isDuplicateKey(error, 'captureAlias')) throw await aliasConflict(c, body.captureAlias);
        throw error;
      }
      return reply.status(201).send(toList(doc));
    },
  );

  app.patch(
    '/lists/:id',
    {
      schema: {
        params: IdParams,
        body: UpdateListSchema,
        response: { 200: ListSchema },
      },
    },
    async (request) => {
      const { id } = request.params;
      const { captureAlias, fieldDefs, ...rest } = request.body;

      if (fieldDefs) {
        const keys = fieldDefs.map((f) => f.key);
        if (new Set(keys).size !== keys.length) {
          throw new ApiError(400, 'validation_error', 'Hay campos con la clave repetida');
        }
      }

      const $set: Record<string, unknown> = { ...rest, updatedAt: new Date() };
      if (fieldDefs) $set.fieldDefs = fieldDefs;
      if (typeof captureAlias === 'string') $set.captureAlias = captureAlias;
      const update = {
        $set,
        ...(captureAlias === null && { $unset: { captureAlias: '' as const } }),
      };

      let doc: ListDoc | null;
      try {
        doc = await c.lists.findOneAndUpdate({ _id: new ObjectId(id) }, update, {
          returnDocument: 'after',
        });
      } catch (error) {
        if (isDuplicateKey(error, 'captureAlias'))
          throw await aliasConflict(c, captureAlias ?? undefined);
        throw error;
      }
      if (!doc) throw new ApiError(404, 'not_found', 'La lista no existe');
      return toList(doc);
    },
  );

  /**
   * Keeps a label in the list, or gives a new colour to the one with that name. One label at a time
   * and in the database itself, so two saved at once are both kept.
   */
  app.put(
    '/lists/:id/labels',
    { schema: { params: IdParams, body: ListLabelSchema, response: { 200: ListSchema } } },
    async (request) => {
      const _id = new ObjectId(request.params.id);
      const { name, color } = request.body;
      const updatedAt = new Date();
      const doc =
        (await c.lists.findOneAndUpdate(
          { _id, 'labels.name': name },
          { $set: { 'labels.$.color': color, updatedAt } },
          { returnDocument: 'after' },
        )) ??
        (await c.lists.findOneAndUpdate(
          {
            _id,
            'labels.name': { $ne: name },
            [`labels.${MAX_LIST_LABELS - 1}`]: { $exists: false },
          },
          { $push: { labels: { name, color } }, $set: { updatedAt } },
          { returnDocument: 'after' },
        ));
      if (doc) return toList(doc);
      if (!(await c.lists.findOne({ _id }, { projection: { _id: 1 } })))
        throw new ApiError(404, 'not_found', 'La lista no existe');
      throw new ApiError(
        409,
        'too_many_labels',
        `Una lista admite ${MAX_LIST_LABELS} etiquetas como mucho`,
      );
    },
  );

  /** Removes the list for good with its items and their history. Archived lists can be removed too. */
  app.delete(
    '/lists/:id',
    { schema: { params: IdParams, response: { 204: z.null() } } },
    async (request, reply) => {
      const _id = new ObjectId(request.params.id);
      const list = await c.lists.findOne({ _id }, { projection: { _id: 1 } });
      if (!list) throw new ApiError(404, 'not_found', 'La lista no existe');
      await Promise.all([
        c.itemHistory.deleteMany({ listId: _id }),
        c.items.deleteMany({ listId: _id }),
        // Its tile leaves the arrangement of the lists screen too.
        app.db.collections.users.updateOne(
          { _id: new ObjectId(request.user!.id) },
          { $pull: { listsLayout: { id: request.params.id } } },
        ),
      ]);
      await c.lists.deleteOne({ _id });
      return reply.status(204).send(null);
    },
  );
};
