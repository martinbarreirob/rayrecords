import type {
  AddPurchaseLine,
  UpdatePurchase,
  UpdatePurchaseLine,
  Business,
  AccountSummary,
  CalendarEntry,
  CalendarEvent,
  CaptureResponse,
  CreateEvent,
  UpdateEvent,
  Category,
  CategoryUsage,
  CreateCategory,
  ReviewApply,
  ReviewApplyResult,
  ReviewQueue,
  ReviewUndo,
  CategorizationRule,
  CreateAccount,
  CreateItem,
  CreateList,
  CreateManufacturer,
  CreateProduct,
  CreatePurchase,
  CreateRule,
  CreateStockCategory,
  CreateTicket,
  CashClose,
  CashClosesQuery,
  CashMovement,
  CreateCashClose,
  CreateCashMovement,
  CreateCompensationVoucher,
  CurrentCash,
  Dashboard,
  DashboardLayout,
  ImportBatch,
  ImportResult,
  Item,
  List,
  ListLabel,
  ListsLayout,
  LoginInput,
  Manufacturer,
  MonthlyCategoryTotal,
  CreateNoteCard,
  CreateNoteGroup,
  MoveItem,
  MoveNoteCards,
  NoteBoard,
  NoteCard,
  NoteGroup,
  Product,
  ProductSales,
  Purchase,
  SetTransactionCategory,
  StockCategory,
  Ticket,
  TicketSeries,
  TicketState,
  Transaction,
  TransactionPage,
  TransactionQuery,
  UpdateItem,
  UpdateList,
  UpdateManufacturer,
  UpdateNoteCard,
  UpdateNoteGroup,
  UpdateProduct,
  UpdateRule,
  UpdateCategory,
  UpdateStockCategory,
  UpdateTicket,
  VoidTicket,
  Voucher,
  VouchersQuery,
  RecountCashClose,
  ReopenCashClose,
  UpdateUser,
  User,
  AccountProfile,
  AdminCreateUser,
  AdminCreateUserResponse,
  AdminResetLinkResponse,
  AdminUpdateUser,
  AdminUserDetail,
  AdminUserSummary,
  AdminUsersQuery,
  AuditPage,
  ChangePasswordInput,
  PasswordResetRequestInfo,
  PasswordLink,
  PasswordTokenInfo,
  SessionInfo,
  SessionsClosed,
  AdminSessionsClosed,
  UpdateProfile,
  AssignInput,
  AssignResponse,
  Availability,
  AvailabilityQuery,
  CreateReservationInput,
  DuplicatePlanInput,
  LayoutSuggestionDto,
  LayoutSuggestionInput,
  Plan,
  PlanInput,
  Reservation,
  ReservationStatus,
  ReservationStatusResult,
  ReservationsQuery,
  RestaurantSettings,
  RestaurantSettingsInput,
  UpdateReservationInput,
  ExportPreview,
  ExportRequest,
  Appointment,
  AppointmentCharge,
  AppointmentClient,
  AppointmentSettings,
  AppointmentSettingsState,
  AppointmentStatus,
  AppointmentsQuery,
  BookingPage,
  BookingPrivacy,
  CloseDays,
  ClosedDays,
  CreateAppointment,
  FreeDay,
  FreeTimesQuery,
  PublicAppointment,
  PublicBooking,
  PublicBookingPage,
  PublicBookingResult,
  UpdateAppointment,
} from '@rayrecords/shared';
import type { Observable } from 'rxjs';

/** Filters for the item list. */
export interface ItemFilters {
  tag?: string;
  q?: string;
  done?: boolean;
}

export interface TicketsQuery {
  limit?: number;
  from?: string;
  to?: string;
  /** `true` keeps the tickets made out to a customer, `false` the rest. */
  invoice?: boolean;
  /** Exact numbers (the same one of each year): of plain tickets, or of the `series` given. */
  number?: readonly number[];
  /** Only the documents of a series (`R`: the rectifying invoices). */
  series?: TicketSeries;
  /** The tickets a cash close took in. */
  close?: number;
  /** Open (waiting for a close), closed or voided. */
  state?: TicketState;
}

