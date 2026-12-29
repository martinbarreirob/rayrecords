import {
  AppointmentChargeSchema,
  AppointmentSchema,
  AppointmentSettingsPatchSchema,
  AppointmentSettingsStateSchema,
  AppointmentStatusChangeSchema,
  AppointmentsQuerySchema,
  BOOKING_SLUG_MAX,
  BookingPageSchema,
  CloseDaysSchema,
  ClosedDaysSchema,
  CreateAppointmentSchema,
  DEFAULT_STAFF_ID,
  LIVE_APPOINTMENT_STATUSES,
  MAX_APPOINTMENT_MINUTES,
  ObjectIdString,
  TEAM_SECTION,
  UpdateAppointmentSchema,
  bookingSlugProblem,
  isAhead,
  isToCome,
  phoneKey,
  setDays,
  type Appointment,
  type AppointmentService,
  type AppointmentSettings,
  type AppointmentStaff,
} from '@rayrecords/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import type { AppointmentDoc } from '../../db/documents';
import { ApiError } from '../../http/errors';
import { isDuplicateKey } from '../../http/mongo';
import { hasSection, serviceForbidden } from '../auth/access';
import {
  assertChargeable,
  assertRange,
  changeStatus,
  changedMeanwhile,
  loadAgenda,
  loadSettings,
  newToken,
  nowThere,
  saveSettings,
  takeTime,
  toAppointment,
} from './agenda';
import type { ClientEvent } from './mails';
import { KEPT_SLUGS, isDemo, mailPageOf, pageOf, toPage } from './pages';

const IdParams = z.object({ id: ObjectIdString });

const serviceFields = (service: AppointmentService) => ({
  serviceId: service.id,
  serviceName: service.name,
  ...(service.priceCents !== null && { priceCents: service.priceCents }),
});

