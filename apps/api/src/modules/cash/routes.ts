import {
  CashCloseSchema,
  CashClosesQuerySchema,
  CashMovementSchema,
  CreateCashCloseSchema,
  CreateCashMovementSchema,
  CurrentCashSchema,
  DEFAULT_TIME_ZONE,
  ObjectIdString,
  RecountCashCloseSchema,
  ReopenCashCloseSchema,
  cashMovementTotals,
  cashTotals,
  closeFigures,
  countedCents,
  expectedCashCents,
  openingAfter,
  salesCents,
  ticketsCashCents,
  type CashClose,
  type CashMovement,
  type CashMovementTotals,
  type CashTotals,
  type CloseFigures,
  type DenominationCount,
  type VoidedLater,
} from '@rayrecords/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ObjectId, type Filter } from 'mongodb';
import { z } from 'zod';
import type {
  CashCloseDoc,
  CashCloseRevisionDoc,
  CashMovementDoc,
  TicketDoc,
} from '../../db/documents';
import { ApiError } from '../../http/errors';
import { dayRange, insertNumbered } from '../../http/mongo';
import { TICKET_STATE_FILTERS, countedInClose } from '../sales/ticket-filters';
import type { ExportTicket } from './export';

/** The fields of a stored ticket the till adds up (`cashTotals`) and the close that took it in. */
export const TOTALS_PROJECTION = {
  number: 1,
  series: 1,
  'lines.quantity': 1,
  'lines.unitPriceCents': 1,
  'lines.vatRate': 1,
  'returns.quantity': 1,
  'returns.unitPriceCents': 1,
  'returns.vatRate': 1,
  totalCents: 1,
  payment: 1,
  'voucherPaid.amountCents': 1,
  'voucherPaid.compensation': 1,
  'voucherPaid.gift': 1,
  'voucherIssued.amountCents': 1,
  'giftVouchers.amountCents': 1,
  exchangeOf: 1,
  cashClose: 1,
  createdAt: 1,
} as const;

/** A stored ticket as `TOTALS_PROJECTION` reads it (a whole `TicketDoc` is one too). */
export type TotalsTicketDoc = Omit<ExportTicket, 'createdAt'> &
  Pick<TicketDoc, '_id' | 'createdAt'>;

/** A ticket of a close voided after it: what it added to the close, and why it was voided. */
type VoidedTicketDoc = TotalsTicketDoc &
  Required<Pick<TicketDoc, 'voidedAt'>> &
  Pick<TicketDoc, 'voidReason' | 'voidNote'>;

/** The fields of a voided ticket a close lists under `voidedLater`. */
const VOIDED_PROJECTION = {
  ...TOTALS_PROJECTION,
  voidedAt: 1,
  voidReason: 1,
  voidNote: 1,
} as const;

function toVoidedLater(doc: VoidedTicketDoc): VoidedLater {
  const totals = ticketTotals([doc]);
  return {
    ticketId: doc._id.toHexString(),
    number: doc.number,
    ...(doc.series && { series: doc.series }),
    salesCents: salesCents(totals),
    cashCents: totals.cashCents,
    voidedAt: doc.voidedAt.toISOString(),
    ...(doc.voidReason && { voidReason: doc.voidReason }),
    ...(doc.voidNote && { voidNote: doc.voidNote }),
  };
}

/** Cents as an amount in an error message: «12,50 €». */
function euros(cents: number): string {
  return `${(cents / 100).toFixed(2).replace('.', ',')} €`;
}

/** Another close was saved after this one started reading: both counted the same drawer. */
function closedMeanwhile(): ApiError {
  return new ApiError(409, 'conflict', 'Otra persona acaba de cerrar la caja; vuelve a cargarla');
}

/** A stored ticket with its date as ISO text, as the totals and the exports read it. */
export function forTotals<T extends TotalsTicketDoc>(
  doc: T,
): Omit<T, 'createdAt'> & { createdAt: string } {
  return { ...doc, createdAt: doc.createdAt.toISOString() };
}

/** What stored tickets add up to. */
export function ticketTotals(docs: readonly TotalsTicketDoc[]): CashTotals {
  return cashTotals(docs.map(forTotals));
}

/**
 * A close as it is stored: the totals of its tickets and movements, the float it started from,
 * the count and what stays, with the figures `closeFigures` works out (the caller checks them).
 */
