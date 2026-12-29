import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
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
  AddPurchaseLine,
  UpdatePurchase,
  UpdatePurchaseLine,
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
import { map, type Observable } from 'rxjs';
import {
  ApiClient,
  type AuditFilters,
  type ItemFilters,
  type PurchasesQuery,
  type TicketsQuery,
} from './api-client';

/** A query as URL parameters: every field that has a value, as text; empty ones are left out. */
function toParams(query: object): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params = params.set(key, String(value));
  }
  return params;
}

/**
 * An export request as its query string (the lists joined by commas). Written here rather than
 * imported, so the catalogue of exports stays out of the initial bundle and loads with its page.
 */
function exportParams(request: ExportRequest): HttpParams {
  const { blocks, formats, ...rest } = request;
  return toParams({
    ...rest,
    blocks: blocks.join(','),
    ...(formats && { formats: formats.join(',') }),
  });
}

/**
 * Implementation against the real API. Types come from `@rayrecords/shared`; the server validates
 * with the same schemas, so the client does not need to load Zod.
 */
/** The API address of a client's own appointment; `/calendar.ics` after it is its calendar file. */
export function bookedUrl(slug: string, token: string): string {
  return `/api/book/${encodeURIComponent(slug)}/appointments/${encodeURIComponent(token)}`;
}

@Injectable()
export class HttpApiClient extends ApiClient {
  private readonly http = inject(HttpClient);

  override login(input: LoginInput): Observable<User> {
    return this.http.post<User>('/api/auth/login', input);
  }

  override logout(): Observable<void> {
    return this.http.post<null>('/api/auth/logout', {}).pipe(map(() => undefined));
  }

  override me(): Observable<User> {
    return this.http.get<User>('/api/auth/me');
  }

  override updateMe(input: UpdateUser): Observable<User> {
    return this.http.patch<User>('/api/auth/me', input);
  }

  override business(): Observable<Business> {
    return this.http.get<Business>('/api/business');
  }

  override saveBusiness(business: Business): Observable<Business> {
    return this.http.put<Business>('/api/business', business);
  }

  override lists(): Observable<List[]> {
    return this.http.get<List[]>('/api/lists');
  }

  override createList(input: CreateList): Observable<List> {
    return this.http.post<List>('/api/lists', input);
  }

  override updateList(id: string, input: UpdateList): Observable<List> {
    return this.http.patch<List>(`/api/lists/${id}`, input);
  }

  override saveListLabel(id: string, label: ListLabel): Observable<List> {
    return this.http.put<List>(`/api/lists/${id}/labels`, label);
  }

  override archivedLists(): Observable<List[]> {
    return this.http.get<List[]>('/api/lists', { params: { archived: 'true' } });
  }

  override deleteList(id: string): Observable<void> {
    return this.http.delete<null>(`/api/lists/${id}`).pipe(map(() => undefined));
  }

  override listsLayout(): Observable<ListsLayout> {
    return this.http.get<ListsLayout>('/api/lists/layout');
  }

  override saveListsLayout(layout: ListsLayout): Observable<ListsLayout> {
    return this.http.put<ListsLayout>('/api/lists/layout', layout);
  }

  override items(listId: string, filters: ItemFilters = {}): Observable<Item[]> {
    let params = new HttpParams();
    if (filters.tag) params = params.set('tag', filters.tag);
    if (filters.q) params = params.set('q', filters.q);
    if (filters.done !== undefined) params = params.set('done', String(filters.done));
    return this.http.get<Item[]>(`/api/lists/${listId}/items`, { params });
  }

  override createItem(input: CreateItem): Observable<Item> {
    return this.http.post<Item>('/api/items', input);
  }

  override updateItem(id: string, input: UpdateItem): Observable<Item> {
    return this.http.patch<Item>(`/api/items/${id}`, input);
  }

  override moveItem(id: string, input: MoveItem): Observable<Item> {
    return this.http.post<Item>(`/api/items/${id}/move`, input);
  }

  override deleteItem(id: string): Observable<void> {
    return this.http.delete<null>(`/api/items/${id}`).pipe(map(() => undefined));
  }

