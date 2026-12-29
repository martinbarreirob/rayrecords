import type { Binary, ObjectId } from 'mongodb';
import type {
  Appointment,
  AppointmentSettings,
  Account,
  Address,
  AuditAction,
  AuditDetails,
  PasswordTokenPurpose,
  UserStatus,
  CalendarEvent,
  CashClose,
  CashCloseRevision,
  DateOnly,
  CashMovement,
  CashTotals,
  CategorizationRule,
  Category,
  DailyNote,
  DashboardTile,
  Item,
  List,
  ListTile,
  Manufacturer,
  NoteCard,
  NoteGroup,
  Product,
  Purchase,
  PurchaseLine,
  PurchaseStatus,
  StockCategory,
  ThemePreference,
  UserRole,
  VatRate,
  Ticket,
  TicketLine,
  TicketReturn,
  TicketSeries,
  Transaction,
  Plan,
  Reservation,
  RestaurantSettings,
} from '@rayrecords/shared';

/**
 * Document shapes in Mongo. They derive from the `@rayrecords/shared` DTOs and change only what
 * differs: `id` becomes `_id: ObjectId`, references are ObjectIds and timestamps are `Date`.
 * Calendar dates (`dueDate`, a note's `date`) stay as `YYYY-MM-DD` strings.
 */
type Timestamps = { createdAt: Date; updatedAt: Date };

export type ListDoc = Omit<List, 'id' | 'createdAt' | 'updatedAt'> & Timestamps & { _id: ObjectId };

export type ItemDoc = Omit<Item, 'id' | 'listId' | 'doneAt' | 'createdAt' | 'updatedAt'> &
  Timestamps & { _id: ObjectId; listId: ObjectId; doneAt?: Date };

/** A change made to an item (internal log, see `modules/items/history.ts`). */
export interface ItemHistoryDoc {
  _id?: ObjectId;
  itemId: ObjectId;
  listId: ObjectId;
  at: Date;
  type: 'created' | 'updated' | 'moved';
  changes: Record<string, { from: unknown; to: unknown }>;
}

export type EventDoc = Omit<CalendarEvent, 'id' | 'doneAt' | 'createdAt' | 'updatedAt'> &
  Timestamps & { _id: ObjectId; doneAt?: Date };

export type DailyNoteDoc = Omit<DailyNote, 'id' | 'createdAt' | 'updatedAt'> &
  Timestamps & { _id: ObjectId };

/**
 * `groupId` and `doneAt` are always stored (as `null`) so they can be filtered with an index. With
 * `itemId` the note is an entry of a list, which holds its text and state (see `note-cards/entry.ts`).
 */
export type NoteCardDoc = Omit<
  NoteCard,
  'id' | 'groupId' | 'doneAt' | 'listId' | 'itemId' | 'createdAt' | 'updatedAt'
> &
  Timestamps & { _id: ObjectId; groupId: ObjectId | null; doneAt: Date | null; itemId?: ObjectId };

export type NoteGroupDoc = Omit<NoteGroup, 'id' | 'createdAt' | 'updatedAt'> &
  Timestamps & { _id: ObjectId };

export type AccountDoc = Omit<Account, 'id' | 'createdAt'> & { _id: ObjectId; createdAt: Date };

/** `date` is UTC midnight (works with ranges and `$dateTrunc`); `month` is denormalized for grouping. */
export type TransactionDoc = Omit<Transaction, 'id' | 'accountId' | 'date' | 'importBatchId'> & {
  _id: ObjectId;
  accountId: ObjectId;
  date: Date;
  descriptionNorm: string;
  /** Merchant key (see `merchantKey`); `null` when there is none. Missing on pre-backfill data. */
  merchantKey?: string | null;
  /** sha256 of the transaction; with `accountId` it forms the unique dedup index. */
  hash: string;
  importBatchId?: ObjectId;
};

