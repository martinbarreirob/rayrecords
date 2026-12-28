import { expandSections } from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import type { Collections } from '../db/client';
import type { UserDoc } from '../db/documents';
import { hashPassword } from '../modules/auth/password';
import { demoBusiness } from './business';

/**
 * Development user created by the seeder. Only for _dev/_demo databases; override it with
 * SEED_USERNAME and SEED_PASSWORD.
 */
const DEFAULT_USERNAME = 'demo';
const DEFAULT_PASSWORD = 'demo';

/**
 * Any existing user is replaced by the development one (an admin) and the sample users, so the
 * credentials are always known after seeding. Previous sessions are closed.
 */
export async function seedUser(c: Collections, env: NodeJS.ProcessEnv): Promise<string> {
  const username = env.SEED_USERNAME?.trim() || DEFAULT_USERNAME;
  const password = env.SEED_PASSWORD || DEFAULT_PASSWORD;
  await c.users.deleteMany({});
  await c.sessions.deleteMany({});
  await c.users.insertOne({
    _id: new ObjectId(),
    username,
    passwordHash: await hashPassword(password),
    business: demoBusiness(),
    // The development user sees the admin tools.
    role: 'admin',
    displayName: 'Cuenta de desarrollo',
    createdAt: new Date(),
  });
  const now = new Date();
  for (const {
    createdDaysAgo,
    lastLoginDaysAgo,
    resetRequestedHoursAgo,
    ...user
  } of SAMPLE_USERS.filter((sample) => sample.username !== username)) {
    await c.users.insertOne({
      ...user,
      _id: new ObjectId(),
      // Same style as the development user: the password is the username.
      passwordHash: await hashPassword(user.username),
      createdAt: daysAgo(now, createdDaysAgo),
      ...(lastLoginDaysAgo !== undefined && { lastLoginAt: daysAgo(now, lastLoginDaysAgo) }),
      ...(resetRequestedHoursAgo !== undefined && {
        passwordResetRequestedAt: new Date(now.getTime() - resetRequestedHoursAgo * 3_600_000),
      }),
    });
  }
  return username;
}

const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000);

type SampleUser = Omit<
  UserDoc,
  '_id' | 'passwordHash' | 'createdAt' | 'lastLoginAt' | 'passwordResetRequestedAt'
> & {
  /** Account age, so the users table and the activity read like a real history. */
  createdDaysAgo: number;
  lastLoginDaysAgo?: number;
  /** A pending «forgot password» request from the login, this many hours old. */
  resetRequestedHoursAgo?: number;
};

/**
 * Plain users with data of their own, to try the administration area and the services: each sees
 * only what was granted. Every state the admin screens show has one: ana (Personal only, with a
 * pending password reset request, so the admin gets the notice on entering), luis
 * (business services), carmen (a full profile with an internal note and only two sections of
 * Restauración, the one to edit), sara (a hair
 * salon: only Citas), marta
 * (disabled) and jorge (a temporary password to change). The password of each is the username.
 * Their collections start empty and get the default catalog on the first sign-in; the seeder fills
 * the restaurant of those who have that service.
 */
export const SAMPLE_USERS: SampleUser[] = [
  {
    username: 'ana',
    dataPrefix: 'ana_',
    createdDaysAgo: 40,
    lastLoginDaysAgo: 1,
    resetRequestedHoursAgo: 3,
    role: 'user',
    services: ['personal'],
    displayName: 'Ana Martínez',
    email: 'ana@example.com',
    phone: '+34 600 111 222',
    address: {
      line1: 'Calle Mayor 12, 3.º B',
      postalCode: '15001',
      city: 'A Coruña',
      province: 'A Coruña',
      country: 'España',
    },
  },
  {
    username: 'luis',
    dataPrefix: 'luis_',
    createdDaysAgo: 32,
    lastLoginDaysAgo: 0,
    role: 'user',
    services: ['management', 'restaurant'],
    displayName: 'Luis Fernández',
    email: 'luis@example.com',
    phone: '+34 600 333 444',
    address: {
      line1: 'Rúa do Franco 5',
      postalCode: '15702',
      city: 'Santiago de Compostela',
      province: 'A Coruña',
      country: 'España',
    },
  },
  {
    username: 'carmen',
    dataPrefix: 'carmen_',
    createdDaysAgo: 21,
    lastLoginDaysAgo: 2,
    role: 'user',
    services: ['personal', 'restaurant'],
    // Part of a service: the room, without the plan or the settings.
    sections: expandSections(['personal', 'restaurant.reservations', 'restaurant.service']),
    displayName: 'Carmen López',
    email: 'carmen@example.com',
    phone: '+34 600 555 666',
    address: {
      line1: 'Avenida de Galicia 40, 1.º A',
      postalCode: '36203',
      city: 'Vigo',
      province: 'Pontevedra',
      country: 'España',
    },
    notes: 'Encargada de sala los fines de semana. Pidió acceso a Gestión para el inventario.',
  },
  {
    username: 'sara',
    dataPrefix: 'sara_',
    createdDaysAgo: 12,
    lastLoginDaysAgo: 0,
    role: 'user',
    services: ['appointments'],
    displayName: 'Sara Blanco',
    email: 'sara@example.com',
    phone: '+34 600 999 000',
  },
  {
    username: 'marta',
    dataPrefix: 'marta_',
    createdDaysAgo: 60,
    lastLoginDaysAgo: 18,
    role: 'user',
    services: ['management'],
    status: 'disabled',
    displayName: 'Marta Gómez',
    email: 'marta@example.com',
    notes: 'Dejó la empresa. Cuenta desactivada; borrar tras revisar sus ventas.',
  },
  {
    username: 'jorge',
    dataPrefix: 'jorge_',
    createdDaysAgo: 3,
    role: 'user',
    services: ['restaurant'],
    mustChangePassword: true,
    displayName: 'Jorge Varela',
    phone: '+34 600 777 888',
  },
];
