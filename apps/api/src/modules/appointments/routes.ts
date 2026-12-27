import { randomBytes } from 'node:crypto';
import {
  AppointmentSchema,
  AppointmentSettingsSchema,
  AppointmentStatusChangeSchema,
  AppointmentsQuerySchema,
  BookingPageSchema,
  CreateAppointmentSchema,
  DEFAULT_STAFF_ID,
  DEFAULT_TIME_ZONE,
  MAX_APPOINTMENT_MINUTES,
  MAX_RANGE_DAYS,
  ObjectIdString,
  UpdateAppointmentSchema,
  addDays,
  bookingSlugProblem,
  instantIn,
  phoneKey,
  scheduleProblems,
  toMinutes,
  type AppointmentService,
} from '@rayrecords/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import type { AppointmentDoc } from '../../db/documents';
import { ApiError } from '../../http/errors';
import { isDuplicateKey } from '../../http/mongo';
import { loadSettings, takeTime, toAppointment } from './agenda';
import type { ClientEvent } from './mails';
import { DEMO_DATA_PREFIX, KEPT_SLUGS, pageOf, toPage } from './pages';

const IdParams = z.object({ id: ObjectIdString });

export const newToken = () => randomBytes(32).toString('base64url');

export function assertRange(from: string, to: string): void {
  if (to < from || to > addDays(from, MAX_RANGE_DAYS)) {
    throw new ApiError(400, 'bad_range', `Pide como mucho ${MAX_RANGE_DAYS} días`);
  }
}

const serviceFields = (service: AppointmentService) => ({
  serviceId: service.id,
  serviceName: service.name,
  ...(service.priceCents !== null && { priceCents: service.priceCents }),
});

const isAhead = (doc: Pick<AppointmentDoc, 'date' | 'time'>) =>
  instantIn(doc.date, toMinutes(doc.time), DEFAULT_TIME_ZONE) > new Date();