/** The category key is its `_id`, so it is unique without a separate index. */
export type CategoryDoc = Omit<Category, 'key' | 'icon' | 'color' | 'iconColor'> & {
  _id: string;
  /** Missing on categories saved before they had a look: the default one is shown. */
  icon?: string;
  color?: string;
  iconColor?: string;
};

export type RuleDoc = Omit<CategorizationRule, 'id'> & { _id: ObjectId };

/** `nameKey` is the name without accents or capitals: its unique index stops near-duplicates. */
export type StockCategoryDoc = Omit<StockCategory, 'id' | 'createdAt'> & {
  _id: ObjectId;
  nameKey: string;
  createdAt: Date;
};

/** `categoryId` is always stored (as `null`) so uncategorized products can be filtered. */
export type ProductDoc = Omit<
  Product,
  'id' | 'categoryId' | 'manufacturerId' | 'costCents' | 'vatRate' | 'createdAt' | 'updatedAt'
> &
  Timestamps & {
    _id: ObjectId;
    categoryId: ObjectId | null;
    /** Missing on products saved before manufacturers existed: it reads as `null`. */
    manufacturerId?: ObjectId | null;
    /** Missing on products saved before costs existed: it reads as 0. */
    costCents?: number;
    /** Missing on products saved before VAT rates existed: it reads as the default rate. */
    vatRate?: VatRate;
  };

/**
 * `nameKey` is the name without accents or capitals: its unique index stops near-duplicates. The
 * purchase count is not stored: it is counted when sent.
 */
export type ManufacturerDoc = Omit<
  Manufacturer,
  'id' | 'purchaseCount' | 'createdAt' | 'updatedAt'
> &
  Timestamps & { _id: ObjectId; nameKey: string };

/** Goods received. `number` is consecutive and unique; `date` stays a `YYYY-MM-DD` string. */
export type PurchaseDoc = Omit<
  Purchase,
  'id' | 'manufacturerId' | 'status' | 'lines' | 'createdAt'
> & {
  _id: ObjectId;
  /** Missing on purchases stored before they could stay open: those are closed. */
  status?: PurchaseStatus;
  manufacturerId: ObjectId | null;
  lines: (Omit<PurchaseLine, 'productId'> & { productId: ObjectId })[];
  createdAt: Date;
};

/**
 * A sale, or a rectifying invoice (`series: 'R'`). `number` is consecutive and unique within its
 * series; the lines copy the name and price of the moment.
 */
export type TicketDoc = Omit<
  Ticket,
  | 'id'
  | 'lines'
  | 'returns'
  | 'exchangeOf'
  | 'voucherIssued'
  | 'giftVouchers'
  | 'voidedAt'
  | 'rectifies'
  | 'rectifiedBy'
  | 'createdAt'
> & {
  _id: ObjectId;
  lines: (Omit<TicketLine, 'productId'> & { productId: ObjectId })[];
  /** Only on exchange tickets: what was given back. */
  returns?: (Omit<TicketReturn, 'productId'> & { productId: ObjectId })[];
  exchangeOf?: TicketRefDoc;
  /** Only on an exchange that left something in the customer's favour. */
  voucherIssued?: { code: string; amountCents: number; expiresAt: Date | null };
  /** Only on a ticket that sold gift vouchers: each with the code of its voucher. */
  giftVouchers?: { code: string; amountCents: number; expiresAt: Date | null }[];
  /** The appointment it charged; not in the API, it is there to undo and redo a void. */
  appointmentId?: ObjectId;
  /** Only on a voided ticket: when it was voided. */
  voidedAt?: Date;
  /** Only on a rectifying invoice (series R): the ticket it corrects, with its issue date. */
  rectifies?: TicketRefDoc & { createdAt: Date };
  /** Only on a rectified ticket: its rectifying invoices, oldest first. */
  rectifiedBy?: TicketRefDoc[];
  createdAt: Date;
};

/** Another ticket, by id and number, with its series when it is not a plain ticket. */
export interface TicketRefDoc {
  ticketId: ObjectId;
  number: number;
  series?: TicketSeries;
}