/** Filters of the audit log; `before` is the `nextCursor` of the page already shown. */
export interface AuditFilters {
  userId?: string;
  action?: string;
  /** Days (YYYY-MM-DD), both included. */
  from?: string;
  to?: string;
  limit?: number;
  before?: string;
}

export interface PurchasesQuery {
  limit?: number;
  from?: string;
  to?: string;
  /** Only the purchases of this manufacturer. */
  manufacturer?: string;
}

/**
 * Contract between the UI and the data. Screens depend on this abstract class, never on
 * HttpClient, so the implementation can be swapped (for example an in-memory adapter for a
 * public demo without a backend) without touching any screen.
 */
export abstract class ApiClient {
  abstract login(input: LoginInput): Observable<User>;
  abstract logout(): Observable<void>;
  /** Current session user; fails with 401 when there is no session. */
  abstract me(): Observable<User>;
  /** Saves the user's own preferences (theme, high contrast) in the account. */
  abstract updateMe(input: UpdateUser): Observable<User>;
  /** The business of the account: receipt texts and the logo (a PNG data URL, empty for none). */
  abstract business(): Observable<Business>;
  abstract saveBusiness(business: Business): Observable<Business>;

  abstract lists(): Observable<List[]>;
  abstract createList(input: CreateList): Observable<List>;
  abstract updateList(id: string, input: UpdateList): Observable<List>;
  /** Keeps a label in the list, or changes the colour of the one with that name. */
  abstract saveListLabel(id: string, label: ListLabel): Observable<List>;
  /** Archived lists, most recently edited first. */
  abstract archivedLists(): Observable<List[]>;
  /** Deletes the list with its items (and their history). */
  abstract deleteList(id: string): Observable<void>;
  /** Order and size of the tiles of the lists screen; empty until the user arranges them. */
  abstract listsLayout(): Observable<ListsLayout>;
  abstract saveListsLayout(layout: ListsLayout): Observable<ListsLayout>;

  abstract items(listId: string, filters?: ItemFilters): Observable<Item[]>;
  abstract createItem(input: CreateItem): Observable<Item>;
  abstract updateItem(id: string, input: UpdateItem): Observable<Item>;
  abstract moveItem(id: string, input: MoveItem): Observable<Item>;
  abstract deleteItem(id: string): Observable<void>;

  /** Notes canvas: cards and groups (without the ones done more than 24 h ago). */
  abstract noteBoard(): Observable<NoteBoard>;
  /** Done more than 24 h ago, hidden from the canvas. */
  abstract doneNoteCards(): Observable<NoteCard[]>;
  /** Without `x`/`y` the server picks the first free spot. */
  abstract createNoteCard(input: CreateNoteCard): Observable<NoteCard>;
  abstract updateNoteCard(id: string, input: UpdateNoteCard): Observable<NoteCard>;
  abstract moveNoteCards(input: MoveNoteCards): Observable<NoteCard[]>;
  abstract deleteNoteCard(id: string): Observable<void>;
  abstract createNoteGroup(input: CreateNoteGroup): Observable<NoteGroup>;
  abstract updateNoteGroup(id: string, input: UpdateNoteGroup): Observable<NoteGroup>;
  /** Dissolves the group and returns its cards, now loose. */
  abstract deleteNoteGroup(id: string, withNotes?: boolean): Observable<NoteCard[]>;

  abstract capture(text: string): Observable<CaptureResponse>;

  /** Dated list items plus the calendar's own events. */
  abstract calendar(from: string, to: string): Observable<CalendarEntry[]>;
  /** Every event, soonest first. */
  abstract events(): Observable<CalendarEvent[]>;
  /** Events live only in the calendar and need no list. */
  abstract createEvent(input: CreateEvent): Observable<CalendarEvent>;
  abstract updateEvent(id: string, input: UpdateEvent): Observable<CalendarEvent>;
  abstract deleteEvent(id: string): Observable<void>;

  abstract accounts(): Observable<AccountSummary[]>;
  abstract createAccount(input: CreateAccount): Observable<AccountSummary>;

  abstract categories(): Observable<Category[]>;
  /** Without a `key` the server makes one from the name. */
  abstract createCategory(input: CreateCategory): Observable<Category>;
  /** Partial: the name, the icon or either color. */
  abstract updateCategory(key: string, input: UpdateCategory): Observable<Category>;
  /** Transactions per category key (categories with none are left out). */
  abstract categoryUsage(): Observable<CategoryUsage>;
  abstract deleteCategory(key: string): Observable<void>;

