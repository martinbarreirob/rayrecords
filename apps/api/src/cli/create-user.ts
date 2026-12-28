import { loadConfig } from '../config';
import { connectDatabase } from '../db/client';
import { ensureIndexes } from '../db/indexes';
import { ApiError } from '../http/errors';
import { upsertUser } from '../modules/auth/users';
import { takeOption } from './args';
import { parseServices } from './services-arg';

/**
 * Creates a user or changes its password.
 *   pnpm --filter @rayrecords/api create-user <username> [--prefix <dataPrefix>] [--services a,b]
 *   docker compose exec api node dist/cli/create-user.js <username> [--prefix <dataPrefix>] [--services a,b]
 * With --prefix (like `ana_`) a new user keeps its data in its own `ana_*` collections.
 * With --services the user only gets those: whole services or single sections, like
 * `personal,management.sales`. Without it, everything.
 * A new user is a plain `user`; `set-role` makes it an admin.
 * The password is read from the terminal without echo; without a terminal it comes from RR_PASSWORD.
 */
async function readPassword(): Promise<string> {
  const fromEnv = process.env.RR_PASSWORD;
  if (fromEnv) return fromEnv;
  if (!process.stdin.isTTY) throw new Error('No terminal: set the RR_PASSWORD variable');

  process.stdout.write('Password: ');
  process.stdin.setRawMode(true);
  process.stdin.resume();
  try {
    return await new Promise<string>((resolve, reject) => {
      let value = '';
      process.stdin.on('data', function onData(chunk: Buffer) {
        for (const char of chunk.toString('utf8')) {
          if (char === '\r' || char === '\n') {
            process.stdin.off('data', onData);
            process.stdout.write('\n');
            return resolve(value);
          }
          if (char === '\u0003') return reject(new Error('Cancelled'));
          if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
          else value += char;
        }
      });
    });
  } finally {
    process.stdin.setRawMode(false);
    process.stdin.pause();
  }
}

async function main() {
  const usage = 'Usage: create-user <username> [--prefix <dataPrefix>] [--services a,b]';
  const args = process.argv.slice(2);
  const dataPrefix = takeOption(args, '--prefix', usage);
  const rawServices = takeOption(args, '--services', usage);
  const sections = rawServices !== undefined ? parseServices(rawServices) : undefined;
  const username = args[0]?.trim();
  if (!username) throw new Error(usage);
  const password = await readPassword();

  const database = await connectDatabase(loadConfig());
  try {
    await ensureIndexes(database.collections);
    const result = await upsertUser(database.collections, username, password, {
      ...(dataPrefix !== undefined && { dataPrefix }),
      ...(sections !== undefined && { sections }),
    });
    console.log(
      result === 'created'
        ? `User "${username}" created.`
        : `Password for "${username}" updated and sessions closed.`,
    );
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  // A weak password lists the rules it breaks.
  if (error instanceof ApiError)
    for (const detail of error.details ?? []) console.error(`- ${detail.message}`);
  process.exit(1);
});