/** A voucher: a balance under a printed code, issued by an exchange, sold or given, and spent in later sales. */
export interface VoucherDoc {
  _id: ObjectId;
  code: string;
  amountCents: number;
  balanceCents: number;
  expiresAt: Date | null;
  /** `null` on a compensation voucher, made by hand with no ticket behind it. */
  issuedBy: { ticketId: ObjectId; number: number } | null;
  compensation?: { reason: string };
  /** Sold for money with the ticket of `issuedBy`. */
  gift?: true;
  redemptions: (TicketRefDoc & { amountCents: number; createdAt: Date })[];
  createdAt: Date;
  /** Voided: it no longer pays for anything. The balance stays as it was. */
  voidedAt?: Date;
}

/**
 * A cash close. Its totals are worked out from the tickets when it is made and kept as they were:
 * the tickets it took in carry its number (`cashClose`) and cannot change how they were paid.
 */
type CashTotalsDoc = Omit<CashTotals, 'firstAt' | 'lastAt'> & {
  firstAt: Date | null;
  lastAt: Date | null;
};

/**
 * A version of a close before it was reopened or its count corrected (`CashCloseRevision`), with
 * real dates.
 */
export type CashCloseRevisionDoc = Omit<
  CashCloseRevision,
  'totals' | 'createdAt' | 'correctedAt' | 'reopenedAt' | 'recountedAt'
> & {
  totals: CashTotalsDoc;
  counts: CashClose['counts'];
  createdAt: Date;
  correctedAt?: Date;
  reopenedAt?: Date;
  recountedAt?: Date;
};

export type CashCloseDoc = Omit<
  CashClose,
  | 'id'
  | 'since'
  | 'totals'
  | 'createdAt'
  | 'correctedAt'
  | 'reopenedAt'
  | 'revisions'
  | 'voidedLater'
> & {
  _id: ObjectId;
  since: Date | null;
  totals: CashTotalsDoc;
  createdAt: Date;
  /**
   * When its totals were last added up from its tickets, if not when it was made: closed again
   * after a reopening. Its tickets voided after this were counted in them (`voidedLater`); those
   * voided before were not.
   */
  ticketsAt?: Date;
  /** The last time it was closed again or its count corrected. */
  correctedAt?: Date;
  /** While it is reopened. */
  reopenedAt?: Date;
  revisions?: CashCloseRevisionDoc[];
};

/**
 * Cash put into or taken out of the drawer by hand. A close takes in the open ones and marks them
 * with its number (`cashClose`); from then on they cannot be deleted.
 */
export type CashMovementDoc = Omit<CashMovement, 'id' | 'createdAt'> & {
  _id: ObjectId;
  createdAt: Date;
};

export interface ImportBatchDoc {
  _id: ObjectId;
  accountId?: ObjectId;
  fileName: string;
  imported: number;
  skipped: number;
  createdAt: Date;
}