  override noteBoard(): Observable<NoteBoard> {
    return this.http.get<NoteBoard>('/api/note-cards');
  }

  override doneNoteCards(): Observable<NoteCard[]> {
    return this.http.get<NoteCard[]>('/api/note-cards/done');
  }

  override createNoteCard(input: CreateNoteCard): Observable<NoteCard> {
    return this.http.post<NoteCard>('/api/note-cards', input);
  }

  override updateNoteCard(id: string, input: UpdateNoteCard): Observable<NoteCard> {
    return this.http.patch<NoteCard>(`/api/note-cards/${id}`, input);
  }

  override moveNoteCards(input: MoveNoteCards): Observable<NoteCard[]> {
    return this.http.patch<NoteCard[]>('/api/note-cards', input);
  }

  override deleteNoteCard(id: string): Observable<void> {
    return this.http.delete<null>(`/api/note-cards/${id}`).pipe(map(() => undefined));
  }

  override createNoteGroup(input: CreateNoteGroup): Observable<NoteGroup> {
    return this.http.post<NoteGroup>('/api/note-groups', input);
  }

  override updateNoteGroup(id: string, input: UpdateNoteGroup): Observable<NoteGroup> {
    return this.http.patch<NoteGroup>(`/api/note-groups/${id}`, input);
  }

  override deleteNoteGroup(id: string, withNotes = false): Observable<NoteCard[]> {
    return this.http.delete<NoteCard[]>(`/api/note-groups/${id}`, {
      params: withNotes ? { notes: true } : {},
    });
  }

  override capture(text: string): Observable<CaptureResponse> {
    return this.http.post<CaptureResponse>('/api/capture', { text });
  }

  override calendar(from: string, to: string): Observable<CalendarEntry[]> {
    return this.http.get<CalendarEntry[]>('/api/calendar', { params: { from, to } });
  }

  override events(): Observable<CalendarEvent[]> {
    return this.http.get<CalendarEvent[]>('/api/events');
  }

  override createEvent(input: CreateEvent): Observable<CalendarEvent> {
    return this.http.post<CalendarEvent>('/api/events', input);
  }

  override updateEvent(id: string, input: UpdateEvent): Observable<CalendarEvent> {
    return this.http.patch<CalendarEvent>(`/api/events/${id}`, input);
  }

  override deleteEvent(id: string): Observable<void> {
    return this.http.delete<null>(`/api/events/${id}`).pipe(map(() => undefined));
  }

  override accounts(): Observable<AccountSummary[]> {
    return this.http.get<AccountSummary[]>('/api/accounts');
  }

  override createAccount(input: CreateAccount): Observable<AccountSummary> {
    return this.http.post<AccountSummary>('/api/accounts', input);
  }

  override categories(): Observable<Category[]> {
    return this.http.get<Category[]>('/api/categories');
  }

  override createCategory(input: CreateCategory): Observable<Category> {
    return this.http.post<Category>('/api/categories', input);
  }

  override updateCategory(key: string, input: UpdateCategory): Observable<Category> {
    return this.http.patch<Category>(`/api/categories/${key}`, input);
  }

  override categoryUsage(): Observable<CategoryUsage> {
    return this.http.get<CategoryUsage>('/api/categories/usage');
  }

  override deleteCategory(key: string): Observable<void> {
    return this.http.delete<null>(`/api/categories/${key}`).pipe(map(() => undefined));
  }

  override rules(): Observable<CategorizationRule[]> {
    return this.http.get<CategorizationRule[]>('/api/rules');
  }

  override createRule(input: CreateRule): Observable<CategorizationRule> {
    return this.http.post<CategorizationRule>('/api/rules', input);
  }

  override updateRule(id: string, input: UpdateRule): Observable<CategorizationRule> {
    return this.http.patch<CategorizationRule>(`/api/rules/${id}`, input);
  }

  override deleteRule(id: string): Observable<void> {
    return this.http.delete<null>(`/api/rules/${id}`).pipe(map(() => undefined));
  }

  override applyRules(): Observable<{ updated: number }> {
    return this.http.post<{ updated: number }>('/api/rules/apply', {});
  }

