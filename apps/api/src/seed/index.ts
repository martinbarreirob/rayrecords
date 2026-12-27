import { loadConfig } from '../config';
import { connectDatabase } from '../db/client';
import { ensureIndexes } from '../db/indexes';
import { buildActivity } from './activity';
import { seedAppointments, seedBookingPage } from './appointments';
import { formatSeedCounts, seedData, seedRestaurant } from './data';
import { SAMPLE_USERS, seedUser } from './user';

/**
 * Development and demo seeder: DROPS the database and fills it with sample data.
 * It refuses to run against any database whose name does not end in _dev or _demo, and in
 * production, so it cannot be pointed at real data by mistake.
 */
function abort(reason: string): never {
  console.error(`Seeder aborted: ${reason}.`);
  process.exit(1);
}

async function main() {
  const config = loadConfig();
  if (config.nodeEnv === 'production') abort('NODE_ENV=production');
  if (!/_(dev|demo)$/.test(config.mongoDb)) {
    abort(`database "${config.mongoDb}" does not end in _dev or _demo`);
  }

  const database = await connectDatabase(config);
  try {
    const { collections: c } = database;

    console.log(`Seeding "${config.mongoDb}"...`);
    // Auth collections are kept when wiping; the development user is recreated afterwards.
    const keep = new Set(['users', 'sessions', 'credentials']);
    for (const { name } of await database.db.listCollections({}, { nameOnly: true }).toArray()) {
      if (!keep.has(name)) await database.db.dropCollection(name);
    }
    await ensureIndexes(c);

    const username = await seedUser(c, process.env);
    const now = new Date();
    const counts = await seedData(c, now);

    // The sample users with the restaurant service get the sample room and reservations too.
    const withRestaurant: string[] = [];
    for (const sample of SAMPLE_USERS) {
      if (sample.username === username || !sample.services?.includes('restaurant')) continue;
      await seedRestaurant(await database.forUser(sample.dataPrefix), now);
      withRestaurant.push(sample.username);
    }

    // The hair salon: the agenda came with the data above, and one sample user has only that.
    const owner = (await c.users.findOne({ username }))!;
    await seedBookingPage(c, owner._id, 'peluqueria-demo', now);
    for (const sample of SAMPLE_USERS) {
      if (sample.username === username || !sample.services?.includes('appointments')) continue;
      const { _id } = (await c.users.findOne({ username: sample.username }))!;
      await seedAppointments(await database.forUser(sample.dataPrefix), now);
      await seedBookingPage(c, _id, `peluqueria-${sample.username}`, now);
    }

    // The account history the activity screens show.
    const users = await c.users.find({}, { projection: { username: 1 } }).toArray();
    const admin = users.find((user) => user.username === username)!;
    const activity = buildActivity(
      { id: admin._id, username: admin.username },
      users.map((user) => ({ id: user._id, username: user.username })),
      now,
    );
    await c.auditEvents.insertMany(activity);

    const sample = SAMPLE_USERS.map((user) => user.username).join(', ');
    console.log(
      [
        formatSeedCounts(counts),
        `  users:         ${username} (admin) + ${sample}; password = username`,
        `  restaurant of: ${withRestaurant.join(', ') || 'nobody else'}`,
        `  booking page:  /@peluqueria-demo`,
        `  activity:      ${activity.length} audit events`,
      ].join('\n'),
    );
    console.log('Done.');
  } finally {
    await database.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
