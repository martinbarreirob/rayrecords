import {
  BookingPrivacySchema,
  DEFAULT_STAFF_ID,
  FreeDaySchema,
  FreeTimesQuerySchema,
  LIVE_APPOINTMENT_STATUSES,
  PublicAppointmentSchema,
  PublicBookingPageSchema,
  PublicBookingResultSchema,
  PublicBookingSchema,
  addDays,
  bookingWindow,
  cancelDeadline,
  freeTimes,
  isAhead,
  openingHours,
  phoneKey,
  type AppointmentRules,
  type AppointmentService,
  type AppointmentSettings,
  type FreeDay,
  type PublicAppointment,
} from '@rayrecords/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import type { Collections } from '../../db/client';
import type { AppointmentDoc, BookingPageDoc } from '../../db/documents';
import { ApiError } from '../../http/errors';
import { toBusiness } from '../business/routes';
import {
  assertRange,
  busyByDay,
  changeStatus,
  loadSettings,
  newToken,
  nowThere,
  takeTime,
} from './agenda';
import { calendarFile } from './calendar-file';
import { openPage } from './pages';

const SlugParams = z.object({ slug: z.string().max(80) });
const TokenParams = SlugParams.extend({ token: z.string().regex(/^[\w-]{43}$/) });

/** Per address: reading while choosing a time, and booking or cancelling. */
const READ_LIMIT = { max: 120, timeWindow: '1 minute' };
const WRITE_LIMIT = { max: 10, timeWindow: '15 minutes' };
const read = { public: true, rateLimit: READ_LIMIT };
const write = { public: true, rateLimit: WRITE_LIMIT };

/** How far ahead the page looks for the first free time of each service. */
const NEXT_DAYS = 31;

function toPublicAppointment(
  doc: AppointmentDoc,
  page: BookingPageDoc,
  rules: AppointmentRules,
): PublicAppointment {
  const until = cancelDeadline(doc, rules.cancelNoticeMinutes);
  return {
    businessName: page.name,
    address: page.address,
    phone: page.phone,
    date: doc.date,
    time: doc.time,
    minutes: doc.minutes,
    serviceName: doc.serviceName ?? '',
    ...(doc.priceCents !== undefined && { priceCents: doc.priceCents }),
    name: doc.name,
    status: doc.status,
    cancelUntil: until.toISOString(),
    canCancel: LIVE_APPOINTMENT_STATUSES.includes(doc.status) && new Date() <= until,
  };
}

/**
 * The public booking pages (`/:slug`), without a session. They work on the data of the business the
 * address belongs to (`openPage`) and only ever answer free times, or the one appointment whose
 * private link was given: never who else has booked.
 */