  override transactions(query: Partial<TransactionQuery>): Observable<TransactionPage> {
    return this.http.get<TransactionPage>('/api/transactions', { params: toParams(query) });
  }

  override setCategory(id: string, input: SetTransactionCategory): Observable<Transaction> {
    return this.http.patch<Transaction>(`/api/transactions/${id}/category`, input);
  }

  override importStatement(
    accountId: string,
    file: File,
    dryRun: boolean,
  ): Observable<ImportResult> {
    // The statement goes as a raw body (text/csv), not as multipart.
    return this.http.post<ImportResult>(`/api/accounts/${accountId}/imports`, file, {
      headers: { 'Content-Type': 'text/csv' },
      params: { fileName: file.name, dryRun: String(dryRun) },
    });
  }

  override imports(): Observable<ImportBatch[]> {
    return this.http.get<ImportBatch[]>('/api/imports');
  }

  override undoImport(id: string): Observable<{ deleted: number }> {
    return this.http.delete<{ deleted: number }>(`/api/imports/${id}`);
  }

  override reviewQueue(limit = 20): Observable<ReviewQueue> {
    return this.http.get<ReviewQueue>('/api/review/queue', { params: { limit: String(limit) } });
  }

  override reviewPending(): Observable<{ pendingTransactions: number }> {
    return this.http.get<{ pendingTransactions: number }>('/api/review/pending');
  }

  override reviewApply(input: ReviewApply): Observable<ReviewApplyResult> {
    return this.http.post<ReviewApplyResult>('/api/review/apply', input);
  }

  override reviewUndo(input: ReviewUndo): Observable<{ reverted: number }> {
    return this.http.post<{ reverted: number }>('/api/review/undo', input);
  }

  override summary(params: {
    from: string;
    to: string;
    accountId?: string;
    type?: 'expense' | 'income';
  }): Observable<MonthlyCategoryTotal[]> {
    return this.http.get<MonthlyCategoryTotal[]>('/api/expenses/summary', {
      params: Object.fromEntries(
        Object.entries(params).filter(([, v]) => v !== undefined),
      ) as Record<string, string>,
    });
  }

  override products(): Observable<Product[]> {
    return this.http.get<Product[]>('/api/stock/products');
  }

  override createProduct(input: CreateProduct): Observable<Product> {
    return this.http.post<Product>('/api/stock/products', input);
  }

  override updateProduct(id: string, input: UpdateProduct): Observable<Product> {
    return this.http.patch<Product>(`/api/stock/products/${id}`, input);
  }

  override deleteProduct(id: string): Observable<void> {
    return this.http.delete<null>(`/api/stock/products/${id}`).pipe(map(() => undefined));
  }

  override stockCategories(): Observable<StockCategory[]> {
    return this.http.get<StockCategory[]>('/api/stock/categories');
  }

  override createStockCategory(input: CreateStockCategory): Observable<StockCategory> {
    return this.http.post<StockCategory>('/api/stock/categories', input);
  }

  override updateStockCategory(id: string, input: UpdateStockCategory): Observable<StockCategory> {
    return this.http.patch<StockCategory>(`/api/stock/categories/${id}`, input);
  }

  override deleteStockCategory(id: string): Observable<void> {
    return this.http.delete<null>(`/api/stock/categories/${id}`).pipe(map(() => undefined));
  }

  override createTicket(input: CreateTicket): Observable<Ticket> {
    return this.http.post<Ticket>('/api/tickets', input);
  }

  override tickets(query: TicketsQuery = {}): Observable<Ticket[]> {
    return this.http.get<Ticket[]>('/api/tickets', { params: toParams(query) });
  }

  override lookUpTickets(
    by: { number: readonly number[] } | { giftCode: string },
  ): Observable<Ticket[]> {
    return this.http.get<Ticket[]>('/api/tickets/lookup', { params: toParams(by) });
  }

  override updateTicket(id: string, input: UpdateTicket): Observable<Ticket> {
    return this.http.patch<Ticket>(`/api/tickets/${id}`, input);
  }

  override voidTicket(id: string, input: VoidTicket): Observable<Ticket> {
    return this.http.post<Ticket>(`/api/tickets/${id}/void`, input);
  }