export function closeDoc(input: {
  number: number;
  since: Date | null;
  totals: CashTotals;
  movements: CashMovementTotals;
  openingCents: number;
  /** What the previous close left: stored only when the float was set to something else. */
  carriedCents?: number | undefined;
  counts: DenominationCount[];
  /** The count given as a total, with no notes and coins. */
  countedCents?: number | undefined;
  keptCents: number;
  note: string;
  createdAt: Date;
  /**
   * Open tickets left out for the next close (plain ones and rectifying invoices apart, since each
   * series has its own numbers), and the cash they keep in the drawer.
   */
  deferred?: { tickets: number[]; rectifications?: number[] | undefined; cashCents: number };
}): { doc: CashCloseDoc; figures: CloseFigures } {
  const { totals, movements, openingCents, counts, keptCents } = input;
  const deferred =
    input.deferred?.tickets.length || input.deferred?.rectifications?.length
      ? input.deferred
      : null;
  // The drawer also holds the cash of the tickets left out: they are paid, just not closed yet.
  const expectedCents =
    expectedCashCents(openingCents, totals.cashCents, movements) + (deferred?.cashCents ?? 0);
  const counted = input.countedCents ?? countedCents(counts);
  const carried =
    input.carriedCents !== undefined && input.carriedCents !== openingCents
      ? input.carriedCents
      : undefined;
  const figures = closeFigures({
    expectedCents,
    countedCents: counted,
    keptCents,
    ...(deferred && { deferredCents: deferred.cashCents }),
  });
  return {
    figures,
    doc: {
      _id: new ObjectId(),
      number: input.number,
      since: input.since,
      totals: totalsDoc(totals),
      openingCents,
      ...(carried !== undefined && { carriedCents: carried }),
      movements,
      expectedCents,
      counts: input.countedCents === undefined ? counts : [],
      countedCents: counted,
      differenceCents: figures.differenceCents,
      keptCents,
      withdrawnCents: figures.withdrawnCents,
      ...(deferred && {
        deferredTickets: deferred.tickets,
        ...(deferred.rectifications?.length && {
          deferredRectifications: deferred.rectifications,
        }),
        deferredCents: deferred.cashCents,
      }),
      note: input.note,
      createdAt: input.createdAt,
    },
  };
}

function totalsOut(totals: CashCloseDoc['totals']): CashTotals {
  return {
    ...totals,
    firstAt: totals.firstAt?.toISOString() ?? null,
    lastAt: totals.lastAt?.toISOString() ?? null,
  };
}

export function toCashClose(
  doc: CashCloseDoc,
  voidedLater: readonly VoidedLater[] = [],
): CashClose {
  return {
    id: doc._id.toHexString(),
    number: doc.number,
    since: doc.since?.toISOString() ?? null,
    totals: totalsOut(doc.totals),
    openingCents: doc.openingCents,
    ...(doc.carriedCents !== undefined && { carriedCents: doc.carriedCents }),
    movements: doc.movements,
    expectedCents: doc.expectedCents,
    counts: doc.counts,
    countedCents: doc.countedCents,
    differenceCents: doc.differenceCents,
    keptCents: doc.keptCents,
    withdrawnCents: doc.withdrawnCents,
    ...(doc.deferredTickets && { deferredTickets: doc.deferredTickets }),
    ...(doc.deferredRectifications && { deferredRectifications: doc.deferredRectifications }),
    ...(doc.deferredCents !== undefined && { deferredCents: doc.deferredCents }),
    note: doc.note,
    createdAt: doc.createdAt.toISOString(),
    ...(doc.correctedAt && { correctedAt: doc.correctedAt.toISOString() }),
    ...(doc.reopenedAt && {
      reopenedAt: doc.reopenedAt.toISOString(),
      reopenReason: doc.reopenReason ?? '',
    }),
    ...(doc.revision !== undefined && { revision: doc.revision }),
    ...(doc.revisions?.length && {
      revisions: doc.revisions.map(
        ({ counts: _counts, correctedAt, reopenedAt, recountedAt, ...revision }) => ({
          ...revision,
          totals: totalsOut(revision.totals),
          createdAt: revision.createdAt.toISOString(),
          ...(correctedAt && { correctedAt: correctedAt.toISOString() }),
          ...(reopenedAt && { reopenedAt: reopenedAt.toISOString() }),
          ...(recountedAt && { recountedAt: recountedAt.toISOString() }),
        }),
      ),
    }),
    ...(voidedLater.length && { voidedLater: [...voidedLater] }),
  };
}

/**
 * What a close said before it was reopened (kept when it is closed again) or before its count was
 * corrected (`recount`: when, and why).
 */
function revisionOf(
  doc: CashCloseDoc,
  recount?: { at: Date; reason: string },
): CashCloseRevisionDoc {
  // Which close it is, where it started, the tickets it left out and the history are not part of it.
  const {
    _id,
    number: _number,
    since: _since,
    deferredTickets: _deferred,
    deferredRectifications: _deferredRectifications,
    revisions: _revisions,
    ticketsAt: _ticketsAt,
    revision,
    reopenedAt,
    reopenReason,
    ...figures
  } = doc;
  return {
    ...figures,
    revision: revision ?? 1,
    ...(recount
      ? { recountedAt: recount.at, recountReason: recount.reason }
      : { reopenedAt: reopenedAt!, reopenReason: reopenReason ?? '' }),
  };
}