export interface UserDoc {
  _id: ObjectId;
  username: string;
  passwordHash: string;
  /**
   * Prefix of the collections holding this user's data (notes, lists, expenses, stock, sales), like
   * `demo_` for `demo_lists`. Missing for the first user, whose collections have no prefix. The
   * users and sessions are shared and never prefixed.
   */
  dataPrefix?: string;
  /**
   * An account to show the app with (see `seed/demo-accounts.ts`), which strangers use: it never
   * sends an email, and neither the account nor its public page can be changed.
   */
  demo?: boolean;
  /** Missing until the user picks one: the light theme is used. */
  theme?: ThemePreference;
  /** High contrast; missing means off. */
  contrast?: boolean;
  /** Missing means `user`. Granted from the administration area, the `set-role` CLI or the seeder. */
  role?: UserRole;
  /**
   * The sections of the app the account may use, for an admin too. Missing means every section of its
   * `services`, or everything for an admin (see `effectiveSections` in shared).
   */
  sections?: string[];
  /**
   * The services of the account. By themselves only in accounts older than the sections, where missing
   * means every one; otherwise written in step with `sections`.
   */
  services?: string[];
  /** Missing means `active`. A disabled account cannot sign in and has no sessions. */
  status?: UserStatus;
  /** Set by a temporary password from an admin: the API refuses almost everything until it changes. */
  mustChangePassword?: boolean;
  /** Consecutive failed logins; reset on success and when the account gets locked. */
  failedLogins?: number;
  /** Login refused (without checking the password) until this instant. */
  lockedUntil?: Date;
  /**
   * When the user last asked for a password reset from the login. Cleared when it is resolved: a
   * reset link or a temporary password from an admin, or a new password set by the user.
   */
  passwordResetRequestedAt?: Date;
  displayName?: string;
  /** Lowercased; unique among the users that have one (partial unique index). */
  email?: string;
  phone?: string;
  address?: Address;
  /** The admin's internal note: never returned to the user themself. */
  notes?: string;
  /**
   * The business that heads the receipts and brands the app. The logo is kept as the PNG bytes
   * (a third smaller than its base64) and sent back as a data URL; missing until it is set.
   */
  business?: {
    name: string;
    address: string;
    taxId: string;
    footer: string;
    /** Missing on accounts saved before gift receipts existed (read as the default). */
    giftDays?: number;
    giftNote?: string;
    voucherDays?: number;
    voucherNote?: string;
    logo?: Binary;
  };
  /** Arrangement of the lists screen; missing until the user arranges it. */
  listsLayout?: ListTile[];
  /** Arrangement of the management dashboard; missing or empty until the user arranges it. */
  dashboardLayout?: DashboardTile[];
  createdAt: Date;
  updatedAt?: Date;
  lastLoginAt?: Date;
  passwordChangedAt?: Date;
  /** The admin who created the account from the administration area. */
  createdBy?: ObjectId;
}

/** `_id` is the sha256 of the cookie token: the raw token is never stored. */
export interface SessionDoc {
  _id: string;
  userId: ObjectId;
  createdAt: Date;
  lastSeenAt: Date;
  /** TTL index: Mongo deletes the session once this date has passed. */
  expiresAt: Date;
  userAgent?: string;
  /** Opened with a demo link: it ends at `expiresAt`, which is never put off. */
  guest?: boolean;
  /**
   * An admin (the session's own user) viewing the app as `userId`: while it lasts the guard answers
   * every request as that user. It ends by hand, at its own `expiresAt`, or when the target can no
   * longer be viewed (disabled, made admin, deleted).
   */
  impersonation?: {
    userId: ObjectId;
    allowWrites: boolean;
    startedAt: Date;
    expiresAt: Date;
  };
}

/**
 * One-time link to choose a password (shared, unprefixed). `_id` is the sha256 of the token in the
 * link: the raw token is only ever shown to the admin who created it.
 */
export interface PasswordTokenDoc {
  _id: string;
  userId: ObjectId;
  purpose: PasswordTokenPurpose;
  /** TTL index: Mongo deletes the token once this date has passed. */
  expiresAt: Date;
  createdBy?: ObjectId;
  createdAt: Date;
  usedAt?: Date;
}

/**
 * A link that opens a demo account without a password (shared, unprefixed). `_id` is the sha256 of
 * the token in it, as in `PasswordTokenDoc`.
 */
export interface DemoLinkDoc {
  _id: string;
  userId: ObjectId;
  createdBy: ObjectId;
  createdAt: Date;
  /** The first time it was opened. From then on `expiresAt` is the end of the visit. */
  openedAt?: Date;
  /** TTL index: Mongo deletes the link once this date has passed. */
  expiresAt: Date;
}