  override reopenTicket(id: string): Observable<Ticket> {
    return this.http.post<Ticket>(`/api/tickets/${id}/reopen`, {});
  }

  override voucher(code: string): Observable<Voucher> {
    return this.http.get<Voucher>(`/api/vouchers/${encodeURIComponent(code.trim())}`);
  }

  override vouchers(query: VouchersQuery = {}): Observable<Voucher[]> {
    return this.http.get<Voucher[]>('/api/vouchers', { params: toParams(query) });
  }

  override createCompensationVoucher(input: CreateCompensationVoucher): Observable<Voucher> {
    return this.http.post<Voucher>('/api/vouchers', input);
  }

  override voidVoucher(id: string, code: string): Observable<Voucher> {
    return this.http.post<Voucher>(`/api/vouchers/${id}/void`, { code });
  }

  override currentCash(): Observable<CurrentCash> {
    return this.http.get<CurrentCash>('/api/cash/current');
  }

  override cashCloses(query: CashClosesQuery = {}): Observable<CashClose[]> {
    return this.http.get<CashClose[]>('/api/cash-closes', { params: toParams(query) });
  }

  override cashMovements(): Observable<CashMovement[]> {
    return this.http.get<CashMovement[]>('/api/cash-movements');
  }

  override createCashMovement(input: CreateCashMovement): Observable<CashMovement> {
    return this.http.post<CashMovement>('/api/cash-movements', input);
  }

  override deleteCashMovement(id: string): Observable<void> {
    return this.http.delete<null>(`/api/cash-movements/${id}`).pipe(map(() => undefined));
  }

  override createCashClose(input: CreateCashClose): Observable<CashClose> {
    return this.http.post<CashClose>('/api/cash-closes', input);
  }

  override reopenCashClose(id: string, input: ReopenCashClose): Observable<CashClose> {
    return this.http.post<CashClose>(`/api/cash-closes/${id}/reopen`, input);
  }

  override undoReopenCashClose(id: string): Observable<CashClose> {
    return this.http.post<CashClose>(`/api/cash-closes/${id}/undo-reopen`, {});
  }

  override recountCashClose(id: string, input: RecountCashClose): Observable<CashClose> {
    return this.http.post<CashClose>(`/api/cash-closes/${id}/recount`, input);
  }

  override manufacturers(): Observable<Manufacturer[]> {
    return this.http.get<Manufacturer[]>('/api/manufacturers');
  }

  override createManufacturer(input: CreateManufacturer): Observable<Manufacturer> {
    return this.http.post<Manufacturer>('/api/manufacturers', input);
  }

  override updateManufacturer(id: string, input: UpdateManufacturer): Observable<Manufacturer> {
    return this.http.patch<Manufacturer>(`/api/manufacturers/${id}`, input);
  }

  override deleteManufacturer(id: string): Observable<void> {
    return this.http.delete<null>(`/api/manufacturers/${id}`).pipe(map(() => undefined));
  }

  override purchases(query: PurchasesQuery = {}): Observable<Purchase[]> {
    return this.http.get<Purchase[]>('/api/purchases', { params: toParams(query) });
  }

  override purchase(id: string): Observable<Purchase> {
    return this.http.get<Purchase>(`/api/purchases/${id}`);
  }

  override createPurchase(input: CreatePurchase): Observable<Purchase> {
    return this.http.post<Purchase>('/api/purchases', input);
  }

  override updatePurchase(id: string, input: UpdatePurchase): Observable<Purchase> {
    return this.http.patch<Purchase>(`/api/purchases/${id}`, input);
  }

  override addPurchaseLine(id: string, input: AddPurchaseLine): Observable<Purchase> {
    return this.http.post<Purchase>(`/api/purchases/${id}/lines`, input);
  }

  override updatePurchaseLine(
    id: string,
    productId: string,
    input: UpdatePurchaseLine,
  ): Observable<Purchase> {
    return this.http.patch<Purchase>(`/api/purchases/${id}/lines/${productId}`, input);
  }