/**
 * Refuses a count a close cannot take: more kept than counted, less kept than the cash of the
 * tickets it left out, or a difference over the threshold with no note saying why.
 */
function checkFigures(figures: CloseFigures, note: string, deferredCents: number): void {
  if (!figures.keptValid) {
    throw new ApiError(
      400,
      'validation_error',
      'No se puede dejar en caja más de lo que se ha contado',
    );
  }
  if (!figures.deferredCovered) {
    throw new ApiError(
      400,
      'validation_error',
      `Deja en caja al menos ${euros(deferredCents)}: el efectivo de los tickets que pasan al siguiente cierre`,
    );
  }
  if (figures.noteNeeded && !note) {
    throw new ApiError(
      400,
      'validation_error',
      'El arqueo no cuadra: escribe el motivo del descuadre',
    );
  }
}

/** The rows of a count with some quantity, largest note first: how a close stores them. */
function countsOf(rows: readonly DenominationCount[]): DenominationCount[] {
  return rows.filter((row) => row.quantity > 0).sort((a, b) => b.valueCents - a.valueCents);
}

function toCashMovement(doc: CashMovementDoc): CashMovement {
  return {
    id: doc._id.toHexString(),
    type: doc.type,
    reason: doc.reason,
    amountCents: doc.amountCents,
    note: doc.note,
    ...(doc.cashClose !== undefined && { cashClose: doc.cashClose }),
    ...(doc.fromClose !== undefined && { fromClose: doc.fromClose }),
    createdAt: doc.createdAt.toISOString(),
  };
}

function totalsDoc(totals: CashTotals): CashCloseDoc['totals'] {
  return {
    ...totals,
    firstAt: totals.firstAt ? new Date(totals.firstAt) : null,
    lastAt: totals.lastAt ? new Date(totals.lastAt) : null,
  };
}

/**
 * The till. There is no opening: it is always open, and a close takes in every ticket and every
 * cash movement made since the previous one (but those it is told to leave for the next). The
 * float it starts from is what the previous close left in the drawer, unless the close gives
 * another (the drawer paid an invoice in between, say).
 *
 * The last close can be reopened: its tickets and movements are open again, with whatever was sold
 * since, and closing the till then saves that close again under its own number, keeping what it
 * said before as a revision.
 */