  abstract rules(): Observable<CategorizationRule[]>;
  abstract createRule(input: CreateRule): Observable<CategorizationRule>;
  abstract updateRule(id: string, input: UpdateRule): Observable<CategorizationRule>;
  abstract deleteRule(id: string): Observable<void>;
  /** Reapplies the rules to uncategorized movements; returns how many changed. */
  abstract applyRules(): Observable<{ updated: number }>;

  abstract transactions(query: Partial<TransactionQuery>): Observable<TransactionPage>;
  abstract setCategory(id: string, input: SetTransactionCategory): Observable<Transaction>;

  /** Uploads a CSV statement; with `dryRun` it only returns the preview. */
  abstract importStatement(
    accountId: string,
    file: File,
    dryRun: boolean,
  ): Observable<ImportResult>;
  abstract imports(): Observable<ImportBatch[]>;
  abstract undoImport(id: string): Observable<{ deleted: number }>;

  /** Review queue: uncategorized movements grouped by merchant, largest amount first. */
  abstract reviewQueue(limit?: number): Observable<ReviewQueue>;
  /** Only the number of uncategorized movements (for the tab counter). */
  abstract reviewPending(): Observable<{ pendingTransactions: number }>;
  abstract reviewApply(input: ReviewApply): Observable<ReviewApplyResult>;
  abstract reviewUndo(input: ReviewUndo): Observable<{ reverted: number }>;

  abstract summary(params: {
    from: string;
    to: string;
    accountId?: string;
    type?: 'expense' | 'income';
  }): Observable<MonthlyCategoryTotal[]>;

  /** The whole stock, sorted by name. */
  abstract products(): Observable<Product[]>;
  abstract createProduct(input: CreateProduct): Observable<Product>;
  /** `null` in `sku` or `notes` clears the field. */
  abstract updateProduct(id: string, input: UpdateProduct): Observable<Product>;
  abstract deleteProduct(id: string): Observable<void>;

  abstract stockCategories(): Observable<StockCategory[]>;
  abstract createStockCategory(input: CreateStockCategory): Observable<StockCategory>;
  /** Partial: the name, the icon or either color. */
  abstract updateStockCategory(id: string, input: UpdateStockCategory): Observable<StockCategory>;
  /** Its products stay, without a category. */
  abstract deleteStockCategory(id: string): Observable<void>;

  /** Turns a cart into a ticket and takes the units out of the stock; 409 if there is not enough. */
  abstract createTicket(input: CreateTicket): Observable<Ticket>;
  /**
   * Newest first; the server caps `limit` at 5000 (the screen asks for 200, an export for all of
   * a range). `from` and `to` are days (`YYYY-MM-DD`, both included) in the app's time zone.
   */
  abstract tickets(query?: TicketsQuery): Observable<Ticket[]>;
  /** The ticket a customer brings: by its number (of each year) or its gift code (`RG-…`). */
  abstract lookUpTickets(
    by: { number: readonly number[] } | { giftCode: string },
  ): Observable<Ticket[]>;
  /**
   * Makes a ticket out to a customer (an invoice was asked for) or removes them with `null`, makes
   * it a gift, or corrects how it was paid: the method, or a voucher forgotten at the till (409
   * once a cash close took it in).
   */
  abstract updateTicket(id: string, input: UpdateTicket): Observable<Ticket>;
  /**
   * Voids a ticket, with its number typed again as the confirmation (409 once a cash close took it
   * in, on an exchange ticket, on one with units given back or on one with rectifying invoices).
   */
  abstract voidTicket(id: string, input: VoidTicket): Observable<Ticket>;
  /**
   * Undoes the void of a ticket: it counts again and its units leave the stock again (409 without
   * the stock, or when the voucher it was paid with no longer has the balance).
   */
  abstract reopenTicket(id: string): Observable<Ticket>;
  /** A voucher by its printed code (however it was typed), to show its balance before using it. */
  abstract voucher(code: string): Observable<Voucher>;
  /** The vouchers, newest first: every one, the compensation ones or those exchanges left. */
  abstract vouchers(query?: VouchersQuery): Observable<Voucher[]>;
  /**
   * A compensation voucher: given to a customer at no charge, so what it pays for is not a sale in
   * the cash close. It lasts the shop's voucher days, like any other.
   */
  abstract createCompensationVoucher(input: CreateCompensationVoucher): Observable<Voucher>;
  /** Voids a voucher for good; `code` is its code typed again (400 if it is another's). */
  abstract voidVoucher(id: string, code: string): Observable<Voucher>;
  /** Units sold per product over every ticket, best seller first. */
  abstract topProducts(): Observable<ProductSales[]>;

