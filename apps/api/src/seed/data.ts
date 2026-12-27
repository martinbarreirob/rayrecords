import {
  DEFAULT_CATEGORIES,
  DEFAULT_RULES,
  DEFAULT_TIME_ZONE,
  addDays,
  todayIn,
} from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import type { Collections } from '../db/client';
import type { AccountDoc, ImportBatchDoc, TransactionDoc } from '../db/documents';
import { prepareTransactions } from '../modules/expenses/prepare';
import { buildCash } from './cash';
import { buildCatalog } from './catalog';
import { buildRectifications } from './rectifications';
import { seedAppointments } from './appointments';
import { buildRestaurant } from './restaurant';
import { createRng } from './rng';
import { buildStock } from './stock';
import { buildVouchers } from './vouchers';
import { generateCheckingTransactions, withRunningBalance } from './transactions';

export interface SeedCounts {
  categories: number;
  rules: number;
  lists: number;
  items: number;
  history: number;
  events: number;
  notes: number;
  noteGroups: number;
  products: number;
  stockCategories: number;
  manufacturers: number;
  purchases: number;
  tickets: number;
  invoices: number;
  rectifications: number;
  vouchers: number;
  cashCloses: number;
  cashMovements: number;
  accounts: number;
  transactions: number;
  restaurantTables: number;
  appointments: number;
  reservations: number;
}

/**
 * Fills the data collections of `c` with the sample data (everything but the user). The collections
 * must be empty: callers wipe them first (the dev seeder drops the database; the demo CLI clears the
 * `demo_*` collections, including the default catalog created when they were opened).
 */
export async function seedData(c: Collections, now = new Date()): Promise<SeedCounts> {
  const today = todayIn(DEFAULT_TIME_ZONE, now);

  // Categories and rules
  await c.categories.insertMany(
    DEFAULT_CATEGORIES.map(({ key, ...rest }) => ({ _id: key, ...rest })),
  );
  await c.rules.insertMany(DEFAULT_RULES.map((rule) => ({ _id: new ObjectId(), ...rule })));

  // Lists, items and notes
  const catalog = buildCatalog(now, today);
  await c.lists.insertMany(catalog.lists);
  await c.items.insertMany(catalog.items);
  await c.itemHistory.insertMany(catalog.history);
  await c.events.insertMany(catalog.events);
  await c.noteGroups.insertMany(catalog.noteGroups);
  await c.noteCards.insertMany(catalog.noteCards);

  // Stock, sales and tickets (its own generator, so it does not shift the transactions)
  const stock = buildStock(now, createRng(2026));
  const { tickets } = stock;
  // Gift vouchers, an exchange, services, a void: what a till does besides selling.
  const vouchers = buildVouchers(stock, now);
  // The till: a close per past day of sales (it marks their tickets), today's left open.
  const cash = buildCash(tickets, now);
  // A few rectifying invoices today, one of them of a ticket an older close took in.
  const rectifications = buildRectifications(tickets, stock.products, cash.closes, now);
  await c.stockCategories.insertMany(stock.categories);
  await c.products.insertMany(stock.products);
  await c.manufacturers.insertMany(stock.manufacturers);
  await c.purchases.insertMany(stock.purchases);
  await c.tickets.insertMany([...tickets, ...rectifications]);
  await c.vouchers.insertMany(vouchers);
  if (cash.closes.length) await c.cashCloses.insertMany(cash.closes);
  await c.cashMovements.insertMany(cash.movements);

  // Restaurant: the room, default settings and reservations for today and tomorrow.
  const restaurant = await seedRestaurant(c, now);

  // Appointments: a hair salon with its services and an agenda around today.
  const salon = await seedAppointments(c, now);

  // Accounts and transactions
  const rng = createRng(42);
  const checkingRows = generateCheckingTransactions(today, rng);
  const openingDate = addDays(checkingRows[0]!.date, -1);

  const checking: AccountDoc = {
    _id: new ObjectId(),
    name: 'Cuenta',
    bank: 'Banco Demo',
    type: 'checking',
    currency: 'EUR',
    openingBalanceCents: 125_000,
    openingDate,
    archived: false,
    createdAt: now,
  };
  await c.accounts.insertOne(checking);

  const batch: ImportBatchDoc = {
    _id: new ObjectId(),
    fileName: 'extracto-demo.csv',
    imported: checkingRows.length,
    skipped: 0,
    createdAt: now,
  };
  await c.importBatches.insertOne(batch);

  const checkingDocs: TransactionDoc[] = prepareTransactions({
    accountId: checking._id,
    rows: withRunningBalance(checkingRows, checking.openingBalanceCents),
    rules: DEFAULT_RULES,
    importBatchId: batch._id,
  }).map((doc) => ({ _id: new ObjectId(), ...doc }));

  // A sample manual correction: the hardware store has no rule and is assigned to "hogar" by hand.
  const corrected = checkingDocs.find(
    (t) => t.category === null && t.description.includes('FERRETERIA'),
  );
  if (corrected) {
    corrected.category = 'hogar';
    corrected.categorySource = 'manual';
  }

  await c.transactions.insertMany(checkingDocs);

  return {
    categories: DEFAULT_CATEGORIES.length,
    rules: DEFAULT_RULES.length,
    lists: catalog.lists.length,
    items: catalog.items.length,
    history: catalog.history.length,
    events: catalog.events.length,
    notes: catalog.noteCards.length,
    noteGroups: catalog.noteGroups.length,
    products: stock.products.length,
    stockCategories: stock.categories.length,
    manufacturers: stock.manufacturers.length,
    purchases: stock.purchases.length,
    tickets: tickets.length,
    invoices: tickets.filter((ticket) => ticket.customer).length,
    rectifications: rectifications.length,
    vouchers: vouchers.length,
    cashCloses: cash.closes.length,
    cashMovements: cash.movements.length,
    accounts: 1,
    transactions: checkingDocs.length,
    restaurantTables: restaurant.plan.tables.length,
    reservations: restaurant.reservations.length,
    appointments: salon.appointments.length,
  };
}

