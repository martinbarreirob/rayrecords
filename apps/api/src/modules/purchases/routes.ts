import {
  AddPurchaseLineSchema,
  CreatePurchaseSchema,
  DEFAULT_VAT_RATE,
  DateOnlySchema,
  MAX_PURCHASE_LINES,
  ObjectIdString,
  PurchaseSchema,
  UpdatePurchaseLineSchema,
  UpdatePurchaseSchema,
  purchaseTotals,
  type Purchase,
} from '@rayrecords/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import type { ManufacturerDoc, ProductDoc, PurchaseDoc } from '../../db/documents';
import { ApiError } from '../../http/errors';
import { insertNumbered } from '../../http/mongo';
import { hasUnits, movedQuantity } from '../stock/units';

const IdParams = z.object({ id: ObjectIdString });
const LineParams = z.object({ id: ObjectIdString, productId: ObjectIdString });

type PurchaseLineDoc = PurchaseDoc['lines'][number];

function toPurchase(doc: PurchaseDoc): Purchase {
  const { _id, manufacturerId, lines, createdAt, status, ...rest } = doc;
  return {
    id: _id.toHexString(),
    ...rest,
    status: status ?? 'closed',
    manufacturerId: manufacturerId?.toHexString() ?? null,
    lines: lines.map((line) => ({ ...line, productId: line.productId.toHexString() })),
    createdAt: createdAt.toISOString(),
  };
}

/** The totals a purchase stores (see `purchaseTotals`); the split by rate is worked out to show it. */
export function storedTotals(
  lines: readonly { quantity: number; unitCostCents: number; vatRate: number }[],
): Pick<PurchaseDoc, 'baseCents' | 'vatCents' | 'totalCents'> {
  const { baseCents, vatCents, totalCents } = purchaseTotals(lines);
  return { baseCents, vatCents, totalCents };
}

/** The line of a product on a purchase, or a 404. */
function lineOn(doc: PurchaseDoc, productId: string): { line: PurchaseLineDoc; index: number } {
  const index = doc.lines.findIndex((line) => line.productId.toHexString() === productId);
  const line = doc.lines[index];
  if (!line) throw new ApiError(404, 'not_found', 'Ese producto no está en la compra');
  return { line, index };
}

/**
 * A line as the product is now: its name and reference are copied from the stock, and so is its
 * VAT rate unless the purchase was made at another one.
 */
function lineOf(
  product: ProductDoc,
  quantity: number,
  unitCostCents: number,
  vatRate: number = product.vatRate ?? DEFAULT_VAT_RATE,
): PurchaseLineDoc {
  return {
    productId: product._id,
    name: product.name,
    ...(product.sku !== undefined && { sku: product.sku }),
    quantity,
    unitCostCents,
    vatRate,
  };
}