export const cashRoutes: FastifyPluginAsyncZod = async (app) => {
  const c = app.data;

  const openTickets = () =>
    c.tickets
      .find<TotalsTicketDoc>(
        // A voided ticket never enters a close.
        TICKET_STATE_FILTERS.open,
        { projection: TOTALS_PROJECTION },
      )
      .toArray();
  const openMovements = () =>
    c.cashMovements
      .find({ cashClose: { $exists: false } })
      .sort({ createdAt: 1 })
      .toArray();
  const lastClose = () => c.cashCloses.findOne({}, { sort: { number: -1 } });
  /**
   * Closes as the API gives them, each with its tickets voided after it added them up
   * (`voidedLater`): one read of the voided tickets of all of them, on the `cashClose` index.
   * Worked out rather than stored, so it cannot drift from the tickets.
   */
  const withVoidedLater = async (docs: readonly CashCloseDoc[]): Promise<CashClose[]> => {
    if (!docs.length) return [];
    const voided = await c.tickets
      .find<VoidedTicketDoc>(
        { cashClose: { $in: docs.map((doc) => doc.number) }, voidedAt: { $exists: true } },
        { projection: VOIDED_PROJECTION },
      )
      .sort({ series: 1, number: 1 })
      .toArray();
    return docs.map((doc) => {
      // Voided before it added them up (it was reopened and closed again): not in its figures.
      const at = doc.ticketsAt ?? doc.createdAt;
      const later = voided.filter(
        (ticket) => ticket.cashClose === doc.number && ticket.voidedAt > at,
      );
      return toCashClose(doc, later.map(toVoidedLater));
    });
  };
  const oneWithVoidedLater = async (doc: CashCloseDoc): Promise<CashClose> =>
    (await withVoidedLater([doc]))[0]!;
  /**
   * The open period: the close it starts after (`base`) and, when the last close is reopened, that
   * close, which closing the till saves again.
   */
  const period = async () => {
    const [last = null, before = null] = await c.cashCloses
      .find({})
      .sort({ number: -1 })
      .limit(2)
      .toArray();
    return last?.reopenedAt ? { base: before, reopened: last } : { base: last, reopened: null };
  };

  /** What the tickets and movements since the last close add up to, and the float it left. */
  app.get('/cash/current', { schema: { response: { 200: CurrentCashSchema } } }, async () => {
    const [tickets, movements, { base, reopened }] = await Promise.all([
      openTickets(),
      openMovements(),
      period(),
    ]);
    const totals = ticketTotals(tickets);
    const moved = cashMovementTotals(movements);
    const carriedCents = openingAfter(base);
    // A reopened close keeps the float it was given, unless the close says otherwise again.
    const openingCents = reopened ? reopened.openingCents : carriedCents;
    return {
      totals,
      openingCents,
      carriedCents,
      movements: moved,
      expectedCents: expectedCashCents(openingCents, totals.cashCents, moved),
      lastClose: base ? { number: base.number, createdAt: base.createdAt.toISOString() } : null,
      reopened: reopened
        ? {
            id: reopened._id.toHexString(),
            number: reopened.number,
            createdAt: reopened.createdAt.toISOString(),
            reopenedAt: reopened.reopenedAt!.toISOString(),
          }
        : null,
    };
  });

  /** The cash movements still open (oldest first), or those a close took in with `close`. */
  app.get(
    '/cash-movements',
    {
      schema: {
        querystring: z.object({ close: z.coerce.number().int().positive().optional() }),
        response: { 200: z.array(CashMovementSchema) },
      },
    },
    async (request) => {
      const { close } = request.query;
      const docs =
        close === undefined
          ? await openMovements()
          : await c.cashMovements.find({ cashClose: close }).sort({ createdAt: 1 }).toArray();
      return docs.map(toCashMovement);
    },
  );

  app.post(
    '/cash-movements',
    { schema: { body: CreateCashMovementSchema, response: { 201: CashMovementSchema } } },
    async (request, reply) => {
      const { type, reason, amountCents, note } = request.body;
      const doc: CashMovementDoc = {
        _id: new ObjectId(),
        type,
        reason,
        amountCents,
        note: note ?? '',
        createdAt: new Date(),
      };
      await c.cashMovements.insertOne(doc);
      return reply.status(201).send(toCashMovement(doc));
    },
  );

  /** Only while the till is open: once a close took a movement in, it stays. */
  app.delete(
    '/cash-movements/:id',
    { schema: { params: z.object({ id: ObjectIdString }), response: { 204: z.null() } } },
    async (request, reply) => {
      const _id = new ObjectId(request.params.id);
      const result = await c.cashMovements.deleteOne({
        _id,
        cashClose: { $exists: false },
        fromClose: { $exists: false },
      });
      if (result.deletedCount === 0) {
        const existing = await c.cashMovements.findOne({ _id });
        if (!existing) throw new ApiError(404, 'not_found', 'El movimiento no existe');
        if (existing.fromClose !== undefined && existing.cashClose === undefined) {
          throw new ApiError(
            409,
            'conflict',
            `Es lo que se retiró en el cierre n.º ${existing.fromClose}: ya no está en la caja`,
          );
        }
        throw new ApiError(
          409,
          'conflict',
          `El movimiento está en el cierre de caja n.º ${existing.cashClose}: ya no se puede quitar`,
        );
      }
      return reply.status(204).send(null);
    },
  );

  /**
   * The closes, newest first: `limit` of them, those numbered below `before` for the next page,
   * and only those made between the days `from` and `to` when given.
   */
  app.get(
    '/cash-closes',
    {
      schema: {
        querystring: CashClosesQuerySchema,
        response: { 200: z.array(CashCloseSchema) },
      },
    },
    async (request) => {
      const { limit, before, from, to } = request.query;
      const createdAt = dayRange(from, to);
      const filter: Filter<CashCloseDoc> = {
        ...(before !== undefined && { number: { $lt: before } }),
        ...(createdAt && { createdAt }),
      };
      // By date when a range is given (its index), by number for a page: the same order.
      const docs = await c.cashCloses
        .find(filter)
        .sort(createdAt ? { createdAt: -1 } : { number: -1 })
        .limit(limit)
        .toArray();
      return withVoidedLater(docs);
    },
  );

  app.get(
    '/cash-closes/:id',
    {
      schema: {
        params: z.object({ id: ObjectIdString }),
        response: { 200: CashCloseSchema },
      },
    },
    async (request) => {
      const doc = await c.cashCloses.findOne({ _id: new ObjectId(request.params.id) });
      if (!doc) throw new ApiError(404, 'not_found', 'El cierre de caja no existe');
      return oneWithVoidedLater(doc);
    },
  );

  /**
   * Closes the till: adds up the tickets and cash movements still open (but the tickets in
   * `exclude`, which wait for the next close), compares the cash counted with the float plus the
   * cash taken plus what went in minus what went out, and marks those tickets and movements with
   * the close's number, so how the tickets were paid can no longer change and the movements can no
   * longer be removed. Anything made while the close is being saved stays for the next one. A
   * difference over the threshold needs a note saying why.
   *
   * The cash of the tickets left out is still in the drawer: it is expected in the count, and what
   * stays must cover it, since the next close counts it again with them.
   *
   * With the last close reopened, it is that close that is saved again, under its own number; what
   * it said before is kept as a revision.
   *
   * What the close stores is what it actually marked: a ticket whose payment changed between the
   * reading and the marking, or one another close took first, is added up as it ended. Another
   * close saved after this one started reading is a conflict, since both counted the same drawer.
   */
  app.post(
    '/cash-closes',
    { schema: { body: CreateCashCloseSchema, response: { 201: CashCloseSchema } } },
    async (request, reply) => {
      const { keptCents, countedCents: typedTotal } = request.body;
      const note = request.body.note?.trim() ?? '';
      const counts = countsOf(request.body.counts);
      const excluded = new Set(request.body.exclude ?? []);

      // The last close before reading what is open: if another one is saved after it, both read
      // the same tickets and the same drawer.
      const { base: previous, reopened } = await period();
      const [open, movements] = await Promise.all([openTickets(), openMovements()]);
      const left = open.filter((ticket) => excluded.has(ticket._id.toHexString()));
      const tickets = open.filter((ticket) => !excluded.has(ticket._id.toHexString()));
      const numbers = (series: boolean) =>
        left
          .filter((ticket) => !!ticket.series === series)
          .map((ticket) => ticket.number)
          .sort((a, b) => a - b);
      const deferred = {
        tickets: numbers(false),
        rectifications: numbers(true),
        cashCents: ticketsCashCents(left),
      };
      const now = new Date();
      let since: Date | null = reopened ? reopened.since : null;
      let carriedCents = openingAfter(previous);
      // The float given, or the one a reopened close had, or what the previous close left.
      const openingOf = (carried: number) =>
        request.body.openingCents ?? reopened?.openingCents ?? carried;
      let openingCents = openingOf(carriedCents);
      const build = (number: number, totals: CashTotals, moved: CashMovementTotals) =>
        closeDoc({
          number,
          since,
          totals,
          movements: moved,
          openingCents,
          carriedCents,
          counts,
          countedCents: typedTotal,
          keptCents,
          note,
          createdAt: now,
          deferred,
        });
      const check = (figures: CloseFigures) => checkFigures(figures, note, deferred.cashCents);

      const read = { totals: ticketTotals(tickets), movements: cashMovementTotals(movements) };
      let doc: CashCloseDoc;
      if (reopened) {
        const built = build(reopened.number, read.totals, read.movements);
        check(built.figures);
        // It keeps its day: the date it was first closed stays, and when it was redone is apart.
        const { _id: _new, createdAt: _now, ...fields } = built.doc;
        const saved = await c.cashCloses.findOneAndUpdate(
          { _id: reopened._id, reopenedAt: reopened.reopenedAt },
          {
            $set: {
              ...fields,
              correctedAt: now,
              ticketsAt: now,
              revision: (reopened.revision ?? 1) + 1,
            },
            $unset: {
              reopenedAt: '',
              reopenReason: '',
              ...(!fields.deferredTickets && {
                deferredTickets: '',
                deferredRectifications: '',
                deferredCents: '',
              }),
              ...(fields.deferredTickets &&
                !fields.deferredRectifications && { deferredRectifications: '' }),
              ...(fields.carriedCents === undefined && { carriedCents: '' }),
            },
            $push: { revisions: revisionOf(reopened) },
          },
          { returnDocument: 'after' },
        );
        if (!saved) throw closedMeanwhile();
        doc = saved;
      } else {
        doc = await insertNumbered(
          c.cashCloses,
          (last) => {
            if ((last?.number ?? 0) !== (previous?.number ?? 0) || last?.reopenedAt) {
              throw closedMeanwhile();
            }
            // The float is what the previous close left (the first one starts from an empty
            // drawer), unless the close gives another.
            since = last?.createdAt ?? null;
            carriedCents = openingAfter(last);
            openingCents = openingOf(carriedCents);
            const { doc, figures } = build((last?.number ?? 0) + 1, read.totals, read.movements);
            check(figures);
            return doc;
          },
          { fields: ['keptCents', 'deferredCents', 'reopenedAt', 'createdAt'] },
        );
      }

      await Promise.all([
        tickets.length &&
          c.tickets.updateMany(
            {
              _id: { $in: tickets.map((ticket) => ticket._id) },
              // Voided between the reading and the marking: left out, and the totals are redone.
              ...TICKET_STATE_FILTERS.open,
            },
            { $set: { cashClose: doc.number } },
          ),
        movements.length &&
          c.cashMovements.updateMany(
            { _id: { $in: movements.map((m) => m._id) }, cashClose: { $exists: false } },
            { $set: { cashClose: doc.number } },
          ),
      ]);

      // The totals of what was marked: a payment changed meanwhile (it can only change while the
      // ticket is open) or a ticket another close took first leave the read ones stale. Tickets
      // voided before now that keep this number (voided in it before it was reopened) do not
      // count; one voided after now counts, and is listed as voided later.
      const [marked, markedMovements] = await Promise.all([
        c.tickets
          .find<TotalsTicketDoc>(countedInClose(doc.number, now), {
            projection: TOTALS_PROJECTION,
          })
          .toArray(),
        c.cashMovements.find({ cashClose: doc.number }).toArray(),
      ]);
      const taken = {
        totals: ticketTotals(marked),
        movements: cashMovementTotals(markedMovements),
      };
      if (JSON.stringify(taken) === JSON.stringify(read)) {
        return reply.status(201).send(await oneWithVoidedLater(doc));
      }
      // Built from the same inputs but the totals: only the figures that follow from them change.
      const {
        _id: _fresh,
        createdAt: _at,
        ...fixed
      } = build(doc.number, taken.totals, taken.movements).doc;
      await c.cashCloses.updateOne({ _id: doc._id }, { $set: fixed });
      return reply.status(201).send(await oneWithVoidedLater({ ...doc, ...fixed }));
    },
  );

  /**
   * Reopens the last close: its tickets and movements are open again, so tickets can be edited,
   * voided or left out, and those sold since join them; closing the till saves it again under its
   * own number. Its voided tickets keep its number: they stay listed in it, and the close counts
   * them out when it adds its tickets up again. The cash it took to the bank is no longer in the drawer: it comes back as a
   * movement out that cannot be removed, so the next count expects only what is there.
   */
  app.post(
    '/cash-closes/:id/reopen',
    {
      schema: {
        params: z.object({ id: ObjectIdString }),
        body: ReopenCashCloseSchema,
        response: { 200: CashCloseSchema },
      },
    },
    async (request) => {
      const _id = new ObjectId(request.params.id);
      const [doc, last] = await Promise.all([c.cashCloses.findOne({ _id }), lastClose()]);
      if (!doc) throw new ApiError(404, 'not_found', 'El cierre de caja no existe');
      if (doc.reopenedAt) throw new ApiError(409, 'conflict', 'Ese cierre ya está reabierto');
      if (last && last.number !== doc.number) {
        throw new ApiError(
          409,
          'conflict',
          `Solo se puede reabrir el último cierre (el n.º ${last.number})`,
        );
      }
      const now = new Date();
      const reopened = await c.cashCloses.findOneAndUpdate(
        { _id, reopenedAt: { $exists: false } },
        { $set: { reopenedAt: now, reopenReason: request.body.reason?.trim() ?? '' } },
        { returnDocument: 'after' },
      );
      if (!reopened) throw new ApiError(409, 'conflict', 'Ese cierre ya está reabierto');
      // A close saved meanwhile read the till before this one was reopened: it stays as it was.
      if (await c.cashCloses.findOne({ number: { $gt: doc.number } }, { projection: { _id: 1 } })) {
        await c.cashCloses.updateOne({ _id }, { $unset: { reopenedAt: '', reopenReason: '' } });
        throw new ApiError(
          409,
          'conflict',
          'Se acaba de hacer otro cierre: vuelve a cargar la caja',
        );
      }

      await Promise.all([
        c.tickets.updateMany(
          { cashClose: doc.number, voidedAt: { $exists: false } },
          { $unset: { cashClose: '' } },
        ),
        c.cashMovements.updateMany({ cashClose: doc.number }, { $unset: { cashClose: '' } }),
      ]);
      if (doc.withdrawnCents > 0) {
        await c.cashMovements.insertOne({
          _id: new ObjectId(),
          type: 'out',
          reason: 'bank_deposit',
          amountCents: doc.withdrawnCents,
          note: `Retirada del cierre n.º ${doc.number}`,
          fromClose: doc.number,
          createdAt: now,
        });
      }
      return oneWithVoidedLater(reopened);
    },
  );

  /**
   * Undoes the reopening of the last close: it is left as it was, with the tickets and movements it
   * had added up, and the withdrawal the reopening added is gone. What was sold since stays open
   * for the next close. A ticket of it voided, or whose payment changed, while it was open is taken
   * as it is now: a voided one stays in it as voided later, and its totals, expected and difference
   * are redone, keeping what it said before as a revision. Refused when its tickets or movements
   * are no longer the same ones (a movement of it removed): then it has to be closed again.
   */
  app.post(
    '/cash-closes/:id/undo-reopen',
    {
      schema: { params: z.object({ id: ObjectIdString }), response: { 200: CashCloseSchema } },
    },
    async (request) => {
      const _id = new ObjectId(request.params.id);
      const doc = await c.cashCloses.findOne({ _id });
      if (!doc) throw new ApiError(404, 'not_found', 'El cierre de caja no existe');
      if (!doc.reopenedAt) throw new ApiError(409, 'conflict', 'Ese cierre no está reabierto');

      // What it took in: what was open when it added its tickets up, but those it left for the
      // next close; its tickets voided later kept its number through the reopening.
      const at = doc.ticketsAt ?? doc.createdAt;
      const deferred = (ticket: TotalsTicketDoc) =>
        (ticket.series ? doc.deferredRectifications : doc.deferredTickets)?.includes(
          ticket.number,
        ) ?? false;
      const [open, voidedLater, voidedMeanwhile, movements] = await Promise.all([
        c.tickets
          .find<TotalsTicketDoc>(
            { ...TICKET_STATE_FILTERS.open, createdAt: { $lte: at } },
            { projection: TOTALS_PROJECTION },
          )
          .toArray(),
        c.tickets
          .find<TotalsTicketDoc>(countedInClose(doc.number, at), { projection: TOTALS_PROJECTION })
          .toArray(),
        // Voided while it was reopened: it had them, so they go back to it as voided later.
        c.tickets
          .find<TotalsTicketDoc>(
            {
              cashClose: { $exists: false },
              voidedAt: { $gte: doc.reopenedAt },
              createdAt: { $lte: at },
            },
            { projection: TOTALS_PROJECTION },
          )
          .toArray(),
        c.cashMovements.find({ cashClose: { $exists: false }, createdAt: { $lte: at } }).toArray(),
      ]);
      const tickets = open.filter((ticket) => !deferred(ticket));
      const voided = voidedMeanwhile.filter((ticket) => !deferred(ticket));
      const totals = ticketTotals([...tickets, ...voidedLater, ...voided]);
      const moved = cashMovementTotals(movements);
      const stored = doc.movements ?? { count: 0, inCents: 0, outCents: 0 };
      // The same tickets and movements; a ticket of it voided, or whose payment or voucher changed,
      // while it was open is taken as it is now, and the figures that follow from it are redone.
      const sameSet =
        totals.tickets === doc.totals.tickets &&
        moved.count === stored.count &&
        moved.inCents === stored.inCents &&
        moved.outCents === stored.outCents;
      if (!sameSet) {
        throw new ApiError(
          409,
          'conflict',
          'Sus tickets o movimientos han cambiado desde que se reabrió: vuelve a cerrarlo',
        );
      }
      const sameTotals = JSON.stringify(totalsDoc(totals)) === JSON.stringify(doc.totals);

      const redone = sameTotals
        ? null
        : closeDoc({
            number: doc.number,
            since: doc.since,
            totals,
            movements: stored,
            openingCents: doc.openingCents,
            carriedCents: doc.carriedCents ?? doc.openingCents,
            counts: doc.counts,
            countedCents: doc.counts.length ? undefined : doc.countedCents,
            keptCents: doc.keptCents,
            note: doc.note,
            createdAt: doc.createdAt,
            ...(doc.deferredCents !== undefined && {
              deferred: {
                tickets: doc.deferredTickets ?? [],
                rectifications: doc.deferredRectifications,
                cashCents: doc.deferredCents,
              },
            }),
          }).doc;
      const now = new Date();
      const restored = await c.cashCloses.findOneAndUpdate(
        { _id, reopenedAt: doc.reopenedAt },
        redone
          ? {
              $set: {
                totals: redone.totals,
                expectedCents: redone.expectedCents,
                differenceCents: redone.differenceCents,
                correctedAt: now,
                revision: (doc.revision ?? 1) + 1,
              },
              $unset: { reopenedAt: '', reopenReason: '' },
              $push: { revisions: revisionOf(doc) },
            }
          : { $unset: { reopenedAt: '', reopenReason: '' } },
        { returnDocument: 'after' },
      );
      if (!restored) throw closedMeanwhile();
      await Promise.all([
        tickets.length &&
          c.tickets.updateMany(
            { _id: { $in: tickets.map((ticket) => ticket._id) }, ...TICKET_STATE_FILTERS.open },
            { $set: { cashClose: doc.number } },
          ),
        voided.length &&
          c.tickets.updateMany(
            {
              _id: { $in: voided.map((ticket) => ticket._id) },
              cashClose: { $exists: false },
              voidedAt: { $exists: true },
            },
            { $set: { cashClose: doc.number } },
          ),
        movements.length &&
          c.cashMovements.updateMany(
            { _id: { $in: movements.map((m) => m._id) }, cashClose: { $exists: false } },
            { $set: { cashClose: doc.number } },
          ),
        c.cashMovements.deleteMany({
          fromClose: doc.number,
          cashClose: { $exists: false },
          createdAt: doc.reopenedAt,
        }),
      ]);
      return oneWithVoidedLater(restored);
    },
  );

  /**
   * Corrects the count of the last close without reopening it: the notes and coins (or the total),
   * what stays, the note and the float it started from, with the rules of closing. Its tickets,
   * movements, totals, number and date stay; what follows from the count and the float (expected,
   * counted, difference, kept, to the bank) is redone, what it said
   * before is kept as a revision, and the next period starts from the new float. Two corrections at
   * once, or a close made meanwhile, are a conflict.
   */
  app.post(
    '/cash-closes/:id/recount',
    {
      schema: {
        params: z.object({ id: ObjectIdString }),
        body: RecountCashCloseSchema,
        response: { 200: CashCloseSchema },
      },
    },
    async (request) => {
      const _id = new ObjectId(request.params.id);
      const [doc, last] = await Promise.all([c.cashCloses.findOne({ _id }), lastClose()]);
      if (!doc) throw new ApiError(404, 'not_found', 'El cierre de caja no existe');
      if (doc.reopenedAt) {
        throw new ApiError(
          409,
          'conflict',
          'Ese cierre está reabierto: ciérralo de nuevo con el arqueo bueno',
        );
      }
      if (last && last.number !== doc.number) {
        throw new ApiError(
          409,
          'conflict',
          `Solo se puede corregir el arqueo del último cierre (el n.º ${last.number})`,
        );
      }

      const { keptCents } = request.body;
      const note = request.body.note?.trim() ?? '';
      const deferredCents = doc.deferredCents ?? 0;
      // What the previous close left does not change; the float it started from may be corrected.
      const carriedCents = doc.carriedCents ?? doc.openingCents;
      // Built again from what it took in: only the figures that follow from the count change.
      const { doc: built, figures } = closeDoc({
        number: doc.number,
        since: doc.since,
        totals: totalsOut(doc.totals),
        movements: doc.movements,
        openingCents: request.body.openingCents ?? doc.openingCents,
        carriedCents,
        counts: countsOf(request.body.counts),
        countedCents: request.body.countedCents,
        keptCents,
        note,
        createdAt: doc.createdAt,
        ...((doc.deferredTickets?.length || doc.deferredRectifications?.length) && {
          deferred: {
            tickets: doc.deferredTickets ?? [],
            rectifications: doc.deferredRectifications,
            cashCents: deferredCents,
          },
        }),
      });
      checkFigures(figures, note, deferredCents);

      const now = new Date();
      const revision = doc.revision ?? 1;
      const sameVersion: Filter<CashCloseDoc> = {
        _id,
        reopenedAt: { $exists: false },
        revision: doc.revision ?? { $exists: false },
      };
      const counted = (from: CashCloseDoc) => ({
        openingCents: from.openingCents,
        expectedCents: from.expectedCents,
        counts: from.counts,
        countedCents: from.countedCents,
        differenceCents: from.differenceCents,
        keptCents: from.keptCents,
        withdrawnCents: from.withdrawnCents,
        note: from.note,
      });
      const saved = await c.cashCloses.findOneAndUpdate(
        sameVersion,
        {
          $set: {
            ...counted(built),
            ...(built.carriedCents !== undefined && { carriedCents: built.carriedCents }),
            correctedAt: now,
            revision: revision + 1,
          },
          ...(built.carriedCents === undefined &&
            doc.carriedCents !== undefined && { $unset: { carriedCents: '' } }),
          $push: { revisions: revisionOf(doc, { at: now, reason: request.body.reason ?? '' }) },
        },
        { returnDocument: 'after' },
      );
      if (!saved) {
        throw new ApiError(409, 'conflict', 'El cierre acaba de cambiar: vuelve a cargar la caja');
      }
      // A close saved meanwhile started from the float this one had: the correction is undone.
      if (await c.cashCloses.findOne({ number: { $gt: doc.number } }, { projection: { _id: 1 } })) {
        await c.cashCloses.updateOne(
          { _id, revision: revision + 1 },
          {
            $set: {
              ...counted(doc),
              ...(doc.carriedCents !== undefined && { carriedCents: doc.carriedCents }),
              ...(doc.correctedAt && { correctedAt: doc.correctedAt }),
              ...(doc.revision !== undefined && { revision: doc.revision }),
            },
            $unset: {
              ...(doc.carriedCents === undefined && { carriedCents: '' }),
              ...(!doc.correctedAt && { correctedAt: '' }),
              ...(doc.revision === undefined && { revision: '' }),
            },
            $pop: { revisions: 1 },
          },
        );
        throw new ApiError(
          409,
          'conflict',
          'Se acaba de hacer otro cierre: vuelve a cargar la caja',
        );
      }
      return oneWithVoidedLater(saved);
    },
  );
};