export const bookRoutes: FastifyPluginAsyncZod = async (app) => {
  const onlineService = (settings: AppointmentSettings, id: string) => {
    const service = settings.services.find((s) => s.id === id && s.online);
    if (!service) throw new ApiError(404, 'unknown_service', 'Ese servicio ya no se ofrece');
    return service;
  };

  /**
   * The page at an address with the settings behind it. Until the business says when it works there
   * are no hours to offer, only the suggested ones.
   */
  async function open(slug: string) {
    const found = await openPage(app.db, slug);
    const settings = await loadSettings(found.data);
    return { ...found, settings, accepting: found.page.enabled && settings.scheduled };
  }

  /** The services as a client sees them, each with its first free time. */
  async function withNext(
    data: Collections,
    settings: AppointmentSettings,
    services: readonly AppointmentService[],
  ) {
    const now = new Date();
    const { from, to } = bookingWindow(settings, now);
    const last = [to, addDays(from, NEXT_DAYS)].sort()[0]!;
    const busy = services.length > 0 ? await busyByDay(data, from, last) : new Map();
    const nextFor = (minutes: number) => {
      for (let date = from; date <= last; date = addDays(date, 1)) {
        const [time] = freeTimes({ settings, date, minutes, busy: busy.get(date) ?? [], now });
        if (time) return { date, time };
      }
      return null;
    };
    // Services share few lengths, and those of the same length share their first free time.
    const next = new Map([...new Set(services.map((s) => s.minutes))].map((m) => [m, nextFor(m)]));
    return services.map(({ online, color, productId, ...service }) => ({
      ...service,
      next: next.get(service.minutes)!,
    }));
  }

  async function findByToken(data: Collections, token: string): Promise<AppointmentDoc> {
    const doc = await data.appointments.findOne({ token });
    if (!doc) throw new ApiError(404, 'not_found', 'No existe esa cita');
    return doc;
  }

  app.get(
    '/book/:slug',
    { config: read, schema: { params: SlugParams, response: { 200: PublicBookingPageSchema } } },
    async (request) => {
      const { page, user, data, demo, settings, accepting } = await open(request.params.slug);
      const window = bookingWindow(settings, new Date());
      const online = accepting ? settings.services.filter((s) => s.online) : [];
      return {
        slug: page.slugs![0]!,
        name: page.name,
        intro: page.intro,
        address: page.address,
        phone: page.phone,
        logo: toBusiness(user.business).logo,
        services: await withNext(data, settings, online),
        today: settings.scheduled ? [...openingHours(settings, window.from)] : null,
        ...window,
        autoConfirm: settings.rules.autoConfirm,
        accepting,
        demo,
      };
    },
  );

  /** What the privacy notice of the business is written with. */
  app.get(
    '/book/:slug/privacy',
    { config: read, schema: { params: SlugParams, response: { 200: BookingPrivacySchema } } },
    async (request) => {
      const { page, settings } = await open(request.params.slug);
      return {
        businessName: page.name,
        legalName: page.legalName ?? '',
        taxId: page.taxId ?? '',
        address: page.address,
        phone: page.phone,
        keepMonths: settings.rules.keepMonths,
      };
    },
  );

  app.get(
    '/book/:slug/times',
    {
      config: read,
      schema: {
        params: SlugParams,
        querystring: FreeTimesQuerySchema,
        response: { 200: z.array(FreeDaySchema) },
      },
    },
    async (request) => {
      const { from, to, serviceId } = request.query;
      assertRange(from, to);
      const { data, settings, accepting } = await open(request.params.slug);
      if (!accepting) return [];
      const { minutes } = onlineService(settings, serviceId);
      const now = new Date();
      const window = bookingWindow(settings, now);
      const first = from > window.from ? from : window.from;
      const last = to < window.to ? to : window.to;
      const busy = await busyByDay(data, first, last);
      const days: FreeDay[] = [];
      for (let date = first; date <= last; date = addDays(date, 1)) {
        const times = freeTimes({ settings, date, minutes, busy: busy.get(date) ?? [], now });
        if (times.length > 0) days.push({ date, times });
      }
      return days;
    },
  );

  app.post(
    '/book/:slug/appointments',
    {
      config: write,
      schema: {
        params: SlugParams,
        body: PublicBookingSchema,
        response: { 201: PublicBookingResultSchema },
      },
    },
    async (request, reply) => {
      const { serviceId, date, time, name, phone, email, website } = request.body;
      if (website) throw new ApiError(400, 'rejected', 'No se ha podido reservar');
      const { page, data, demo, settings, accepting } = await open(request.params.slug);
      if (!accepting) {
        throw new ApiError(409, 'not_accepting', 'Ahora mismo no se admiten reservas online');
      }
      const service = onlineService(settings, serviceId);
      const now = new Date();
      const taken = () =>
        new ApiError(409, 'time_taken', 'Esa hora ya no está libre: elige otra, por favor');

      const busy = (await busyByDay(data, date, date)).get(date) ?? [];
      if (!freeTimes({ settings, date, minutes: service.minutes, busy, now }).includes(time)) {
        throw taken();
      }
      const key = phoneKey(phone);
      const theirs = await data.appointments
        .find({
          date: { $gte: bookingWindow(settings, now).from },
          status: { $in: [...LIVE_APPOINTMENT_STATUSES] },
          $or: [{ phoneKey: key }, { email }],
        })
        .toArray();
      if (
        theirs.filter((a) => isAhead(a, nowThere())).length >= settings.rules.maxActivePerClient
      ) {
        throw new ApiError(
          409,
          'too_many',
          'Ya no puedes reservar más citas online con esos datos: llama para pedir otra',
        );
      }

      const doc: AppointmentDoc = {
        _id: new ObjectId(),
        staffId: DEFAULT_STAFF_ID,
        kind: 'appointment',
        date,
        time,
        minutes: service.minutes,
        serviceId: service.id,
        serviceName: service.name,
        ...(service.priceCents !== null && { priceCents: service.priceCents }),
        name,
        phone,
        phoneKey: key,
        email,
        status: settings.rules.autoConfirm ? 'confirmed' : 'pending',
        source: 'online',
        token: newToken(),
        createdAt: now,
        updatedAt: now,
      };
      try {
        await takeTime(data, doc, {}, (holds) =>
          data.appointments.insertOne({ ...doc, ...(holds && { holds }) }),
        );
      } catch (error) {
        // The private message names the other client: here it is only taken.
        if (error instanceof ApiError && error.code === 'slot_busy') throw taken();
        throw error;
      }
      const event = doc.status === 'pending' ? 'received' : 'confirmed';
      app.appointmentMails.toClient(event, doc, { ...page, demo }, data);
      app.appointmentMails.toBusiness('booked', doc, { ...page, demo });
      return reply.status(201).send({
        token: doc.token!,
        appointment: toPublicAppointment(doc, page, settings.rules),
      });
    },
  );

  // The private link keeps working while the page is paused: the client may still have to cancel.

  app.get(
    '/book/:slug/appointments/:token',
    { config: read, schema: { params: TokenParams, response: { 200: PublicAppointmentSchema } } },
    async (request) => {
      const { page, data, settings } = await open(request.params.slug);
      const doc = await findByToken(data, request.params.token);
      return toPublicAppointment(doc, page, settings.rules);
    },
  );

  app.get(
    '/book/:slug/appointments/:token/calendar.ics',
    { config: read, schema: { params: TokenParams } },
    async (request, reply) => {
      const { page, data } = await openPage(app.db, request.params.slug);
      const doc = await findByToken(data, request.params.token);
      return reply
        .header('Content-Type', 'text/calendar; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="cita.ics"')
        .send(calendarFile(doc, page));
    },
  );

  app.post(
    '/book/:slug/appointments/:token/cancel',
    { config: write, schema: { params: TokenParams, response: { 200: PublicAppointmentSchema } } },
    async (request) => {
      const { page, data, demo, settings } = await open(request.params.slug);
      const { rules } = settings;
      const doc = await findByToken(data, request.params.token);
      if (doc.status === 'cancelled') return toPublicAppointment(doc, page, rules);
      if (!toPublicAppointment(doc, page, rules).canCancel) {
        throw new ApiError(
          409,
          'too_late',
          'Ya no se puede cancelar online: llama al negocio, por favor',
        );
      }
      const saved = await changeStatus(data, doc, 'cancelled', 'client');
      app.appointmentMails.toClient('cancelled', saved, { ...page, demo }, data);
      app.appointmentMails.toBusiness('cancelled', saved, { ...page, demo });
      return toPublicAppointment(saved, page, rules);
    },
  );
};