/** The agenda of the signed-in business, its settings and its public page. */
export const appointmentsRoutes: FastifyPluginAsyncZod = async (app) => {
  const c = app.data;
  const shared = app.db.collections;

  async function find(id: string): Promise<AppointmentDoc> {
    const doc = await c.appointments.findOne({ _id: new ObjectId(id) });
    if (!doc) throw new ApiError(404, 'not_found', 'No existe esa cita');
    return doc;
  }

  async function serviceOf(id: string): Promise<AppointmentService> {
    const service = (await loadSettings(c)).services.find((s) => s.id === id);
    if (!service) throw new ApiError(400, 'unknown_service', 'No existe ese servicio');
    return service;
  }

  /** Tells the client, if they left an email and the appointment is still to come. */
  async function tell(event: ClientEvent, doc: AppointmentDoc, request: FastifyRequest) {
    if (!doc.email || doc.kind === 'block' || !isAhead(doc)) return;
    const user = request.user!;
    if (user.dataPrefix === DEMO_DATA_PREFIX) return;
    const { slug, ...page } = await pageOf(shared, user.id);
    // The email is written after the request ends: it takes the real collections, not the scope.
    const data = await app.db.forUser(user.dataPrefix);
    app.appointmentMails.toClient(event, doc, { ...page, ...(slug && { slugs: [slug] }) }, data);
  }

  // --- Settings --------------------------------------------------------------------------------

  app.get(
    '/appointments/settings',
    { schema: { response: { 200: AppointmentSettingsSchema } } },
    async () => loadSettings(c),
  );

  app.put(
    '/appointments/settings',
    { schema: { body: AppointmentSettingsSchema, response: { 200: AppointmentSettingsSchema } } },
    async (request) => {
      const problems = scheduleProblems(request.body);
      if (problems.length > 0) {
        throw new ApiError(400, 'settings_invalid', 'Hay datos que no encajan', problems);
      }
      await c.appointmentSettings.replaceOne(
        { _id: 'settings' },
        { ...request.body, updatedAt: new Date() },
        { upsert: true },
      );
      return request.body;
    },
  );

  // --- The public page ---------------------------------------------------------------------------

  app.get(
    '/appointments/page',
    { schema: { response: { 200: BookingPageSchema } } },
    async (request) => pageOf(shared, request.user!.id),
  );

  app.put(
    '/appointments/page',
    { schema: { body: BookingPageSchema, response: { 200: BookingPageSchema } } },
    async (request) => {
      const user = request.user!;
      if (user.dataPrefix === DEMO_DATA_PREFIX) {
        throw new ApiError(
          403,
          'demo_locked',
          'En la cuenta de demostración la página pública no se puede cambiar',
        );
      }
      const { slug, ...fields } = request.body;
      const userId = new ObjectId(user.id);
      const current = await shared.bookingPages.findOne({ userId });
      const problem = slug
        ? bookingSlugProblem(slug, user.username)
        : fields.enabled || current?.slugs
          ? 'Elige una dirección'
          : null;
      const details = [
        ...(problem ? [{ path: 'slug', message: problem }] : []),
        ...(fields.enabled && !fields.name
          ? [{ path: 'name', message: 'Escribe el nombre del negocio' }]
          : []),
      ];
      if (details.length > 0) {
        throw new ApiError(400, 'page_invalid', 'Revisa la página', details);
      }
      const slugs = slug
        ? [slug, ...(current?.slugs ?? []).filter((s) => s !== slug)].slice(0, KEPT_SLUGS)
        : undefined;
      const now = new Date();
      try {
        const doc = await shared.bookingPages.findOneAndUpdate(
          { userId },
          {
            $set: { ...fields, ...(slugs && { slugs }), updatedAt: now },
            $setOnInsert: { createdAt: now },
          },
          { upsert: true, returnDocument: 'after' },
        );
        return toPage(doc!);
      } catch (error) {
        if (!isDuplicateKey(error, 'slugs_unique')) throw error;
        throw new ApiError(409, 'slug_taken', 'Esa dirección ya la usa otro negocio');
      }
    },
  );

  // --- The agenda --------------------------------------------------------------------------------

  app.get(
    '/appointments',
    {
      schema: {
        querystring: AppointmentsQuerySchema,
        response: { 200: z.array(AppointmentSchema) },
      },
    },
    async (request) => {
      const { from, to } = request.query;
      assertRange(from, to);
      const docs = await c.appointments
        .find({ date: { $gte: from, $lte: to } })
        .sort({ date: 1, time: 1, _id: 1 })
        .toArray();
      return docs.map(toAppointment);
    },
  );

  app.post(
    '/appointments',
    { schema: { body: CreateAppointmentSchema, response: { 201: AppointmentSchema } } },
    async (request, reply) => {
      const body = request.body;
      const now = new Date();
      const base = {
        _id: new ObjectId(),
        staffId: DEFAULT_STAFF_ID,
        date: body.date,
        time: body.time,
        status: 'confirmed' as const,
        source: 'manual' as const,
        createdAt: now,
        updatedAt: now,
      };
      let doc: AppointmentDoc;
      if (body.kind === 'block') {
        doc = { ...base, kind: 'block', minutes: body.minutes, name: body.name ?? '' };
      } else {
        const service = await serviceOf(body.serviceId);
        doc = {
          ...base,
          kind: 'appointment',
          minutes: body.minutes ?? service.minutes,
          ...serviceFields(service),
          name: body.name,
          ...(body.phone && { phone: body.phone, phoneKey: phoneKey(body.phone) }),
          ...(body.email && { email: body.email }),
          ...(body.notes && { notes: body.notes }),
          token: newToken(),
        };
      }
      await takeTime(c, doc, { force: body.force ?? false }, (holds) =>
        c.appointments.insertOne({ ...doc, ...(holds && { holds }) }),
      );
      await tell('confirmed', doc, request);
      return reply.status(201).send(toAppointment(doc));
    },
  );

  app.patch(
    '/appointments/:id',
    {
      schema: {
        params: IdParams,
        body: UpdateAppointmentSchema,
        response: { 200: AppointmentSchema },
      },
    },
    async (request) => {
      const doc = await find(request.params.id);
      if (doc.status === 'cancelled') {
        throw new ApiError(409, 'cancelled', 'La cita está cancelada: recupérala primero');
      }
      const { force = false, serviceId, phone, email, notes, name, ...when } = request.body;
      const isBlock = doc.kind === 'block';
      const at = {
        date: when.date ?? doc.date,
        time: when.time ?? doc.time,
        minutes: when.minutes ?? doc.minutes,
      };
      if (!isBlock && at.minutes > MAX_APPOINTMENT_MINUTES) {
        throw new ApiError(400, 'too_long', 'Una cita dura como mucho 8 horas');
      }
      const service =
        !isBlock && serviceId !== undefined && serviceId !== doc.serviceId
          ? await serviceOf(serviceId)
          : null;
      const set: Partial<AppointmentDoc> = {
        ...at,
        ...(name !== undefined && { name }),
        ...(service && serviceFields(service)),
        updatedAt: new Date(),
      };
      const unset: Record<string, ''> = {};
      if (service?.priceCents === null) unset.priceCents = '';
      if (!isBlock) {
        if (phone) Object.assign(set, { phone, phoneKey: phoneKey(phone) });
        else if (phone === null) Object.assign(unset, { phone: '', phoneKey: '' });
        if (email) set.email = email;
        else if (email === null) unset.email = '';
        if (notes) set.notes = notes;
        else if (notes !== undefined) unset.notes = '';
      }
      const write = (time: { holds?: string[] | undefined } | null) =>
        c.appointments.findOneAndUpdate(
          // Cancelled or moved by someone else meanwhile: nothing is written.
          { _id: doc._id, status: doc.status, updatedAt: doc.updatedAt },
          {
            $set: { ...set, ...(time?.holds && { holds: time.holds }) },
            $unset: { ...unset, ...(time && !time.holds && { holds: '' }) },
          },
          { returnDocument: 'after' },
        );
      const sameTime = at.date === doc.date && at.time === doc.time && at.minutes === doc.minutes;
      const saved = sameTime
        ? await write(null)
        : await takeTime(c, at, { force, exclude: doc._id }, (holds) => write({ holds }));
      if (!saved) throw changedMeanwhile();
      if (saved.date !== doc.date || saved.time !== doc.time) await tell('moved', saved, request);
      return toAppointment(saved);
    },
  );

  /** Any status to any other: bringing back a cancelled one takes its time again, if still free. */
  app.post(
    '/appointments/:id/status',
    {
      schema: {
        params: IdParams,
        body: AppointmentStatusChangeSchema,
        response: { 200: AppointmentSchema },
      },
    },
    async (request) => {
      const { status } = request.body;
      const doc = await find(request.params.id);
      if (doc.kind === 'block') {
        throw new ApiError(400, 'is_block', 'Un bloqueo no tiene estados: bórralo');
      }
      if (doc.status === status) return toAppointment(doc);
      const write = (time: { holds?: string[] | undefined } | null) =>
        c.appointments.findOneAndUpdate(
          { _id: doc._id, status: doc.status, updatedAt: doc.updatedAt },
          {
            $set: {
              status,
              updatedAt: new Date(),
              ...(status === 'cancelled' && { cancelledBy: 'business' as const }),
              ...(time?.holds && { holds: time.holds }),
            },
            $unset: {
              ...(status === 'cancelled' ? { holds: '' } : { cancelledBy: '' }),
            },
          },
          { returnDocument: 'after' },
        );
      const saved =
        doc.status === 'cancelled'
          ? await takeTime(c, doc, { exclude: doc._id }, (holds) => write({ holds }))
          : await write(null);
      if (!saved) throw changedMeanwhile();
      if (status === 'cancelled') await tell('cancelled', saved, request);
      else if (status === 'confirmed' && ['pending', 'cancelled'].includes(doc.status)) {
        await tell('confirmed', saved, request);
      }
      return toAppointment(saved);
    },
  );

  /** Only blocks: an appointment is cancelled, so its history stays. */
  app.delete('/appointments/:id', { schema: { params: IdParams } }, async (request, reply) => {
    const doc = await find(request.params.id);
    if (doc.kind !== 'block') {
      throw new ApiError(409, 'cannot_delete', 'Una cita no se borra: cancélala');
    }
    await c.appointments.deleteOne({ _id: doc._id });
    return reply.status(204).send();
  });
};

export const changedMeanwhile = () =>
  new ApiError(409, 'changed', 'La cita ha cambiado mientras tanto: vuelve a abrirla');
