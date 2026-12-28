import { buildApp } from './app';
import { loadConfig } from './config';
import { connectDatabase } from './db/client';
import { createMailer } from './mail/mailer';
import { ensureIndexes } from './db/indexes';
import { startDuties } from './modules/appointments/duties';
import { shiftSampleReservations } from './modules/restaurant/sample-dates';

const config = loadConfig();
const database = await connectDatabase(config);
await ensureIndexes(database.collections);

const app = await buildApp({ config, database, mailer: createMailer(config) });

// Sample reservations (seeder, demo user) follow the calendar, so there is always a service to see.
try {
  const { moved, days } = await shiftSampleReservations(database.db);
  if (moved > 0) app.log.info(`Moved ${moved} sample reservations by ${days} days to today`);
} catch (error) {
  app.log.error({ err: error }, 'Could not move the sample reservations to today');
}

const stopDuties = startDuties(app);

// `docker stop` sends SIGTERM: shut down cleanly so in-flight requests and Mongo connections finish.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    app.log.info(`${signal} received, shutting down`);
    stopDuties();
    await app.close();
    await database.close();
    process.exit(0);
  });
}

try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error(error);
  await database.close();
  process.exit(1);
}