  override removePurchaseLine(id: string, productId: string): Observable<Purchase> {
    return this.http.delete<Purchase>(`/api/purchases/${id}/lines/${productId}`);
  }

  override deletePurchase(id: string): Observable<void> {
    return this.http.delete<null>(`/api/purchases/${id}`).pipe(map(() => undefined));
  }

  override dashboardLayout(): Observable<DashboardLayout> {
    return this.http.get<DashboardLayout>('/api/dashboard/layout');
  }

  override saveDashboardLayout(layout: DashboardLayout): Observable<DashboardLayout> {
    return this.http.put<DashboardLayout>('/api/dashboard/layout', layout);
  }

  override dashboard(days: number): Observable<Dashboard> {
    return this.http.get<Dashboard>('/api/dashboard', { params: { days: String(days) } });
  }

  override topProducts(): Observable<ProductSales[]> {
    return this.http.get<ProductSales[]>('/api/sales/top-products');
  }

  override profile(): Observable<AccountProfile> {
    return this.http.get<AccountProfile>('/api/account');
  }

  override updateProfile(input: UpdateProfile): Observable<AccountProfile> {
    return this.http.patch<AccountProfile>('/api/account', input);
  }

  override changePassword(input: ChangePasswordInput): Observable<void> {
    return this.http.post<null>('/api/account/password', input).pipe(map(() => undefined));
  }

  override sessions(): Observable<SessionInfo[]> {
    return this.http.get<SessionInfo[]>('/api/account/sessions');
  }

  override revokeSession(id: string): Observable<void> {
    return this.http
      .delete<null>(`/api/account/sessions/${encodeURIComponent(id)}`)
      .pipe(map(() => undefined));
  }

  override revokeOtherSessions(): Observable<SessionsClosed> {
    return this.http.post<SessionsClosed>('/api/account/sessions/revoke-others', {});
  }

  override passwordTokenInfo(token: string): Observable<PasswordTokenInfo> {
    return this.http.get<PasswordTokenInfo>(
      `/api/auth/password-token/${encodeURIComponent(token)}`,
    );
  }

  override setPasswordWithToken(token: string, password: string): Observable<void> {
    return this.http
      .post<null>(`/api/auth/password-token/${encodeURIComponent(token)}`, { password })
      .pipe(map(() => undefined));
  }

  override openDemoLink(token: string): Observable<User> {
    return this.http.post<User>(`/api/auth/demo-link/${encodeURIComponent(token)}`, {});
  }

  override requestPasswordReset(username: string): Observable<void> {
    return this.http
      .post<null>('/api/auth/password-reset-request', { username })
      .pipe(map(() => undefined));
  }

  override adminUsers(query: AdminUsersQuery = {}): Observable<AdminUserSummary[]> {
    return this.http.get<AdminUserSummary[]>('/api/admin/users', { params: toParams(query) });
  }

  override adminUser(id: string): Observable<AdminUserDetail> {
    return this.http.get<AdminUserDetail>(`/api/admin/users/${id}`);
  }

  override passwordResetRequests(): Observable<PasswordResetRequestInfo[]> {
    return this.http.get<PasswordResetRequestInfo[]>('/api/admin/password-reset-requests');
  }

  override createUser(input: AdminCreateUser): Observable<AdminCreateUserResponse> {
    return this.http.post<AdminCreateUserResponse>('/api/admin/users', input);
  }

  override updateUser(id: string, input: AdminUpdateUser): Observable<AdminUserDetail> {
    return this.http.patch<AdminUserDetail>(`/api/admin/users/${id}`, input);
  }

  override deleteUser(id: string, confirmUsername: string): Observable<void> {
    return this.http
      .delete<null>(`/api/admin/users/${id}`, { body: { confirmUsername } })
      .pipe(map(() => undefined));
  }

  override unlockUser(id: string): Observable<AdminUserDetail> {
    return this.http.post<AdminUserDetail>(`/api/admin/users/${id}/unlock`, {});
  }

  override resetLink(id: string): Observable<AdminResetLinkResponse> {
    return this.http.post<AdminResetLinkResponse>(`/api/admin/users/${id}/reset-link`, {});
  }

