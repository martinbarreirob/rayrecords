import {
  DEFAULT_STAFF_ID,
  DEFAULT_TIME_ZONE,
  FreeDaySchema,
  FreeTimesQuerySchema,
  PublicAppointmentSchema,
  PublicBookingPageSchema,
  PublicBookingResultSchema,
  PublicBookingSchema,
  addDays,
  bookingWindow,
  cancelDeadline,
  freeTimes,
  instantIn,
  phoneKey,
  toMinutes,
  type AppointmentRules,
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
import { busyByDay, loadSettings, takeTime } from './agenda';
import { calendarFile } from './calendar-file';
import { openPage } from './pages';
import { assertRange, changedMeanwhile, newToken } from './routes';

const SlugParams = z.object({ slug: z.string().max(80) });
const TokenParams = SlugParams.extend({ token: z.string().regex(/^[\w-]{43}$/) });

/** Per address: reading while choosing a time, and booking or cancelling. */
const READ_LIMIT = { max: 120, timeWindow: '1 minute' };
const WRITE_LIMIT = { max: 10, timeWindow: '15 minutes' };
const read = { public: true, rateLimit: READ_LIMIT };
const write = { public: true, rateLimit: WRITE_LIMIT };

/** Statuses of an appointment that is still going to happen. */
const LIVE = ['pending', 'confirmed'] as const;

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
    canCancel: (LIVE as readonly string[]).includes(doc.status) && new Date() <= until,
  };
}

/**
 * The public booking pages (`/@slug`), without a session. They work on the data of the business the
 * address belongs to (`openPage`) and only ever answer free times, or the one appointment whose
 * private link was given: never who else has booked.
 */
export const bookRoutes: FastifyPluginAsyncZod = async (app) => {
  const onlineService = (settings: AppointmentSettings, id: string) => {
    const service = settings.services.find((s) => s.id === id && s.online);
    if (!service) throw new ApiError(404, 'unknown_service', 'Ese servicio ya no se ofrece');
    return service;
  };

  async function findByToken(data: Collections, token: string): Promise<AppointmentDoc> {
    const doc = await data.appointments.findOne({ token });
    if (!doc) throw new ApiError(404, 'not_found', 'No existe esa cita');
    return doc;
  }

  app.get(
    '/book/:slug',
    { config: read, schema: { params: SlugParams, response: { 200: PublicBookingPageSchema } } },
    async (request) => {
      const { page, user, data, demo } = await openPage(app.db, request.params.slug);
      const settings = await loadSettings(data);
      return {
        slug: page.slugs![0]!,
        name: page.name,
        intro: page.intro,
        address: page.address,
        phone: page.phone,
        logo: toBusiness(user.business).logo,
        services: page.enabled
          ? settings.services.filter((s) => s.online).map(({ online, ...service }) => service)
          : [],
        ...bookingWindow(settings, new Date()),
        cancelNoticeMinutes: settings.rules.cancelNoticeMinutes,
        autoConfirm: settings.rules.autoConfirm,
        accepting: page.enabled,
        demo,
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
      const { page, data } = await openPage(app.db, request.params.slug);
      if (!page.enabled) return [];
      const settings = await loadSettings(data);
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
      const { page, data, demo } = await openPage(app.db, request.params.slug);
      if (!page.enabled) {
        throw new ApiError(409, 'not_accepting', 'Ahora mismo no se admiten reservas online');
      }
      const settings = await loadSettings(data);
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
          status: { $in: [...LIVE] },
          $or: [{ phoneKey: key }, { email }],
        })
        .toArray();
      const ahead = theirs.filter(
        (a) => instantIn(a.date, toMinutes(a.time), DEFAULT_TIME_ZONE) > now,
      );
      if (ahead.length >= settings.rules.maxActivePerClient) {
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
      if (!demo) {
        const event = doc.status === 'pending' ? 'received' : 'confirmed';
        app.appointmentMails.toClient(event, doc, page, data);
        app.appointmentMails.toBusiness('booked', doc, page);
      }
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
      const { page, data } = await openPage(app.db, request.params.slug);
      const doc = await findByToken(data, request.params.token);
      return toPublicAppointment(doc, page, (await loadSettings(data)).rules);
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
      const { page, data, demo } = await openPage(app.db, request.params.slug);
      const doc = await findByToken(data, request.params.token);
      const { rules } = await loadSettings(data);
      if (doc.status === 'cancelled') return toPublicAppointment(doc, page, rules);
      if (!toPublicAppointment(doc, page, rules).canCancel) {
        throw new ApiError(
          409,
          'too_late',
          'Ya no se puede cancelar online: llama al negocio, por favor',
        );
      }
      const saved = await data.appointments.findOneAndUpdate(
        { _id: doc._id, status: doc.status, updatedAt: doc.updatedAt },
        {
          $set: { status: 'cancelled', cancelledBy: 'client', updatedAt: new Date() },
          $unset: { holds: '' },
        },
        { returnDocument: 'after' },
      );
      if (!saved) throw changedMeanwhile();
      if (!demo) {
        app.appointmentMails.toClient('cancelled', saved, page, data);
        app.appointmentMails.toBusiness('cancelled', saved, page);
      }
      return toPublicAppointment(saved, page, rules);
    },
  );
};
