import { randomBytes } from 'node:crypto';
import {
  APPOINTMENT_COLORS,
  DEFAULT_APPOINTMENT_SETTINGS,
  DEFAULT_TIME_ZONE,
  MAX_RANGE_DAYS,
  TEAM_SECTION,
  addDays,
  holdKeys,
  overlaps,
  scheduleProblems,
  stayAt,
  wallTimeIn,
  type Appointment,
  type AppointmentSettings,
  type AppointmentSettingsState,
  type AppointmentStaff,
  type AppointmentStatus,
  type Now,
  type ScheduleException,
  type SectionId,
  type StaffStay,
} from '@rayrecords/shared';
import type { ObjectId } from 'mongodb';
import type { Collections } from '../../db/client';
import type { AppointmentDoc } from '../../db/documents';
import { ApiError } from '../../http/errors';
import { RETRY_ATTEMPTS, isDuplicateKey } from '../../http/mongo';
import { hasSection } from '../auth/access';

/** What the private and the public routes share. `c` is always the data of one business. */

export const newToken = () => randomBytes(32).toString('base64url');

/** The clock of the businesses. */
export const nowThere = (): Now => wallTimeIn(DEFAULT_TIME_ZONE, new Date());

export function assertRange(from: string, to: string): void {
  if (to < from || to > addDays(from, MAX_RANGE_DAYS)) {
    throw new ApiError(400, 'bad_range', `Pide como mucho ${MAX_RANGE_DAYS} días`);
  }
}

/** The settings as saved, over the suggested ones for what the business has not touched yet. */
export async function loadSettings(c: Collections): Promise<AppointmentSettingsState> {
  const doc = await c.appointmentSettings.findOne({ _id: 'settings' });
  const { services, staff, week, exceptions } = {
    ...structuredClone(DEFAULT_APPOINTMENT_SETTINGS),
    ...doc,
  };
  return {
    // A service saved before they had a colour takes the one of its place.
    services: services.map((s, i) => ({
      ...s,
      color: s.color ?? APPOINTMENT_COLORS[i % APPOINTMENT_COLORS.length]!,
    })),
    staff,
    week,
    exceptions,
    // One by one: a rule added later is missing from the saved ones.
    rules: { ...DEFAULT_APPOINTMENT_SETTINGS.rules, ...doc?.rules },
    scheduled: doc?.week !== undefined,
    version: doc?.version ?? 0,
  };
}

/** The people of the team; none in the agenda of one person, whatever the settings still keep. */
export function peopleOf(
  settings: Pick<AppointmentSettings, 'staff'>,
  account: { sections: readonly SectionId[] } | null,
): readonly AppointmentStaff[] {
  return hasSection(account, TEAM_SECTION) ? settings.staff : [];
}

/** The settings of an account and the people of its team, if it is one. */
export async function loadAgenda(c: Collections, account: Parameters<typeof peopleOf>[1]) {
  const settings = await loadSettings(c);
  const people = peopleOf(settings, account);
  return { settings, people, team: people.length > 0 };
}

/** How long the days that were different are kept; the agenda still shows them meanwhile. */
const KEPT_EXCEPTION_DAYS = 365;

/**
 * Saves the parts `change` makes out of the settings there are. If they change meanwhile it starts
 * again from the new ones; when the caller worked from a `known` version, it answers 409 instead.
 */
export async function saveSettings(
  c: Collections,
  change: (settings: AppointmentSettingsState) => Partial<AppointmentSettings>,
  known?: number,
): Promise<AppointmentSettingsState> {
  for (let attempt = 1; ; attempt++) {
    const current = await loadSettings(c);
    const { version } = current;
    if (known !== undefined && known !== version) throw settingsChanged();
    const parts = change(current);
    const oldest = addDays(nowThere().date, -KEPT_EXCEPTION_DAYS);
    const recent = (e: ScheduleException) => e.to >= oldest;
    if (parts.exceptions) parts.exceptions = parts.exceptions.filter(recent);
    if (parts.staff) {
      parts.staff = parts.staff.map((p) => ({ ...p, exceptions: p.exceptions.filter(recent) }));
    }
    const problems = scheduleProblems({ ...current, ...parts });
    if (problems.length > 0) {
      throw new ApiError(400, 'settings_invalid', 'Hay datos que no encajan', problems);
    }
    try {
      await c.appointmentSettings.updateOne(
        { _id: 'settings', version: version > 0 ? version : { $exists: false } },
        { $set: { ...parts, updatedAt: new Date() }, $inc: { version: 1 } },
        { upsert: true },
      );
      return await loadSettings(c);
    } catch (error) {
      // Another version is there, so the upsert tried a second document.
      if (!isDuplicateKey(error)) throw error;
      if (known !== undefined || attempt === RETRY_ATTEMPTS) throw settingsChanged();
    }
  }
}