/** The agenda of the signed-in business, its settings and its public page. */
export const appointmentsRoutes: FastifyPluginAsyncZod = async (app) => {
  const c = app.data;
  const shared = app.db.collections;

  async function find(id: string): Promise<AppointmentDoc> {
    const doc = await c.appointments.findOne({ _id: new ObjectId(id) });
    if (!doc) throw new ApiError(404, 'not_found', 'No existe esa cita');
    return doc;
  }

  function serviceOf(settings: AppointmentSettings, id: string): AppointmentService {
    const service = settings.services.find((s) => s.id === id);
    if (!service) throw new ApiError(400, 'unknown_service', 'No existe ese servicio');
    return service;
  }

  /** Who an appointment is with: in a team, somebody in it. */
  function staffFields(people: readonly AppointmentStaff[], id: string | undefined) {
    if (people.length === 0) return { staffId: DEFAULT_STAFF_ID };
    const person = people.find((p) => p.id === id);
    if (!person) throw new ApiError(400, 'unknown_staff', 'Elige con quién es la cita');
    return { staffId: person.id, staffName: person.name };
  }

  /** Nobody leaves the team with appointments to come: they would be in the agenda of no one. */
  async function assertFree(gone: readonly AppointmentStaff[]): Promise<void> {
    if (gone.length === 0) return;
    const now = nowThere();
    const docs = await c.appointments
      .find({
        staffId: { $in: gone.map((p) => p.id) },
        date: { $gte: now.date },
        kind: 'appointment',
        status: { $in: [...LIVE_APPOINTMENT_STATUSES] },
      })
      .toArray();
    const ahead = docs.filter((doc) => isAhead(doc, now));
    if (ahead.length === 0) return;
    const { name } = gone.find((p) => p.id === ahead[0]!.staffId)!;
    const count = ahead.length === 1 ? 'una cita' : `${ahead.length} citas`;
    throw new ApiError(
      409,
      'staff_busy',
      `${name} tiene ${count} por venir: dáselas a otra persona o cancélalas antes de borrar`,
    );
  }

  /**
   * Tells the clients of one request, those with an email and an appointment still to come. What
   * the emails say of the business is read once, when the first is needed.
   */
  function notifier(request: FastifyRequest) {
    const user = request.userDoc!;
    const load = async () => ({
      page: await mailPageOf(shared, user),
      // The email is written after the request ends: the real collections, not the scope.
      data: await app.db.forUser(user.dataPrefix),
    });
    let business: ReturnType<typeof load> | undefined;
    return async (event: ClientEvent, doc: AppointmentDoc) => {
      if (!doc.email || !isToCome(doc, nowThere())) return;
      const { page, data } = await (business ??= load());
      app.appointmentMails.toClient(event, doc, page, data);
    };
  }

  // --- Settings --------------------------------------------------------------------------------

  app.get(
    '/appointments/settings',
    { schema: { response: { 200: AppointmentSettingsStateSchema } } },
    async () => loadSettings(c),
  );

  /** Changes only the parts sent, each of the screen it belongs to. */
  app.patch(
    '/appointments/settings',
    {
      schema: {
        body: AppointmentSettingsPatchSchema,
        response: { 200: AppointmentSettingsStateSchema },
      },
    },
    async (request) => {
      const { version, ...patch } = request.body;
      const allowed =
        (!patch.services || hasSection(request.user, 'appointments.services')) &&
        (!patch.staff || hasSection(request.user, TEAM_SECTION)) &&
        (!(patch.week || patch.exceptions) || hasSection(request.user, 'appointments.agenda')) &&
        (!patch.rules || hasSection(request.user, 'appointments.page'));
      if (!allowed) throw serviceForbidden();
      const { staff } = patch;
      if (staff) {
        const before = (await loadSettings(c)).staff;
        await assertFree(before.filter((p) => !staff.some((other) => other.id === p.id)));
      }
      return saveSettings(c, () => patch, version);
    },
  );

  /**
   * Closes days and, if asked, cancels what was still to come on them, telling each client. The days
   * close first, so nobody books them meanwhile; an appointment that changes in between stays.
   */
  app.post(
    '/appointments/close-days',
    { schema: { body: CloseDaysSchema, response: { 200: ClosedDaysSchema } } },
    async (request) => {
      const { from, to, label = '', cancel } = request.body;
      const settings = await saveSettings(c, ({ exceptions }) => ({
        exceptions: setDays(exceptions, { from, to, label }),
      }));
      if (!cancel) return { settings, cancelled: [] };
      const docs = await c.appointments
        .find({
          date: { $gte: from, $lte: to },
          kind: 'appointment',
          status: { $in: [...LIVE_APPOINTMENT_STATUSES] },
        })
        .sort({ date: 1, time: 1 })
        .toArray();
      const tell = notifier(request);
      const now = nowThere();
      const cancelled: Appointment[] = [];
      for (const doc of docs.filter((d) => isAhead(d, now))) {
        try {
          const saved = await changeStatus(c, doc, 'cancelled');
          await tell('cancelled', saved);
          cancelled.push(toAppointment(saved));
        } catch (error) {
          if (!(error instanceof ApiError && error.code === 'changed')) throw error;
        }
      }
      return { settings, cancelled };
    },
  );

  // --- The public page ---------------------------------------------------------------------------

  app.get(
    '/appointments/page',
    { schema: { response: { 200: BookingPageSchema } } },
    async (request) => pageOf(shared, request.user!.id),
  );

  /** Whether an address can be chosen: well formed ones only, the form checks the rest itself. */
  app.get(
    '/appointments/page/free',
    {
      schema: {
        querystring: z.object({ slug: z.string().min(1).max(BOOKING_SLUG_MAX) }),
        response: { 200: z.object({ free: z.boolean() }) },
      },
    },
    async (request) => {
      const { slug } = request.query;
      const { id, username } = request.user!;
      const taken = await shared.bookingPages.countDocuments(
        { slugs: slug, userId: { $ne: new ObjectId(id) } },
        { limit: 1 },
      );
      return { free: taken === 0 && bookingSlugProblem(slug, username) === null };
    },
  );

  app.put(
    '/appointments/page',
    { schema: { body: BookingPageSchema, response: { 200: BookingPageSchema } } },
    async (request) => {
      const user = request.user!;
      if (isDemo(request.userDoc!)) {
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
      const { settings, people, team } = await loadAgenda(c, request.user);
      const base = {
        _id: new ObjectId(),
        ...staffFields(people, body.staffId),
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
        const service = serviceOf(settings, body.serviceId);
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
      const options = { team, force: body.force ?? false };
      await takeTime(c, doc, options, (holds) =>
        c.appointments.insertOne({ ...doc, ...(holds && { holds }) }),
      );
      await notifier(request)('confirmed', doc);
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
      const {
        force = false,
        serviceId,
        staffId,
        phone,
        email,
        notes,
        name,
        ...when
      } = request.body;
      const { settings, people, team } = await loadAgenda(c, request.user);
      const moves = team && staffId !== undefined && staffId !== doc.staffId;
      const isBlock = doc.kind === 'block';
      const at = {
        staffId: doc.staffId,
        ...(moves && staffFields(people, staffId)),
        date: when.date ?? doc.date,
        time: when.time ?? doc.time,
        minutes: when.minutes ?? doc.minutes,
      };
      if (!isBlock && at.minutes > MAX_APPOINTMENT_MINUTES) {
        throw new ApiError(400, 'too_long', 'Una cita dura como mucho 8 horas');
      }
      const service =
        !isBlock && serviceId !== undefined && serviceId !== doc.serviceId
          ? serviceOf(settings, serviceId)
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
      const sameTime =
        !moves && at.date === doc.date && at.time === doc.time && at.minutes === doc.minutes;
      const options = { team, force, exclude: doc._id };
      const saved = sameTime
        ? await write(null)
        : await takeTime(c, at, options, (holds) => write({ holds }));
      if (!saved) throw changedMeanwhile();
      if (saved.kind === 'appointment' && (saved.date !== doc.date || saved.time !== doc.time)) {
        await notifier(request)('moved', saved);
      }
      return toAppointment(saved);
    },
  );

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
      // Only one that comes back takes its time again.
      const team = doc.status === 'cancelled' && (await loadAgenda(c, request.user)).team;
      const saved = await changeStatus(c, doc, status, { team });
      const tell = notifier(request);
      if (status === 'cancelled') await tell('cancelled', saved);
      else if (status === 'confirmed' && ['pending', 'cancelled'].includes(doc.status)) {
        await tell('confirmed', saved);
      }
      return toAppointment(saved);
    },
  );

  /** What the till needs to charge it: what it is in the stock, and its price. */
  app.get(
    '/appointments/:id/charge',
    { schema: { params: IdParams, response: { 200: AppointmentChargeSchema } } },
    async (request) => {
      const doc = await find(request.params.id);
      assertChargeable(doc);
      const { services } = await loadSettings(c);
      const productId = services.find((s) => s.id === doc.serviceId)?.productId;
      if (!productId) {
        throw new ApiError(
          409,
          'no_product',
          'Ese servicio no dice qué es en la caja: elígelo en Citas / Servicios',
        );
      }
      return {
        id: doc._id.toHexString(),
        name: doc.name,
        serviceName: doc.serviceName ?? '',
        priceCents: doc.priceCents ?? null,
        productId,
      };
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