/** What happened to the accounts (shared, unprefixed, kept a year). Never holds secrets. */
export interface AuditEventDoc {
  _id: ObjectId;
  at: Date;
  actorId?: ObjectId;
  actorUsername?: string;
  action: AuditAction;
  targetId?: ObjectId;
  targetUsername?: string;
  ip?: string;
  userAgent?: string;
  details?: AuditDetails;
}

/** Passkeys (WebAuthn). Collection reserved for later; not used yet. */
export interface CredentialDoc {
  _id: ObjectId;
  userId: ObjectId;
  credentialId: string;
  publicKey: string;
  counter: number;
  createdAt: Date;
}

/** A floor plan of the restaurant: the shared `PlanData` with Mongo identity and dates. */
export type RestaurantPlanDoc = Omit<Plan, 'id' | 'updatedAt'> & {
  _id: ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

/** The restaurant settings: a single document per user. */
export type RestaurantSettingsDoc = RestaurantSettings & { _id: 'settings'; updatedAt: Date };

/** The settings of the appointments: a single document per user. */
/** Only what the business has saved; `loadSettings` fills in the rest. */
export type AppointmentSettingsDoc = Partial<AppointmentSettings> & {
  _id: 'settings';
  /** Goes up with every change; missing until the first one. */
  version?: number;
  updatedAt: Date;
};

/**
 * An appointment or a blocked stretch of the agenda. `date` and `time` are the wall clock of the
 * business, like those of a reservation.
 */
export type AppointmentDoc = Omit<Appointment, 'id' | 'ticketId' | 'createdAt' | 'updatedAt'> & {
  _id: ObjectId;
  /**
   * The steps of the agenda it takes (`holdKeys`), under a unique index: two overlapping bookings
   * can never both be stored. Missing (never empty) when it takes none: cancelled, or put by hand
   * wholly over another one.
   */
  holds?: string[];
  /** `phoneKey` of the phone, to count what one client has booked. */
  phoneKey?: string;
  /**
   * The private link of the client, 256 random bits. Kept as it is, not hashed: each email needs
   * the link again, and it opens nothing but this very document.
   */
  token?: string;
  /** The day it was reminded for: moved to another one, it is reminded again. */
  remindedFor?: DateOnly;
  ticketId?: ObjectId;
  /**
   * Only on the sample ones: the Monday of the week they were laid out for. The API moves them on
   * start, by whole weeks, so there are always some around today (see `shiftSampleAppointments`).
   */
  sampleAnchor?: DateOnly;
  createdAt: Date;
  updatedAt: Date;
};

/** What the business notes down about a client; everything else is in their appointments. */
export interface AppointmentClientDoc {
  /** `clientKey`: the phone or, without one, the email. */
  _id: string;
  note: string;
  updatedAt: Date;
}

/** The public booking page of a user: shared data, found by its address without a session. */
export interface BookingPageDoc {
  _id: ObjectId;
  userId: ObjectId;
  /** The current address first, then the earlier ones, which still open the page. */
  slugs?: string[];
  enabled: boolean;
  name: string;
  intro: string;
  address: string;
  phone: string;
  email: string;
  /** Missing in a page saved before the privacy notice. */
  legalName?: string;
  taxId?: string;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * A reservation. `date` and `time` stay as `YYYY-MM-DD` and `HH:mm` of the restaurant (they are a
 * calendar day and a wall-clock time, not instants). `statusChangedAt` dates the last status change,
 * so "undo" only works on the same day.
 */
export type ReservationDoc = Omit<
  Reservation,
  'id' | 'createdAt' | 'updatedAt' | 'seatedAt' | 'finishedAt' | 'statusChangedAt'
> & {
  _id: ObjectId;
  createdAt: Date;
  updatedAt: Date;
  seatedAt?: Date;
  finishedAt?: Date;
  statusChangedAt?: Date;
  /**
   * Only on sample reservations (seeder, demo user): the day the sample was laid out for. The API
   * moves them on start so they keep falling on today and tomorrow (see `shiftSampleReservations`).
   * Real reservations never have it.
   */
  sampleAnchor?: DateOnly;
};