/**
 * The sample restaurant into `c` (its collections must be empty): the room, default settings and
 * the reservations for today and tomorrow, which the API keeps moving to the current date.
 */
export async function seedRestaurant(c: Collections, now = new Date()) {
  const restaurant = buildRestaurant(now);
  await c.restaurantPlans.insertOne(restaurant.plan);
  await c.restaurantSettings.insertOne(restaurant.settings);
  await c.reservations.insertMany(restaurant.reservations);
  return restaurant;
}

export function formatSeedCounts(n: SeedCounts): string {
  return [
    `  categories:    ${n.categories}`,
    `  rules:         ${n.rules}`,
    `  lists:         ${n.lists}`,
    `  items:         ${n.items} (with ${n.history} history entries)`,
    `  events:        ${n.events} (the «Eventos» list)`,
    `  notes:         ${n.notes} (in ${n.noteGroups} group)`,
    `  products:      ${n.products} (in ${n.stockCategories} categories)`,
    `  manufacturers: ${n.manufacturers}`,
    `  purchases:     ${n.purchases}`,
    `  tickets:       ${n.tickets} (${n.invoices} with an invoice, ${n.rectifications} rectifying invoices)`,
    `  vouchers:      ${n.vouchers} (gift, exchange and compensation)`,
    `  cash closes:   ${n.cashCloses} (with ${n.cashMovements} cash movements)`,
    `  accounts:      ${n.accounts}`,
    `  transactions:  ${n.transactions}`,
    `  restaurant:    ${n.restaurantTables} tables, ${n.reservations} reservations (today and tomorrow)`,
    `  appointments:  ${n.appointments} (a hair salon, around today)`,
  ].join('\n');
}