export const purchasesRoutes: FastifyPluginAsyncZod = async (app) => {
  const c = app.data;

  async function findPurchase(id: string): Promise<PurchaseDoc> {
    const doc = await c.purchases.findOne({ _id: new ObjectId(id) });
    if (!doc) throw new ApiError(404, 'not_found', 'La compra no existe');
    return doc;
  }

  /** Lines only change while the purchase is open. */
  async function findOpenPurchase(id: string): Promise<PurchaseDoc> {
    const doc = await c.purchases.findOne({ _id: new ObjectId(id), status: 'open' });
    if (doc) return doc;
    await findPurchase(id); // 404 when it does not exist at all
    throw new ApiError(409, 'conflict', 'La compra está cerrada: reábrela para cambiarla');
  }

  async function findManufacturer(id: string | null): Promise<ManufacturerDoc | null> {
    if (!id) return null;
    const manufacturer = await c.manufacturers.findOne({ _id: new ObjectId(id) });
    if (!manufacturer) throw new ApiError(400, 'validation_error', 'El proveedor no existe');
    return manufacturer;
  }

  /**
   * The VAT rate a new line of a purchase starts with when none is given: the one of its last
   * line, else of the last line of the newest other purchase from the same manufacturer (a
   * supplier abroad bills at its own country's rate), else `undefined` for the product's own.
   */
  async function lastVatRate(doc: PurchaseDoc): Promise<number | undefined> {
    const last = doc.lines.at(-1);
    if (last) return last.vatRate;
    // With no supplier there is no "same manufacturer" to learn from.
    if (!doc.manufacturerId) return undefined;
    const previous = await c.purchases.findOne(
      { _id: { $ne: doc._id }, manufacturerId: doc.manufacturerId, 'lines.0': { $exists: true } },
      { sort: { createdAt: -1 }, projection: { lines: { $slice: -1 } } },
    );
    return previous?.lines.at(-1)?.vatRate;
  }

  /**
   * Units in: they add up to the stock, the cost of the line becomes the cost of the product and
   * a product with no manufacturer yet gets the purchase's one.
   */
  async function receive(
    line: Pick<PurchaseLineDoc, 'productId' | 'quantity' | 'unitCostCents'>,
    manufacturerId: ObjectId | null,
    now: Date,
  ): Promise<void> {
    await c.products.updateOne({ _id: line.productId }, [
      {
        $set: {
          quantity: movedQuantity(line.quantity),
          costCents: line.unitCostCents,
          updatedAt: now,
          ...(manufacturerId && {
            manufacturerId: { $ifNull: ['$manufacturerId', manufacturerId] },
          }),
        },
      },
    ]);
  }

  /**
   * Units out again (a line lowered or taken off, a purchase annulled), with any other change to
   * the product in the same write. Refused with `refusal` when they were sold meanwhile: the stock
   * would go below zero. A product deleted since has nothing to take back: `false`.
   */
  async function giveBack(
    line: PurchaseLineDoc,
    units: number,
    now: Date,
    { set = {}, refusal }: { set?: Partial<ProductDoc>; refusal?: string } = {},
  ): Promise<boolean> {
    const { matchedCount } = await c.products.updateOne(
      { _id: line.productId, ...hasUnits(units) },
      [{ $set: { ...set, quantity: movedQuantity(-units), updatedAt: now } }],
    );
    if (matchedCount) return true;
    const exists = await c.products.countDocuments({ _id: line.productId }, { limit: 1 });
    if (!exists) return false;
    throw new ApiError(
      409,
      'conflict',
      refusal ??
        `Ya no quedan en stock ${units === 1 ? 'esa unidad' : `esas ${units} unidades`} de «${line.name}»`,
    );
  }

  /**
   * Stores the new lines, but only over the ones that were read: if another request changed the
   * lines or closed the purchase meanwhile, nothing is written, `undo` puts the stock back as it
   * was and the change is refused, so the stock never holds units of a line that was lost.
   */
  async function saveLines(
    doc: PurchaseDoc,
    lines: PurchaseLineDoc[],
    undo: () => Promise<unknown>,
  ): Promise<Purchase> {
    const totals = storedTotals(lines);
    const { matchedCount } = await c.purchases.updateOne(
      { _id: doc._id, status: 'open', lines: doc.lines },
      { $set: { lines, ...totals } },
    );
    if (!matchedCount) {
      await undo();
      throw new ApiError(
        409,
        'conflict',
        'La compra ha cambiado mientras tanto: vuelve a cargarla y repite el cambio',
      );
    }
    return toPurchase({ ...doc, lines, ...totals });
  }

  /** Units moved for a line that was not saved go the other way again. */
  const restock = (productId: ObjectId, units: number) => () =>
    c.products.updateOne({ _id: productId }, [{ $set: { quantity: movedQuantity(units) } }]);

  /**
   * Newest first. `from` and `to` are the days the goods arrived, both included; either can be
   * left out. `manufacturer` keeps the purchases of one.
   */
  app.get(
    '/purchases',
    {
      schema: {
        querystring: z.object({
          limit: z.coerce.number().int().min(1).max(500).default(200),
          from: DateOnlySchema.optional(),
          to: DateOnlySchema.optional(),
          manufacturer: ObjectIdString.optional(),
        }),
        response: { 200: z.array(PurchaseSchema) },
      },
    },
    async (request) => {
      const { limit, from, to, manufacturer } = request.query;
      const docs = await c.purchases
        .find({
          ...((from || to) && { date: { ...(from && { $gte: from }), ...(to && { $lte: to }) } }),
          ...(manufacturer && { manufacturerId: new ObjectId(manufacturer) }),
        })
        .sort({ date: -1, number: -1 })
        .limit(limit)
        .toArray();
      return docs.map(toPurchase);
    },
  );

  app.get(
    '/purchases/:id',
    { schema: { params: IdParams, response: { 200: PurchaseSchema } } },
    async (request) => toPurchase(await findPurchase(request.params.id)),
  );

  /**
   * Opens a purchase from a manufacturer, usually with no lines yet. Lines given here go into the
   * stock at once, like the ones added later; the same product twice counts once.
   */
  app.post(
    '/purchases',
    { schema: { body: CreatePurchaseSchema, response: { 201: PurchaseSchema } } },
    async (request, reply) => {
      const { manufacturerId, date, reference, notes } = request.body;
      const manufacturer = await findManufacturer(manufacturerId);

      const wanted = new Map<string, { quantity: number; unitCostCents: number }>();
      for (const line of request.body.lines) {
        const quantity = (wanted.get(line.productId)?.quantity ?? 0) + line.quantity;
        wanted.set(line.productId, { quantity, unitCostCents: line.unitCostCents });
      }
      const ids = [...wanted.keys()].map((id) => new ObjectId(id));
      const products = await c.products.find({ _id: { $in: ids } }).toArray();
      if (products.length !== ids.length) {
        throw new ApiError(400, 'validation_error', 'Un producto de la compra ya no existe');
      }
      const byId = new Map(products.map((product) => [product._id.toHexString(), product]));
      const lines = [...wanted].map(([id, line]) =>
        lineOf(byId.get(id)!, line.quantity, line.unitCostCents),
      );

      const now = new Date();
      const doc = await insertNumbered(c.purchases, (last): PurchaseDoc => ({
        _id: new ObjectId(),
        number: (last?.number ?? 0) + 1,
        manufacturerId: manufacturer?._id ?? null,
        manufacturerName: manufacturer?.name ?? '',
        date,
        ...(reference !== undefined && { reference }),
        ...(notes !== undefined && { notes }),
        status: 'open',
        lines,
        ...storedTotals(lines),
        createdAt: now,
      }));

      // The purchase is on record: now the stock. Adding units cannot fail for lack of anything.
      await Promise.all(lines.map((line) => receive(line, manufacturer?._id ?? null, now)));
      return reply.status(201).send(toPurchase(doc));
    },
  );

  /**
   * Changes who it was bought from, the day, the delivery note or the notes, and closes or reopens
   * it. A closed purchase can still be corrected here; only its lines are fixed.
   */
  app.patch(
    '/purchases/:id',
    { schema: { params: IdParams, body: UpdatePurchaseSchema, response: { 200: PurchaseSchema } } },
    async (request) => {
      const doc = await findPurchase(request.params.id);
      const { manufacturerId, date, reference, notes, status } = request.body;
      const set: Partial<PurchaseDoc> = {};
      const unset: Record<string, ''> = {};
      if (manufacturerId !== undefined) {
        const manufacturer = await findManufacturer(manufacturerId);
        set.manufacturerId = manufacturer?._id ?? null;
        set.manufacturerName = manufacturer?.name ?? '';
      }
      if (date !== undefined) set.date = date;
      if (status !== undefined) set.status = status;
      for (const [key, value] of [
        ['reference', reference],
        ['notes', notes],
      ] as const) {
        if (value === null) unset[key] = '';
        else if (value !== undefined) set[key] = value;
      }
      const updated = await c.purchases.findOneAndUpdate(
        { _id: doc._id },
        {
          ...(Object.keys(set).length > 0 && { $set: set }),
          ...(Object.keys(unset).length > 0 && { $unset: unset }),
        },
        { returnDocument: 'after' },
      );
      return toPurchase(updated ?? doc);
    },
  );

  /** One more product on an open purchase: its units go into the stock right away. */
  app.post(
    '/purchases/:id/lines',
    {
      schema: { params: IdParams, body: AddPurchaseLineSchema, response: { 201: PurchaseSchema } },
    },
    async (request, reply) => {
      const { productId, quantity, unitCostCents, vatRate } = request.body;
      const [doc, product] = await Promise.all([
        findOpenPurchase(request.params.id),
        c.products.findOne({ _id: new ObjectId(productId) }),
      ]);
      if (doc.lines.some((line) => line.productId.toHexString() === productId)) {
        throw new ApiError(409, 'conflict', 'Ese producto ya está en la compra');
      }
      if (doc.lines.length >= MAX_PURCHASE_LINES) {
        throw new ApiError(
          400,
          'validation_error',
          `Una compra admite ${MAX_PURCHASE_LINES} productos como mucho`,
        );
      }
      if (!product) throw new ApiError(400, 'validation_error', 'El producto no existe');

      const line = lineOf(product, quantity, unitCostCents, vatRate ?? (await lastVatRate(doc)));
      await receive(line, doc.manufacturerId, new Date());
      const saved = await saveLines(
        doc,
        [...doc.lines, line],
        restock(line.productId, -line.quantity),
      );
      return reply.status(201).send(saved);
    },
  );

  /**
   * Corrects a line of an open purchase. The stock follows the difference in units and the cost
   * becomes the product's. The VAT rate stays on the line: the product keeps the one it is sold
   * with.
   */
  app.patch(
    '/purchases/:id/lines/:productId',
    {
      schema: {
        params: LineParams,
        body: UpdatePurchaseLineSchema,
        response: { 200: PurchaseSchema },
      },
    },
    async (request) => {
      const doc = await findOpenPurchase(request.params.id);
      const { line, index } = lineOn(doc, request.params.productId);

      const { quantity = line.quantity, unitCostCents, vatRate } = request.body;
      const now = new Date();
      const delta = quantity - line.quantity;
      const set: Partial<ProductDoc> = {
        ...(unitCostCents !== undefined && { costCents: unitCostCents }),
      };
      // How many units the stock really moved, to undo them if the line cannot be saved.
      let moved = 0;
      if (delta < 0) {
        if (await giveBack(line, -delta, now, { set })) moved = delta;
      } else {
        const { matchedCount } = await c.products.updateOne({ _id: line.productId }, [
          { $set: { ...set, quantity: movedQuantity(delta), updatedAt: now } },
        ]);
        if (matchedCount) moved = delta;
      }

      const lines = doc.lines.map((current, i) =>
        i === index
          ? {
              ...current,
              quantity,
              ...(unitCostCents !== undefined && { unitCostCents }),
              ...(vatRate !== undefined && { vatRate }),
            }
          : current,
      );
      return saveLines(doc, lines, restock(line.productId, -moved));
    },
  );

  /** Takes a product off an open purchase: its units leave the stock again. */
  app.delete(
    '/purchases/:id/lines/:productId',
    { schema: { params: LineParams, response: { 200: PurchaseSchema } } },
    async (request) => {
      const doc = await findOpenPurchase(request.params.id);
      const { line } = lineOn(doc, request.params.productId);
      const taken = await giveBack(line, line.quantity, new Date());
      return saveLines(
        doc,
        doc.lines.filter((current) => current !== line),
        taken ? restock(line.productId, line.quantity) : async () => undefined,
      );
    },
  );

  /**
   * Undoes a purchase recorded by mistake: its units leave the stock again. It is refused when
   * some of them were already sold (the stock would go below zero); costs are left as they are.
   */
  app.delete(
    '/purchases/:id',
    { schema: { params: IdParams, response: { 204: z.null() } } },
    async (request, reply) => {
      const doc = await findPurchase(request.params.id);
      const now = new Date();
      const taken: PurchaseLineDoc[] = [];
      for (const line of doc.lines) {
        try {
          const refusal = `No se puede anular: ya no quedan en stock las unidades de «${line.name}»`;
          if (await giveBack(line, line.quantity, now, { refusal })) taken.push(line);
        } catch (error) {
          // What was already taken out goes back in, so a refused annulment changes nothing.
          await Promise.all(taken.map((done) => restock(done.productId, done.quantity)()));
          throw error;
        }
      }
      await c.purchases.deleteOne({ _id: doc._id });
      return reply.status(204).send(null);
    },
  );
};
