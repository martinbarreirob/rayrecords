import {
  DEFAULT_APPOINTMENT_SETTINGS,
  DEFAULT_STAFF_ID,
  holdKeys,
  overlaps,
  stayAt,
  type Appointment,
  type AppointmentSettings,
  type Stay,
} from '@rayrecords/shared';
import type { ObjectId } from 'mongodb';
import type { Collections } from '../../db/client';
import type { AppointmentDoc } from '../../db/documents';
import { ApiError } from '../../http/errors';
import { RETRY_ATTEMPTS, isDuplicateKey } from '../../http/mongo';

/** What the private and the public routes share. `c` is always the data of one business. */

export async function loadSettings(c: Collections): Promise<AppointmentSettings> {
  const doc = await c.appointmentSettings.findOne({ _id: 'settings' });
  if (!doc) return structuredClone(DEFAULT_APPOINTMENT_SETTINGS);
  const { _id, updatedAt, ...settings } = doc;
  return settings;
}

export function toAppointment(doc: AppointmentDoc): Appointment {
  const { _id, staffId, holds, phoneKey, token, createdAt, updatedAt, ...rest } = doc;
  return {
    ...rest,
    id: _id.toHexString(),
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

/** What is taken on each day of a range. */
export async function busyByDay(
  c: Collections,
  from: string,
  to: string,
): Promise<Map<string, Stay[]>> {
  const docs = await c.appointments
    .find({ date: { $gte: from, $lte: to }, status: { $ne: 'cancelled' } })
    .project<Pick<AppointmentDoc, 'date' | 'time' | 'minutes'>>({ date: 1, time: 1, minutes: 1 })
    .toArray();
  const days = new Map<string, Stay[]>();
  for (const doc of docs) {
    const stay = stayAt(doc.time, doc.minutes);
    const day = days.get(doc.date);
    if (day) day.push(stay);
    else days.set(doc.date, [stay]);
  }
  return days;
}

const slotBusy = (other?: AppointmentDoc) =>
  new ApiError(
    409,
    'slot_busy',
    other
      ? `Se solapa con ${other.name || 'un bloqueo'} (${other.time}, ${other.minutes} min)`
      : 'Esa hora ya está ocupada',
  );

/**
 * Stores something that takes time, through `write`, with the steps it holds. The unique index on
 * `holds` decides between two requests at once. By default an overlap answers 409 `slot_busy`;
 * with `force` (only the business, never a client) it is stored holding the steps still free.
 */
export async function takeTime<T>(
  c: Collections,
  at: { date: string; time: string; minutes: number },
  options: { force?: boolean; exclude?: ObjectId },
  write: (holds: string[] | undefined) => Promise<T>,
): Promise<T> {
  const stay = stayAt(at.time, at.minutes);
  if (stay.end > 1440) {
    throw new ApiError(400, 'past_midnight', 'Tiene que terminar antes de medianoche');
  }
  const keys = holdKeys(DEFAULT_STAFF_ID, at.date, stay);
  for (let attempt = 1; ; attempt++) {
    const others = await c.appointments
      .find({
        date: at.date,
        status: { $ne: 'cancelled' },
        ...(options.exclude && { _id: { $ne: options.exclude } }),
      })
      .toArray();
    const clash = others.find((o) => overlaps(stay, stayAt(o.time, o.minutes)));
    if (clash && !options.force) throw slotBusy(clash);
    const held = new Set(others.flatMap((o) => o.holds ?? []));
    const free = keys.filter((key) => !held.has(key));
    try {
      return await write(free.length > 0 ? free : undefined);
    } catch (error) {
      if (!isDuplicateKey(error, 'holds_unique')) throw error;
      // Someone took the time in between: look again.
      if (attempt === RETRY_ATTEMPTS) throw slotBusy();
    }
  }
}