  /** The till now: the tickets since the last close added up, and the float it left. */
  abstract currentCash(): Observable<CurrentCash>;
  /** The cash closes, newest first: a page (`limit`, `before` a number) of some days or of all. */
  abstract cashCloses(query?: CashClosesQuery): Observable<CashClose[]>;
  /** The cash put in or taken out of the drawer since the last close, oldest first. */
  abstract cashMovements(): Observable<CashMovement[]>;
  abstract createCashMovement(input: CreateCashMovement): Observable<CashMovement>;
  /** Only while the till is open (409 once a close took it in). */
  abstract deleteCashMovement(id: string): Observable<void>;
  /**
   * Closes the till: the tickets still open (but those in `exclude`) are taken in and can no
   * longer change their payment. With the last close reopened, that close is saved again.
   */
  abstract createCashClose(input: CreateCashClose): Observable<CashClose>;
  /** Reopens the last close: its tickets and movements are open again until the till is closed. */
  abstract reopenCashClose(id: string, input: ReopenCashClose): Observable<CashClose>;
  /**
   * Undoes the reopening of the last close: it is left as it was, and the withdrawal the reopening
   * added is gone (409 when its tickets or movements changed meanwhile).
   */
  abstract undoReopenCashClose(id: string): Observable<CashClose>;
  /** Corrects the count of the last close without reopening it; it keeps its tickets and date. */
  abstract recountCashClose(id: string, input: RecountCashClose): Observable<CashClose>;

  /** Who the shop buys from, sorted by name. */
  abstract manufacturers(): Observable<Manufacturer[]>;
  abstract createManufacturer(input: CreateManufacturer): Observable<Manufacturer>;
  /** `null` clears an optional field. */
  abstract updateManufacturer(id: string, input: UpdateManufacturer): Observable<Manufacturer>;
  /** Its products stay, without a manufacturer; its purchases keep its name. */
  abstract deleteManufacturer(id: string): Observable<void>;

  /** Goods received, newest first; `from` and `to` are the days they arrived. */
  abstract purchases(query?: PurchasesQuery): Observable<Purchase[]>;
  abstract purchase(id: string): Observable<Purchase>;
  /** Opens a purchase (usually empty); any lines given go into the stock at once. */
  abstract createPurchase(input: CreatePurchase): Observable<Purchase>;
  /** Its manufacturer, day, delivery note, notes or status; `null` clears an optional field. */
  abstract updatePurchase(id: string, input: UpdatePurchase): Observable<Purchase>;
  /** One more product on an open purchase: its units go into the stock right away. */
  abstract addPurchaseLine(id: string, input: AddPurchaseLine): Observable<Purchase>;
  /** Corrects a line; the stock follows the difference. 409 if the units were sold meanwhile. */
  abstract updatePurchaseLine(
    id: string,
    productId: string,
    input: UpdatePurchaseLine,
  ): Observable<Purchase>;
  /** Takes a product off an open purchase and its units out of the stock. */
  abstract removePurchaseLine(id: string, productId: string): Observable<Purchase>;
  /** Undoes a purchase and takes its units back out; 409 if some were already sold. */
  abstract deletePurchase(id: string): Observable<void>;

  /** The dashboard of the business, with the services of the user, for the last 7, 30 or 90 days. */
  abstract dashboard(days: number): Observable<Dashboard>;
  /** The arrangement of the dashboard; no tiles means the default one. */
  abstract dashboardLayout(): Observable<DashboardLayout>;
  abstract saveDashboardLayout(layout: DashboardLayout): Observable<DashboardLayout>;

