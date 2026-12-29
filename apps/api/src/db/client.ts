import { MongoClient, type Db } from 'mongodb';
import type { Config } from '../config';
import { syncCatalog } from '../modules/expenses/catalog-sync';
import { ensureIndexes } from './indexes';
import type {
  AccountDoc,
  AppointmentClientDoc,
  AppointmentDoc,
  AppointmentSettingsDoc,
  AuditEventDoc,
  BookingPageDoc,
  CashCloseDoc,
  CashMovementDoc,
  CategoryDoc,
  CredentialDoc,
  DailyNoteDoc,
  EventDoc,
  ImportBatchDoc,
  ItemDoc,
  ItemHistoryDoc,
  ListDoc,
  ManufacturerDoc,
  NoteCardDoc,
  NoteGroupDoc,
  DemoLinkDoc,
  PasswordTokenDoc,
  ProductDoc,
  PurchaseDoc,
  ReservationDoc,
  RestaurantPlanDoc,
  RestaurantSettingsDoc,
  VoucherDoc,
  RuleDoc,
  SessionDoc,
  StockCategoryDoc,
  TicketDoc,
  TransactionDoc,
  UserDoc,
} from './documents';

/** Names of the data collections a user may have; `prefix` is put in front of each one. */
export function getCollections(db: Db, prefix = '') {
  const data = <T extends object>(name: string) => db.collection<T>(`${prefix}${name}`);
  return {
    lists: data<ListDoc>('lists'),
    items: data<ItemDoc>('items'),
    itemHistory: data<ItemHistoryDoc>('item_history'),
    events: data<EventDoc>('events'),
    dailyNotes: data<DailyNoteDoc>('daily_notes'),
    noteCards: data<NoteCardDoc>('note_cards'),
    noteGroups: data<NoteGroupDoc>('note_groups'),
    accounts: data<AccountDoc>('accounts'),
    transactions: data<TransactionDoc>('transactions'),
    categories: data<CategoryDoc>('categories'),
    rules: data<RuleDoc>('categorization_rules'),
    importBatches: data<ImportBatchDoc>('import_batches'),
    products: data<ProductDoc>('products'),
    stockCategories: data<StockCategoryDoc>('stock_categories'),
    tickets: data<TicketDoc>('tickets'),
    manufacturers: data<ManufacturerDoc>('manufacturers'),
    purchases: data<PurchaseDoc>('purchases'),
    vouchers: data<VoucherDoc>('vouchers'),
    cashCloses: data<CashCloseDoc>('cash_closes'),
    cashMovements: data<CashMovementDoc>('cash_movements'),
    restaurantPlans: data<RestaurantPlanDoc>('restaurant_plans'),
    restaurantSettings: data<RestaurantSettingsDoc>('restaurant_settings'),
    reservations: data<ReservationDoc>('reservations'),
    appointments: data<AppointmentDoc>('appointments'),
    appointmentClients: data<AppointmentClientDoc>('appointment_clients'),
    appointmentSettings: data<AppointmentSettingsDoc>('appointment_settings'),
    users: db.collection<UserDoc>('users'),
    sessions: db.collection<SessionDoc>('sessions'),
    credentials: db.collection<CredentialDoc>('credentials'),
    passwordTokens: db.collection<PasswordTokenDoc>('password_tokens'),
    // Not `demo_*`, which is the data of the demo account.
    demoLinks: db.collection<DemoLinkDoc>('access_links'),
    bookingPages: db.collection<BookingPageDoc>('booking_pages'),
    auditEvents: db.collection<AuditEventDoc>('audit_events'),
  };
}

export type Collections = ReturnType<typeof getCollections>;

export interface Database {
  client: MongoClient;
  db: Db;
  /** The main database: the users and sessions, and the data of the first user. */
  collections: Collections;
  /**
   * The collections holding one user's data: `dataPrefix` is the one saved on the user (missing =
   * the unprefixed ones of the first user). A prefix seen for the first time gets its indexes and
   * the default catalog.
   */
  forUser(dataPrefix?: string): Promise<Collections>;
  /**
   * Forgets that a prefix was opened, after its collections were dropped: if it is ever used again
   * it gets its indexes and catalog anew.
   */
  forgetUser(dataPrefix: string): void;
  close(): Promise<void>;
}

/** What a data prefix may look like: it goes straight into collection names, so it is checked. */
export const DATA_PREFIX = /^[a-z][a-z0-9]{0,23}_$/;

export async function connectDatabase(
  config: Pick<Config, 'mongoUri' | 'mongoDb'>,
): Promise<Database> {
  const client = new MongoClient(config.mongoUri, {
    // Single user: a small pool saves memory on the 4 GB server.
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 5_000,
  });
  await client.connect();
  const db = client.db(config.mongoDb);
  const collections = getCollections(db);
  const opened = new Map<string, Promise<Collections>>();

  async function open(prefix: string): Promise<Collections> {
    const own = getCollections(db, prefix);
    await ensureIndexes(own);
    await syncCatalog(own);
    return own;
  }

  return {
    client,
    db,
    collections,
    forUser: (dataPrefix) => {
      if (dataPrefix === undefined) return Promise.resolve(collections);
      if (!DATA_PREFIX.test(dataPrefix)) throw new Error(`Invalid data prefix: ${dataPrefix}`);
      let ready = opened.get(dataPrefix);
      if (!ready) {
        ready = open(dataPrefix);
        // A failed attempt is not kept: the next request tries again.
        ready.catch(() => opened.delete(dataPrefix));
        opened.set(dataPrefix, ready);
      }
      return ready;
    },
    forgetUser: (dataPrefix) => {
      opened.delete(dataPrefix);
    },
    close: () => client.close(),
  };
}