  override createDemoLink(id: string): Observable<PasswordLink> {
    return this.http.post<PasswordLink>(`/api/admin/users/${id}/demo-link`, {});
  }

  override setTemporaryPassword(id: string, password: string): Observable<AdminUserDetail> {
    return this.http.post<AdminUserDetail>(`/api/admin/users/${id}/password`, { password });
  }

  override revokeUserSessions(id: string): Observable<AdminSessionsClosed> {
    return this.http.post<AdminSessionsClosed>(`/api/admin/users/${id}/sessions/revoke`, {});
  }

  override impersonate(id: string, allowWrites: boolean): Observable<User> {
    return this.http.post<User>(`/api/admin/users/${id}/impersonate`, { allowWrites });
  }

  override stopImpersonation(): Observable<User> {
    return this.http.delete<User>('/api/auth/impersonation');
  }

  override audit(query: AuditFilters = {}): Observable<AuditPage> {
    return this.http.get<AuditPage>('/api/admin/audit', { params: toParams(query) });
  }

  override restaurantPlans(): Observable<Plan[]> {
    return this.http.get<Plan[]>('/api/restaurant/plans');
  }

  override createRestaurantPlan(input: PlanInput): Observable<Plan> {
    return this.http.post<Plan>('/api/restaurant/plans', input);
  }

  override saveRestaurantPlan(id: string, input: PlanInput): Observable<Plan> {
    return this.http.put<Plan>(`/api/restaurant/plans/${id}`, input);
  }

  override deleteRestaurantPlan(id: string): Observable<void> {
    return this.http.delete<null>(`/api/restaurant/plans/${id}`).pipe(map(() => undefined));
  }

  override makeDefaultRestaurantPlan(id: string): Observable<Plan> {
    return this.http.post<Plan>(`/api/restaurant/plans/${id}/default`, {});
  }

  override duplicateRestaurantPlan(id: string, input: DuplicatePlanInput): Observable<Plan> {
    return this.http.post<Plan>(`/api/restaurant/plans/${id}/duplicate`, input);
  }

  override restaurantSettings(): Observable<RestaurantSettings> {
    return this.http.get<RestaurantSettings>('/api/restaurant/settings');
  }

  override saveRestaurantSettings(input: RestaurantSettingsInput): Observable<RestaurantSettings> {
    return this.http.put<RestaurantSettings>('/api/restaurant/settings', input);
  }

  override reservations(query: ReservationsQuery = {}): Observable<Reservation[]> {
    return this.http.get<Reservation[]>('/api/restaurant/reservations', {
      params: toParams(query),
    });
  }

  override createReservation(input: CreateReservationInput): Observable<Reservation> {
    return this.http.post<Reservation>('/api/restaurant/reservations', input);
  }

  override updateReservation(id: string, input: UpdateReservationInput): Observable<Reservation> {
    return this.http.patch<Reservation>(`/api/restaurant/reservations/${id}`, input);
  }

  override deleteReservation(id: string): Observable<void> {
    return this.http.delete<null>(`/api/restaurant/reservations/${id}`).pipe(map(() => undefined));
  }

  override setReservationStatus(
    id: string,
    status: ReservationStatus | 'undo',
  ): Observable<ReservationStatusResult> {
    return this.http.post<ReservationStatusResult>(`/api/restaurant/reservations/${id}/status`, {
      status,
    });
  }

  override availability(query: AvailabilityQuery): Observable<Availability> {
    return this.http.get<Availability>('/api/restaurant/availability', {
      params: toParams(query),
    });
  }

  override assignTables(input: AssignInput): Observable<AssignResponse> {
    return this.http.post<AssignResponse>('/api/restaurant/assign', input);
  }

  override layoutSuggestion(input: LayoutSuggestionInput): Observable<LayoutSuggestionDto> {
    return this.http.post<LayoutSuggestionDto>('/api/restaurant/layout-suggestion', input);
  }

  override appointmentSettings(): Observable<AppointmentSettingsState> {
    return this.http.get<AppointmentSettingsState>('/api/appointments/settings');
  }