  // --- Own account ---------------------------------------------------------------------------

  /** The signed-in user's profile: contact data, role, services and dates. */
  abstract profile(): Observable<AccountProfile>;
  /** Changes the contact data; `null` clears a field. 409 `email_taken` if another account has it. */
  abstract updateProfile(input: UpdateProfile): Observable<AccountProfile>;
  /** Changes the own password; the other sessions are closed, this one stays. */
  abstract changePassword(input: ChangePasswordInput): Observable<void>;
  abstract sessions(): Observable<SessionInfo[]>;
  /** Closes another session of the user (the current one is closed by logging out). */
  abstract revokeSession(id: string): Observable<void>;
  abstract revokeOtherSessions(): Observable<SessionsClosed>;

  // --- One-time password links (public) -------------------------------------------------------

  /** Who the link is for; 404 if unknown, 410 if used or expired. */
  abstract passwordTokenInfo(token: string): Observable<PasswordTokenInfo>;
  /** Sets the password with the link; it does not sign in. */
  abstract setPasswordWithToken(token: string, password: string): Observable<void>;
  /** Signs in to a demo account with a link of an admin; 410 when it no longer works. */
  abstract openDemoLink(token: string): Observable<User>;
  /** «¿Has olvidado la contraseña?»: asks an admin for a link. Same answer whether or not it exists. */
  abstract requestPasswordReset(username: string): Observable<void>;

  // --- Administration (admins only) ------------------------------------------------------------

  abstract adminUsers(query?: AdminUsersQuery): Observable<AdminUserSummary[]>;
  abstract adminUser(id: string): Observable<AdminUserDetail>;
  /** The pending «forgot password» requests of active accounts, newest first. */
  abstract passwordResetRequests(): Observable<PasswordResetRequestInfo[]>;
  /** In invite mode the answer carries the link to send, shown only this once. */
  abstract createUser(input: AdminCreateUser): Observable<AdminCreateUserResponse>;
  abstract updateUser(id: string, input: AdminUpdateUser): Observable<AdminUserDetail>;
  /** Deletes the account and its data; `confirmUsername` must repeat its username. */
  abstract deleteUser(id: string, confirmUsername: string): Observable<void>;
  abstract unlockUser(id: string): Observable<AdminUserDetail>;
  /** A new reset link (earlier unused ones stop working), with the account as it is now. */
  abstract resetLink(id: string): Observable<AdminResetLinkResponse>;
  /** A link that opens a demo account without a password. */
  abstract createDemoLink(id: string): Observable<PasswordLink>;
  /**
   * A temporary password the user must change when signing in; their sessions are closed. Answers
   * the account as it is now.
   */
  abstract setTemporaryPassword(id: string, password: string): Observable<AdminUserDetail>;
  abstract revokeUserSessions(id: string): Observable<AdminSessionsClosed>;
  /**
   * Starts viewing the app as the user (read-only unless `allowWrites`): from then on the session
   * answers as them. Answers the user as the app will see them.
   */
  abstract impersonate(id: string, allowWrites: boolean): Observable<User>;
  /** Ends viewing the app as another user; answers the admin. Harmless when none is going on. */
  abstract stopImpersonation(): Observable<User>;
  /** The audit log, newest first, one page at a time. */
  abstract audit(query?: AuditFilters): Observable<AuditPage>;

