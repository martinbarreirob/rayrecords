import { loadConfig } from '../config';
import { connectDatabase } from '../db/client';
import { formatSeedCounts } from '../seed/data';
import { DEMO_ACCOUNTS, seedDemoAccount } from '../seed/demo-accounts';

/**
 * Creates or refreshes the demo accounts (see `seed/demo-accounts.ts`) with sample data, each in
 * collections of its own; with names, only those. Safe to run on the production server: it only
 * touches the collections and the users of the demo accounts, and skips one whose name is taken.
 *   pnpm --filter @rayrecords/api create-demo [username...]
 *   docker compose exec api node dist/cli/create-demo.js [username...]
 */
async function main() {
  const names = process.argv.slice(2);
  const unknown = names.filter((name) => !DEMO_ACCOUNTS.some((a) => a.username === name));
  if (unknown.length > 0) throw new Error(`There is no demo account ${unknown.join(', ')}`);
  const database = await connectDatabase(loadConfig());
  try {
    for (const account of DEMO_ACCOUNTS) {
      const { username, dataPrefix } = account;
      if (names.length > 0 && !names.includes(username)) continue;
      const counts = await seedDemoAccount(database, account);
      if (!counts) {
        console.error(
          `Skipped "${username}": that user exists and its data is not in ${dataPrefix}*. It may point at real data; rename or remove it first.`,
        );
        process.exitCode = 1;
        continue;
      }
      console.log(`Demo user "${username}" ready (data in ${dataPrefix}* collections).`);
      console.log(formatSeedCounts(counts));
    }
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
