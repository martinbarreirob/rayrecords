import { TEAM_SECTION, effectiveSections } from '@rayrecords/shared';
import { loadConfig } from '../config';
import { connectDatabase } from '../db/client';
import { ensureIndexes } from '../db/indexes';
import { accessChange } from '../modules/auth/users';
import { fillAppointments } from '../seed/appointments';

/**
 * Fills the agenda of a user with the sample appointments, without wiping anything: earlier sample
 * ones are replaced, the real ones and the settings of the agenda stay. Like the seeder, only in a
 * _dev or _demo database.
 * With --team the account becomes one of a team (it is granted «Personal») with some sample people.
 *   pnpm --filter @rayrecords/api seed-appointments [username] [--team]
 */
async function main() {
  const config = loadConfig();
  if (config.nodeEnv === 'production' || !/_(dev|demo)$/.test(config.mongoDb)) {
    throw new Error(`Aborted: "${config.mongoDb}" is not a _dev or _demo database`);
  }
  const args = process.argv.slice(2);
  const username = args.find((arg) => !arg.startsWith('--')) ?? 'demo';
  const database = await connectDatabase(config);
  try {
    await ensureIndexes(database.collections);
    const user = await database.collections.users.findOne({ username });
    if (!user) throw new Error(`Aborted: there is no user "${username}"`);
    const sections = effectiveSections(user);
    const isTeam = sections.includes(TEAM_SECTION);
    const team = isTeam || args.includes('--team');
    if (team && !isTeam) {
      await database.collections.users.updateOne(
        { _id: user._id },
        accessChange(user, { sections: [...sections, TEAM_SECTION] }).update,
      );
    }
    const count = await fillAppointments(await database.forUser(user.dataPrefix), new Date(), team);
    console.log(`${count} sample appointments in the agenda of "${username}".`);
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