  override saveAppointmentSettings(
    parts: Partial<AppointmentSettings>,
    version: number,
  ): Observable<AppointmentSettingsState> {
    return this.http.patch<AppointmentSettingsState>('/api/appointments/settings', {
      ...parts,
      version,
    });
  }

  override appointmentsPage(): Observable<BookingPage> {
    return this.http.get<BookingPage>('/api/appointments/page');
  }

  override isBookingSlugFree(slug: string): Observable<boolean> {
    return this.http
      .get<{ free: boolean }>('/api/appointments/page/free', { params: { slug } })
      .pipe(map(({ free }) => free));
  }

  override saveAppointmentsPage(input: BookingPage): Observable<BookingPage> {
    return this.http.put<BookingPage>('/api/appointments/page', input);
  }

  override appointments(query: AppointmentsQuery): Observable<Appointment[]> {
    return this.http.get<Appointment[]>('/api/appointments', { params: { ...query } });
  }

  override createAppointment(input: CreateAppointment): Observable<Appointment> {
    return this.http.post<Appointment>('/api/appointments', input);
  }

  override updateAppointment(id: string, input: UpdateAppointment): Observable<Appointment> {
    return this.http.patch<Appointment>(`/api/appointments/${id}`, input);
  }

  override setAppointmentStatus(id: string, status: AppointmentStatus): Observable<Appointment> {
    return this.http.post<Appointment>(`/api/appointments/${id}/status`, { status });
  }

  override closeDays(input: CloseDays): Observable<ClosedDays> {
    return this.http.post<ClosedDays>('/api/appointments/close-days', input);
  }

  override deleteAppointmentBlock(id: string): Observable<void> {
    return this.http.delete<null>(`/api/appointments/${id}`).pipe(map(() => undefined));
  }

  override appointmentCharge(id: string): Observable<AppointmentCharge> {
    return this.http.get<AppointmentCharge>(`/api/appointments/${id}/charge`);
  }

  override appointmentClients(): Observable<AppointmentClient[]> {
    return this.http.get<AppointmentClient[]>('/api/appointments/clients');
  }

  override appointmentClient(id: string): Observable<Appointment[]> {
    return this.http.get<Appointment[]>(`/api/appointments/clients/${id}`);
  }

  override saveClientNote(id: string, note: string): Observable<string> {
    return this.http
      .put<{ note: string }>(`/api/appointments/clients/${id}/note`, { note })
      .pipe(map((saved) => saved.note));
  }

  override eraseClient(id: string): Observable<void> {
    return this.http.delete<null>(`/api/appointments/clients/${id}`).pipe(map(() => undefined));
  }

  override bookingPrivacy(slug: string): Observable<BookingPrivacy> {
    return this.http.get<BookingPrivacy>(`/api/book/${encodeURIComponent(slug)}/privacy`);
  }

  override bookingPage(slug: string): Observable<PublicBookingPage> {
    return this.http.get<PublicBookingPage>(`/api/book/${encodeURIComponent(slug)}`);
  }

  override freeTimes(slug: string, query: FreeTimesQuery): Observable<FreeDay[]> {
    return this.http.get<FreeDay[]>(`/api/book/${encodeURIComponent(slug)}/times`, {
      params: { ...query },
    });
  }

  override book(slug: string, input: PublicBooking): Observable<PublicBookingResult> {
    return this.http.post<PublicBookingResult>(
      `/api/book/${encodeURIComponent(slug)}/appointments`,
      input,
    );
  }

  override bookedAppointment(slug: string, token: string): Observable<PublicAppointment> {
    return this.http.get<PublicAppointment>(bookedUrl(slug, token));
  }

  override cancelBooked(slug: string, token: string): Observable<PublicAppointment> {
    return this.http.post<PublicAppointment>(`${bookedUrl(slug, token)}/cancel`, {});
  }

  override exportPreview(request: ExportRequest): Observable<ExportPreview> {
    return this.http.get<ExportPreview>('/api/exports/preview', {
      params: exportParams(request),
    });
  }

  override exportFile(request: ExportRequest): Observable<Blob> {
    return this.http.get('/api/exports/file', {
      params: exportParams(request),
      responseType: 'blob',
    });
  }
}
