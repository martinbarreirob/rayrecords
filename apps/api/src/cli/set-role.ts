import { UserRoleSchema, compactSections } from '@rayrecords/shared';
import { loadConfig } from '../config';
import { connectDatabase } from '../db/client';
import { setUserRole } from '../modules/auth/users';
import { takeOption } from './args';
import { parseServices } from './services-arg';

/**
 * Changes the role of an existing user, without touching its password or its sessions.
 *   pnpm --filter @rayrecords/api set-role <username> <admin|user> [--services a,b]
 *   docker compose exec api node dist/cli/set-role.js <username> <admin|user> [--services a,b]
 * With --services (whole services or single sections, like `personal,management.sales`) the stored
 * list is replaced in the same step; it applies to an admin too, who always has the administration.
 * As in the API, a `user` needs at least one section: demoting an account whose stored list grants
 * none is refused unless --services gives it some.
 */
async function main() {
  const usage = `Usage: set-role <username> <${UserRoleSchema.options.join('|')}> [--services a,b]`;
  const args = process.argv.slice(2);
  const rawServices = takeOption(args, '--services', usage);
  const sections = rawServices !== undefined ? parseServices(rawServices) : undefined;
  const [username, rawRole] = args;
  const role = UserRoleSchema.safeParse(rawRole);
  if (!username?.trim() || !role.success) throw new Error(usage);

  const database = await connectDatabase(loadConfig());
  try {
    const effective = await setUserRole(database.collections, username.trim(), role.data, {
      ...(sections !== undefined && { sections }),
    });
    const access = compactSections(effective).join(', ') || 'none';
    console.log(`User "${username}" is now ${role.data} (services: ${access}).`);
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