  // Restaurant (management service): floor plans, settings, reservations and the planner.
  /** The plans, the default one first. */
  abstract restaurantPlans(): Observable<Plan[]>;
  /** A new plan (the first one becomes the default); hard errors answer 400 `plan_invalid`. */
  abstract createRestaurantPlan(input: PlanInput): Observable<Plan>;
  /** Replaces the whole plan. */
  abstract saveRestaurantPlan(id: string, input: PlanInput): Observable<Plan>;
  /** Never the last plan (409 `last_plan`). */
  abstract deleteRestaurantPlan(id: string): Observable<void>;
  abstract makeDefaultRestaurantPlan(id: string): Observable<Plan>;
  /** A copy, or with `fromSuggestion` the layout suggested for that service. */
  abstract duplicateRestaurantPlan(id: string, input: DuplicatePlanInput): Observable<Plan>;
  abstract restaurantSettings(): Observable<RestaurantSettings>;
  abstract saveRestaurantSettings(input: RestaurantSettingsInput): Observable<RestaurantSettings>;
  abstract reservations(query?: ReservationsQuery): Observable<Reservation[]>;
  abstract createReservation(input: CreateReservationInput): Observable<Reservation>;
  /** Tables given by hand answer 409 `table_busy` (with `conflict`) or `capacity_mismatch`. */
  abstract updateReservation(id: string, input: UpdateReservationInput): Observable<Reservation>;
  /** Only pending or cancelled ones (409 `cannot_delete` otherwise). */
  abstract deleteReservation(id: string): Observable<void>;
  /** A status change or `undo`; the result may carry a `warning` (it came back without tables). */
  abstract setReservationStatus(
    id: string,
    status: ReservationStatus | 'undo',
  ): Observable<ReservationStatusResult>;
  abstract availability(query: AvailabilityQuery): Observable<Availability>;
  abstract assignTables(input: AssignInput): Observable<AssignResponse>;
  abstract layoutSuggestion(input: LayoutSuggestionInput): Observable<LayoutSuggestionDto>;

  // Appointments: the agenda, its settings and the public page of the business.
  abstract appointmentSettings(): Observable<AppointmentSettingsState>;
  /**
   * Changes only the parts sent, worked out from the settings of `version`: 409 `settings_changed`
   * when they are no longer those; 400 `settings_invalid` says which hours do not fit.
   */
  abstract saveAppointmentSettings(
    parts: Partial<AppointmentSettings>,
    version: number,
  ): Observable<AppointmentSettingsState>;
  abstract appointmentsPage(): Observable<BookingPage>;
  /** Whether no other business has that address. */
  abstract isBookingSlugFree(slug: string): Observable<boolean>;
  /** 409 `slug_taken` when another business has that address. */
  abstract saveAppointmentsPage(input: BookingPage): Observable<BookingPage>;
  abstract appointments(query: AppointmentsQuery): Observable<Appointment[]>;
  /** 409 `slot_busy` over another one, unless `force`. */
  abstract createAppointment(input: CreateAppointment): Observable<Appointment>;
  abstract updateAppointment(id: string, input: UpdateAppointment): Observable<Appointment>;
  abstract setAppointmentStatus(id: string, status: AppointmentStatus): Observable<Appointment>;
  /** Closes days and, if asked, cancels what was still to come on them. */
  abstract closeDays(input: CloseDays): Observable<ClosedDays>;
  /** Only a block; an appointment is cancelled instead. */
  abstract deleteAppointmentBlock(id: string): Observable<void>;
  /** What the till needs to charge it: 409 when it cannot, saying why. */
  abstract appointmentCharge(id: string): Observable<AppointmentCharge>;
  /** Whoever has booked, the latest first. */
  abstract appointmentClients(): Observable<AppointmentClient[]>;
  /** The appointments of a client, newest first. */
  abstract appointmentClient(id: string): Observable<Appointment[]>;
  /** The note as saved. */
  abstract saveClientNote(id: string, note: string): Observable<string>;
  /** Erases their data; 409 `has_appointments` while they have one to come. */
  abstract eraseClient(id: string): Observable<void>;

  // The public booking page: no session.
  abstract bookingPage(slug: string): Observable<PublicBookingPage>;
  abstract bookingPrivacy(slug: string): Observable<BookingPrivacy>;
  /** The days with free time for a service, and the times of each. */
  abstract freeTimes(slug: string, query: FreeTimesQuery): Observable<FreeDay[]>;
  /** 409 `time_taken` when someone else got there first. */
  abstract book(slug: string, input: PublicBooking): Observable<PublicBookingResult>;
  abstract bookedAppointment(slug: string, token: string): Observable<PublicAppointment>;
  abstract cancelBooked(slug: string, token: string): Observable<PublicAppointment>;

  /* Exports, common to every service (docs/EXPORTS.md). */

  /** What a selection holds: the figures and checks of the period and the first rows of each block. */
  abstract exportPreview(request: ExportRequest): Observable<ExportPreview>;
  /** The file, or the ZIP, as the server writes it. */
  abstract exportFile(request: ExportRequest): Observable<Blob>;
}
