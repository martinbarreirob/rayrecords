import {
  expandSections,
  isServiceId,
  type CashClose,
  type CurrentCash,
  type Product,
  type SectionId,
  type ServiceId,
  type Ticket,
  type UserRole,
} from '@rayrecords/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp, type AppOptions } from '../app';
import { connectDatabase, type Database } from '../db/client';
import { ensureIndexes } from '../db/indexes';
import { SESSION_COOKIE } from '../modules/auth/sessions';
import { upsertUser } from '../modules/auth/users';

const MONGO_URI = process.env.MONGO_URI ?? 'mongodb://127.0.0.1:27017';
export const PASSWORD = 'a long test password';

/**
 * Each sign-in comes from a client address of its own (the socket address, not a header: only a
 * trusted proxy may set X-Forwarded-For). The login is rate limited per IP, and a suite that signs
 * in many users (or fails on purpose) would otherwise hit the limit meant for brute force. The
 * addresses are in 198.18.0.0/15, outside the private ranges trusted as proxies.
 */
let nextAddress = 0;
export const freshAddress = () => {
  nextAddress++;
  return `198.${18 + ((nextAddress >> 16) & 1)}.${(nextAddress >> 8) & 255}.${nextAddress & 255}`;
};

export interface CreateUserOptions {
  /**
   * What they may use; everything when missing. Whole services are stored as accounts older than the
   * sections have them, single sections as the app writes them.
   */
  services?: readonly (ServiceId | SectionId)[];
  role?: UserRole;
}

export interface Harness {
  app: FastifyInstance;
  database: Database;
  /** `cookie` header of an already signed-in session. */
  cookie: string;
  /** Authenticated request. */
  call: (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    payload?: unknown,
  ) => Promise<{ status: number; body: any; headers: Record<string, unknown> }>;
  /** A product in the stock, at no cost. */
  createProduct: (name: string, quantity: number, priceCents: number) => Promise<Product>;
  /** The units a product has left; `undefined` when it does not exist. */
  quantityOf: (productId: string) => Promise<number | undefined>;
  /** Sells `quantity` units of one product, with the rest of the body given (`POST /tickets`). */
  sell: (productId: string, quantity?: number, body?: Record<string, unknown>) => Promise<Ticket>;
  /** What the open till adds up to (`GET /cash/current`). */
  currentCash: () => Promise<CurrentCash>;
  /** Closes the till counting exactly what it expects and keeping nothing, with the body given. */
  closeTill: (body?: Record<string, unknown>) => Promise<{ status: number; body: CashClose }>;
  /** Creates another user in the same database and signs them in (see `createUser`). */
  createUser: (
    username: string,
    dataPrefix?: string,
    options?: CreateUserOptions,
  ) => Promise<TestUser>;
  /** Signs in an existing user (with the test password unless another is given). */
  signIn: (username: string, password?: string) => Promise<TestUser>;
  /** A raw login attempt, from an address of its own. */
  login: (
    username: string,
    password: string,
    remoteAddress?: string,
  ) => Promise<LightMyRequestResponse>;
  close: () => Promise<void>;
}

export interface TestUser {
  /** `cookie` header of the user's signed-in session. */
  cookie: string;
  call: Harness['call'];
}

/** A count of `cents` in one-cent coins: enough for a test, whatever the amount. */
export function exactCount(cents: number): { valueCents: number; quantity: number }[] {
  return cents > 0 ? [{ valueCents: 1, quantity: cents }] : [];
}

/**
 * Tries to set up an integration environment against a real Mongo, in a temporary database dropped
 * on close. Returns `null` when no Mongo is reachable (tests are skipped with `describe.skipIf`).
 */
export async function createHarness(
  options: Pick<AppOptions, 'mailer'> = {},
): Promise<Harness | null> {
  const dbName = `rayrecords_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  let database: Database;
  try {
    database = await connectDatabase({ mongoUri: MONGO_URI, mongoDb: dbName });
    await database.db.command({ ping: 1 });
  } catch {
    return null;
  }

  await ensureIndexes(database.collections);
  await upsertUser(database.collections, 'martin', PASSWORD);
  const app = await buildApp({
    config: { nodeEnv: 'test', logLevel: 'silent' },
    database,
    ...options,
  });

  const login = (username: string, password: string, remoteAddress = freshAddress()) =>
    app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress,
      payload: { username, password },
    });

  // A signed-in user keeps its address for every request, like a real browser: per-IP limits of
  // other routes then apply per test user instead of to the whole suite at once.
  const signIn = async (username: string, password = PASSWORD): Promise<TestUser> => {
    const remoteAddress = freshAddress();
    const response = await login(username, password, remoteAddress);
    const session = response.cookies.find((c) => c.name === SESSION_COOKIE);
    if (!session) throw new Error(`Could not sign in ${username}: ${response.statusCode}`);
    const cookie = `${SESSION_COOKIE}=${session.value}`;
    return {
      cookie,
      call: async (method, url, payload) => {
        const response = await app.inject({
          method,
          url: `/api${url}`,
          remoteAddress,
          headers: { cookie },
          ...(payload !== undefined && { payload: payload as object }),
        });
        const text = response.body;
        return {
          status: response.statusCode,
          body: text ? JSON.parse(text) : null,
          headers: response.headers,
        };
      },
    };
  };

  const main = await signIn('martin');
  const { call } = main;
  const currentCash = async () => (await call('GET', '/cash/current')).body as CurrentCash;

  return {
    app,
    database,
    cookie: main.cookie,
    call,
    createProduct: async (name, quantity, priceCents) =>
      (await call('POST', '/stock/products', { name, quantity, priceCents, costCents: 0 }))
        .body as Product,
    quantityOf: async (productId) =>
      ((await call('GET', '/stock/products')).body as Product[]).find((p) => p.id === productId)
        ?.quantity,
    sell: async (productId, quantity = 1, body = {}) =>
      (await call('POST', '/tickets', { lines: [{ productId, quantity }], ...body }))
        .body as Ticket,
    currentCash,
    closeTill: async (body = {}) =>
      call('POST', '/cash-closes', {
        counts: exactCount((await currentCash()).expectedCents),
        keptCents: 0,
        ...body,
      }),
    createUser: async (username, dataPrefix, options = {}) => {
      const { services, role } = options;
      const whole = services?.every(isServiceId);
      await upsertUser(database.collections, username, PASSWORD, {
        ...(dataPrefix !== undefined && { dataPrefix }),
        ...(services && !whole && { sections: expandSections(services) }),
      });
      if (role || whole) {
        await database.collections.users.updateOne(
          { username },
          { $set: { ...(role && { role }), ...(whole && { services: [...services!] }) } },
        );
      }
      return signIn(username);
    },
    signIn,
    login,
    close: async () => {
      await app.close();
      await database.db.dropDatabase();
      await database.close();
    },
  };
}
