import { randomBytes } from 'node:crypto';
import { BASE_SECTIONS, TEAM_SECTION, expandSections, type SectionId } from '@rayrecords/shared';
import type { Collections, Database } from '../db/client';
import { USERNAME_COLLATION, ensureIndexes } from '../db/indexes';
import { upsertUser } from '../modules/auth/users';
import { fillAppointments, seedBookingPage } from './appointments';
import { demoBusiness } from './business';
import { seedData, type SeedCounts } from './data';

export interface DemoAccount {
  username: string;
  /** Known by anyone. Without one it gets a random one nobody knows: an admin opens the account. */
  password?: string;
  dataPrefix: string;
  sections: readonly SectionId[];
  /** The address of its booking page, for those with Citas. */
  slug?: string;
}

/**
 * The accounts to show the app with: one with everything and, so the side bar holds only what is
 * being shown, one for each service. All of them have Personal. The agenda of the first is that of a
 * team and the one of `demo-citas`, that of one person.
 */
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    username: 'demo',
    password: 'demo',
    dataPrefix: 'demo_',
    sections: [...BASE_SECTIONS, TEAM_SECTION],
    slug: 'peluqueria-demo',
  },
  {
    username: 'demo-personal',
    dataPrefix: 'demopersonal_',
    sections: expandSections(['personal']),
  },
  {
    username: 'demo-gestion',
    dataPrefix: 'demogestion_',
    sections: expandSections(['personal', 'management']),
  },
  {
    username: 'demo-restauracion',
    dataPrefix: 'demorestauracion_',
    sections: expandSections(['personal', 'restaurant']),
  },
  {
    username: 'demo-citas',
    dataPrefix: 'democitas_',
    sections: expandSections(['personal', 'appointments']),
    slug: 'peluqueria-demo-citas',
  },
];

/** The collections with data of a user: what is wiped before filling them again. */
const dataOf = (c: Collections) => [
  c.lists,
  c.items,
  c.itemHistory,
  c.events,
  c.dailyNotes,
  c.noteCards,
  c.noteGroups,
  c.accounts,
  c.transactions,
  c.categories,
  c.rules,
  c.importBatches,
  c.products,
  c.stockCategories,
  c.tickets,
  c.manufacturers,
  c.purchases,
  c.vouchers,
  c.cashCloses,
  c.cashMovements,
  c.restaurantPlans,
  c.restaurantSettings,
  c.reservations,
  c.appointments,
  c.appointmentClients,
  c.appointmentSettings,
];

/**
 * Creates or refreshes a demo account with sample data, wiping only what is under its own prefix.
 * Answers `null`, without touching anything, when the username is of somebody else: an account with
 * another prefix (or with none) may point at real data.
 */
export async function seedDemoAccount(
  database: Database,
  account: DemoAccount,
  now = new Date(),
): Promise<SeedCounts | null> {
  const { username, dataPrefix, sections, slug } = account;
  const { users, sessions } = database.collections;
  await ensureIndexes(database.collections);
  const find = () => users.findOne({ username }, { collation: USERNAME_COLLATION });
  const existing = await find();
  if (existing && existing.dataPrefix !== dataPrefix) return null;

  await upsertUser(
    database.collections,
    username,
    account.password ?? randomBytes(32).toString('base64url'),
    { dataPrefix, sections, allowWeakPassword: true },
  );
  const { _id: userId } = (await find())!;
  await users.updateOne({ _id: userId }, { $set: { demo: true, business: demoBusiness() } });

  const c = await database.forUser(dataPrefix);
  for (const collection of dataOf(c)) {
    if (!collection.collectionName.startsWith(dataPrefix)) {
      throw new Error(`Aborted: "${collection.collectionName}" is not a ${dataPrefix}* collection`);
    }
    await collection.deleteMany({});
  }
  const counts = await seedData(c, now);
  if (sections.includes(TEAM_SECTION)) counts.appointments = await fillAppointments(c, now, true);
  if (slug) await seedBookingPage(database.collections, userId, slug, now);
  await sessions.deleteMany({ userId });
  return counts;
}
