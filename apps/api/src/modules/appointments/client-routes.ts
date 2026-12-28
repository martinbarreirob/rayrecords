import {
  AppointmentClientSchema,
  AppointmentSchema,
  ClientNoteSchema,
  MAX_CLIENT_HISTORY,
  ObjectIdString,
  clientKey,
} from '@rayrecords/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { ApiError } from '../../http/errors';
import { nowThere, toAppointment } from './agenda';
import { eraseClient, hasAppointmentToCome, listClients, ofClient } from './clients';

const IdParams = z.object({ id: ObjectIdString });

/**
 * The clients of the business. Each is named by one of their appointments, so no phone or email
 * goes in an address, where the logs would keep it.
 */
export const appointmentClientsRoutes: FastifyPluginAsyncZod = async (app) => {
  const c = app.data;

  async function keyOf(id: string): Promise<string> {
    const doc = await c.appointments.findOne({ _id: new ObjectId(id) });
    const key = doc?.kind === 'appointment' && clientKey(doc);
    if (!key) throw new ApiError(404, 'not_found', 'No existe ese cliente');
    return key;
  }

  /** Whoever had the latest appointment comes first. */
  app.get(
    '/appointments/clients',
    { schema: { response: { 200: z.array(AppointmentClientSchema) } } },
    async () => listClients(c, nowThere()),
  );

  /** Their appointments, newest first. */
  app.get(
    '/appointments/clients/:id',
    { schema: { params: IdParams, response: { 200: z.array(AppointmentSchema) } } },
    async (request) => {
      const docs = await c.appointments
        .find(ofClient(await keyOf(request.params.id)))
        .sort({ date: -1, time: -1 })
        .limit(MAX_CLIENT_HISTORY)
        .toArray();
      return docs.map(toAppointment);
    },
  );

  app.put(
    '/appointments/clients/:id/note',
    { schema: { params: IdParams, body: ClientNoteSchema, response: { 200: ClientNoteSchema } } },
    async (request) => {
      const _id = await keyOf(request.params.id);
      const { note } = request.body;
      if (note) {
        await c.appointmentClients.updateOne(
          { _id },
          { $set: { note, updatedAt: new Date() } },
          { upsert: true },
        );
      } else await c.appointmentClients.deleteOne({ _id });
      return { note };
    },
  );

  /** Erases their data; the appointments stay without them. */
  app.delete(
    '/appointments/clients/:id',
    { schema: { params: IdParams } },
    async (request, reply) => {
      const key = await keyOf(request.params.id);
      if (await hasAppointmentToCome(c, key, nowThere())) {
        throw new ApiError(
          409,
          'has_appointments',
          'Tiene alguna cita por venir: cancélala antes de borrar sus datos',
        );
      }
      await eraseClient(c, key);
      return reply.status(204).send();
    },
  );
};
