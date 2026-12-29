import { DEFAULT_TIME_ZONE, addDays, wallTimeIn, type Now } from '@rayrecords/shared';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { Collections, Database } from '../../db/client';
import { dayRange } from '../../http/mongo';
import { accessOf } from '../auth/users';
import { loadSettings } from './agenda';
import { eraseOldClients } from './clients';
import type { AppointmentMails, MailPage } from './mails';
import { isDemo, mailPageOf } from './pages';

/** How often the duties run; each run does only what is left to do. */
const EVERY_MS = 15 * 60_000;

/** When a reminder may go out, in minutes of the day before: nobody wants one at midnight. */
const REMIND_FROM = 10 * 60;
const REMIND_UNTIL = 21 * 60;

/**
 * Reminds the clients of their appointments of tomorrow. Each is marked before its email goes out,
 * so two runs never send it twice, and marked with the day, so one that is moved is reminded again.
 * An appointment made today is left out: its confirmation has just arrived.
 */
async function sendReminders(
  data: Collections,
  mails: AppointmentMails,
  page: () => Promise<MailPage>,
  now: Now,
): Promise<number> {
  if (now.minutes < REMIND_FROM || now.minutes >= REMIND_UNTIL) return 0;
  const date = addDays(now.date, 1);
  const due = {
    date,
    status: 'confirmed',
    kind: 'appointment',
    email: { $exists: true },
    remindedFor: { $ne: date },
    createdAt: { $lt: dayRange(now.date)!.$gte! },
  } as const;
  const docs = await data.appointments.find(due).sort({ time: 1 }).toArray();
  if (docs.length === 0) return 0;
  const from = await page();
  let sent = 0;
  for (const { _id } of docs) {
    const doc = await data.appointments.findOneAndUpdate(
      { ...due, _id },
      { $set: { remindedFor: date } },
      { returnDocument: 'after' },
    );
    if (!doc) continue;
    mails.toClient('reminder', doc, from, data);
    sent += 1;
  }
  return sent;
}

/** What each business needs done on its own: the reminders and forgetting the old clients. */
export async function runDuties(
  db: Database,
  mails: AppointmentMails,
  log: Pick<FastifyBaseLogger, 'info' | 'error'>,
  at = new Date(),
): Promise<void> {
  const now = wallTimeIn(DEFAULT_TIME_ZONE, at);
  const users = await db.collections.users
    .find({ status: { $ne: 'disabled' } })
    .project<Parameters<typeof accessOf>[0] & { _id: never; dataPrefix?: string; demo?: boolean }>({
      dataPrefix: 1,
      demo: 1,
      role: 1,
      sections: 1,
      services: 1,
    })
    .toArray();
  for (const user of users) {
    if (!accessOf(user).services.includes('appointments')) continue;
    try {
      const data = await db.forUser(user.dataPrefix);
      const { rules } = await loadSettings(data);
      const erased = await eraseOldClients(data, rules.keepMonths, now.date);
      if (erased > 0) log.info(`Erased the client of ${erased} old appointments`);
      if (!rules.reminder || isDemo(user)) continue;
      await sendReminders(data, mails, () => mailPageOf(db.collections, user), now);
    } catch (error) {
      // One business in trouble does not leave the others without theirs.
      log.error({ err: error }, 'The duties of an agenda failed');
    }
  }
}

/** Runs the duties now and every quarter of an hour, never two at once. What it returns stops it. */
export function startDuties(app: FastifyInstance): () => void {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await runDuties(app.db, app.appointmentMails, app.log);
    } catch (error) {
      app.log.error({ err: error }, 'The duties of the agendas failed');
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(() => void run(), EVERY_MS);
  return () => clearInterval(timer);
}