const settingsChanged = () =>
  new ApiError(409, 'settings_changed', 'Los ajustes han cambiado mientras tanto');

export function toAppointment(doc: AppointmentDoc): Appointment {
  const { _id, holds, phoneKey, token, remindedFor, ticketId, createdAt, updatedAt, ...rest } = doc;
  return {
    ...rest,
    id: _id.toHexString(),
    ...(ticketId && { ticketId: ticketId.toHexString() }),
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

/** What is taken on each day of a range, and with whom. */
export async function busyByDay(
  c: Collections,
  from: string,
  to: string,
): Promise<Map<string, StaffStay[]>> {
  const docs = await c.appointments
    .find({ date: { $gte: from, $lte: to }, status: { $ne: 'cancelled' } })
    .project<Pick<AppointmentDoc, 'staffId' | 'date' | 'time' | 'minutes'>>({
      staffId: 1,
      date: 1,
      time: 1,
      minutes: 1,
    })
    .toArray();
  const days = new Map<string, StaffStay[]>();
  for (const doc of docs) {
    const stay = { ...stayAt(doc.time, doc.minutes), staffId: doc.staffId };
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
 * with `force` (only the business, never a client) it is stored holding the steps still free. In a
 * `team` each person has their own time; otherwise anything there is in the way.
 */
export async function takeTime<T>(
  c: Collections,
  at: { staffId: string; date: string; time: string; minutes: number },
  options: { team: boolean; force?: boolean; exclude?: ObjectId },
  write: (holds: string[] | undefined) => Promise<T>,
): Promise<T> {
  const stay = stayAt(at.time, at.minutes);
  if (stay.end > 1440) {
    throw new ApiError(400, 'past_midnight', 'Tiene que terminar antes de medianoche');
  }
  const keys = holdKeys(at.staffId, at.date, stay);
  for (let attempt = 1; ; attempt++) {
    const others = await c.appointments
      .find({
        date: at.date,
        status: { $ne: 'cancelled' },
        ...(options.team && { staffId: at.staffId }),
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

/**
 * Moves an appointment to any status, unless it has changed meanwhile. A cancelled one lets go of
 * its time, and one that comes back takes it again, if still free.
 */
export async function changeStatus(
  c: Collections,
  doc: AppointmentDoc,
  status: AppointmentStatus,
  { by = 'business', team = false }: { by?: 'client' | 'business'; team?: boolean } = {},
): Promise<AppointmentDoc> {
  const cancels = status === 'cancelled';
  const write = (holds?: string[]) =>
    c.appointments.findOneAndUpdate(
      { _id: doc._id, status: doc.status, updatedAt: doc.updatedAt },
      {
        $set: {
          status,
          updatedAt: new Date(),
          ...(cancels && { cancelledBy: by }),
          ...(holds && { holds }),
        },
        $unset: cancels ? { holds: '' } : { cancelledBy: '' },
      },
      { returnDocument: 'after' },
    );
  const saved =
    doc.status === 'cancelled'
      ? await takeTime(c, doc, { team, exclude: doc._id }, write)
      : await write();
  if (!saved) throw changedMeanwhile();
  return saved;
}

export const changedMeanwhile = () =>
  new ApiError(409, 'changed', 'La cita ha cambiado mientras tanto: vuelve a abrirla');

/** Throws for an appointment the till cannot charge: a block, a cancelled one or one already paid. */
export function assertChargeable(doc: AppointmentDoc): void {
  if (doc.kind === 'block') throw new ApiError(400, 'is_block', 'Un bloqueo no se cobra');
  if (doc.status === 'cancelled') {
    throw new ApiError(409, 'cancelled', 'La cita está cancelada: recupérala primero');
  }
  if (doc.ticketId) throw new ApiError(409, 'charged', 'Esa cita ya está cobrada');
}

/**
 * Notes on an appointment the ticket it was charged with, unless it has another; whoever pays was
 * attended.
 */
export async function linkTicket(
  c: Collections,
  appointmentId: ObjectId,
  ticketId: ObjectId,
): Promise<void> {
  await c.appointments.updateOne(
    { _id: appointmentId, status: { $ne: 'cancelled' }, ticketId: { $exists: false } },
    { $set: { ticketId, status: 'done', updatedAt: new Date() } },
  );
}

/** Its ticket was voided: the appointment can be charged again. */
export async function unlinkTicket(
  c: Collections,
  appointmentId: ObjectId,
  ticketId: ObjectId,
): Promise<void> {
  await c.appointments.updateOne(
    { _id: appointmentId, ticketId },
    { $unset: { ticketId: '' }, $set: { updatedAt: new Date() } },
  );
}
