# Roadmap

Status as of December 2026. This document is the source of truth for **what is done, what is missing and what is still to be decided**. The [README](../README.md) only summarizes; the design lives in [ARCHITECTURE.md](ARCHITECTURE.md).

Legend: `[x]` done and verified · `[ ]` pending · **(decision)** something to resolve before or during.

## Summary

| Phase | Content                                                                         | Status                           |
| ----- | ------------------------------------------------------------------------------- | -------------------------------- |
| 1     | Skeleton: monorepo, shared contracts, parser, deployment, seeder, Angular shell | Done                             |
| 2     | Authentication and API foundation                                               | Done                             |
| 3     | Lists, items and notes, with quick capture wired up                             | Done                             |
| 3b    | Notes as a free-form canvas: cards, groups, done cards hidden after 24 h        | Done (migration pending)         |
| 4     | Expenses and accounts                                                           | Done                             |
| 5     | Calendar                                                                        | Done                             |
| 6     | Aesthetics and token system                                                     | Done (license key unset)         |
| —     | User administration: roles, services, account security                          | Done                             |
| —     | Restaurant: floor plan, reservations, table planner                             | Done (first version)             |
| —     | Exports: one module, blocks per service (accountant first)                      | Phase 1 done                     |
| —     | Appointments: agenda and online booking for hair salons (new service)           | First version done, not released |
| —     | Redesign: side bar, tone instead of lines, main tables                          | Done, not released yet           |
| 7     | Production rollout and operations                                               | To do                            |
| —     | Optional (passkeys, public demo, etc.)                                          | No date                          |

Phases 1 to 6 are implemented end to end: API with integration tests, and screens with the final design. What remains is production rollout (phase 7) and the optional items.

## Repository status

- Trunk-based on `main`. The app is served through a Cloudflare Tunnel.
- `.github/workflows/ci.yml` runs the checks on every push, publishes the images to GHCR and deploys them to the server over SSH. It was pushed over SSH, which does not need the `workflow` token scope.
- All tests pass, typecheck is clean and the build succeeds.
- Both Docker images were built and run locally with the production compose file: nginx used 12 MiB of 64 and the API 35 MiB of 256.
- Never tested: CI on GitHub, the real server (Hetzner), the Cloudflare Tunnel and the existing Mongo.

## Phase 1 — Skeleton (done)

- [x] pnpm monorepo (`apps/web`, `apps/api`, `packages/shared`), TypeScript, prettier, `.editorconfig`, `.gitattributes`.
- [x] Zod schemas for lists, items, daily notes, accounts, transactions, categories and rules.
- [x] List presets (movies/series, shopping, board, free-form) as data.
- [x] Quick capture parser with edge-case tests.
- [x] Fastify API: `/api/health` and `/api/lists`, module template, validated configuration.
- [x] MongoDB indexes and idempotent `ensureIndexes`.
- [x] Expenses: description normalization, deduplication hash with repetition number, rule-based categorization, `prepareTransactions`.
- [x] Deterministic seeder with guards (only `_dev`/`_demo`, never in production).
- [x] Docker: production and development compose files with `mem_limit`, Mongo with `wiredTigerCacheSizeGB 0.5`, nginx, multi-stage Dockerfiles.
- [x] Angular: lazy routes per module, shell, quick capture with preview and shortcut (`Ctrl/Cmd+K` or `/`), abstract `ApiClient`, skeleton screens.
- [x] Initial documentation and deployment guide.

## Phase 2 — Authentication and API foundation

Goal (met except for CI): be able to open the app from my devices with a persistent session, with all of `/api` protected.

- [x] `users`, `sessions` (TTL index on `expiresAt`) and `credentials` (passkeys, empty for now) collections with their indexes.
- [x] Password hashing with scrypt from `node:crypto` (instead of argon2: no native dependency on Alpine; the hash stores its parameters and can be migrated).
- [x] Single-user creation via CLI (`pnpm --filter @rayrecords/api create-user`), no sign-up screen.
- [x] `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`.
- [x] `httpOnly; Secure; SameSite=Strict` cookie, 30 days with sliding renewal, session stored in Mongo (revocable).
- [x] Global hook requiring a session on all of `/api` except `health` and `login`.
- [x] Login attempt limiting (rate limit) and `Origin` check.
- [x] Uniform API error format (code, message, validation details).
- [x] Angular: login screen, route guard and an interceptor that redirects to login on 401.
- [x] API integration tests against a real Mongo (temporary database; skipped if there is no Mongo). Decided: a Mongo service in CI instead of `mongodb-memory-server`, which downloads a ~100 MB binary and is fragile on Windows.
- [x] Push `ci.yml` (done over SSH; it includes a Mongo service for the integration tests).
- [ ] Once CI exists: check that the images are published to GHCR and that the server's compose file pulls them.

## Phase 3 — Lists, items and daily notes (done, with minimal functional UI)

Goal: use the app daily to capture and look things up. The API is complete and tested; the screens are functional and already carry the phase 6 design.

**Lists**

- [x] `POST /api/lists` (from a preset), `PATCH` (rename, fields, columns, aliases —`null` removes it—, archive) and `GET ?archived=`.
- [x] Clear error (`409 alias_in_use`) with the name of the list already using the alias.
- [x] Angular: new list form with template selector and alias; archive.
- [x] Export of a list from its screen (what the search and the label filter leave): CSV file, Markdown file or Markdown on the clipboard, grouped by column on a board. Built on the web (`export-logic.ts`), no endpoint.
- [x] Roles (`admin` / `user`) and, for admins, the element inspector: pick any element of the app, then copy its summary, create a task from it or add it to an existing task. The selection can be changed from the dialog without losing what was written. It also starts from the user menu (the only way in on a phone, where the floating button is hidden) and the summary records the size of the window and its layout.
- [ ] Angular: edit the fields (`fieldDefs`) and columns of an existing list (the API already allows it).

**Items**

- [x] `GET /api/lists/:id/items` (filters `tag`, `q`, `done`), `POST`, `PATCH`, `DELETE` of `/api/items`.
- [x] **Flexible** validation of `extra` against `list.fieldDefs`: correct type on defined fields, free keys allowed, `null` deletes the field.
- [x] Angular: table with the list's fields, whole-row editing, mark done, delete, search and tag filter.
- [x] Board: move between columns and reorder with `POST /api/items/:id/move`. **Decided**: numeric `order` with the midpoint between neighbors and renumbering of the column when the gap runs out (lexorank rejected: with a single user renumbering is cheap and the model does not change). The tests force it with 40 consecutive moves.
- [ ] Angular: drag and drop with CDK on the board and in the table (today they are ↑ ↓ ← → buttons). This is interaction work for the design phase.

**Daily notes (replaced by phase 3b)**

- [x] `GET/PUT /api/notes/:date`, `POST /api/notes/:date/append` and `GET /api/notes?month=` remain in the API as legacy; the web app no longer uses them.

**Phase 3b — Notes as a free-form canvas (done)**

Chosen design: cards on a free canvas. The other two directions were discarded.

- [x] `note_cards` and `note_groups` collections; `/api/note-cards` and `/api/note-groups` API (see [API.md](API.md)); 16 integration tests.
- [x] Geometry and time as pure functions in `shared` (`nextFreePosition`, coordinate conversion, group under a point, `isVisible`) with tests.
- [x] Desktop canvas: create (double click or `N`), edit, move (position is saved), multi-select with Shift, group with Ctrl+G, move and resize groups, drop inside and outside a group, dissolve, Alt+arrows.
- [x] Mark as done (in its editor or with `X`): `doneAt` is stored and **after exactly 24 h** the card stops being shown. It stays in the DB and can be recovered from "Terminadas" (Done).
- [x] Mobile (< 768 px): list ordered by position, with collapsible groups.
- [x] Quick capture: anything that does not fit creates a card in the first free slot; "Deshacer" (Undo) deletes it.
- [x] **Decided**: when a group is dissolved its cards stay loose where they were; a group whose cards are all done stays until it is deleted.
- [ ] **On deploy**: run `migrate-notes` once to convert the old daily notes (one card per note, starting with the date). Not done: it has not been run against the real data.
- [ ] Pending from phase 6: aesthetics, mouse selection marquee, alignment guides, zoom and pan.

**Quick capture wired up**

- [x] `POST /api/capture`: runs `parseQuickCapture` **on the server** with the aliases from the DB (the client only uses it for the preview).
- [x] Mapping: `priceCents` → `extra.precio`, `category` → `extra.categoria`, `url`, `tags`, `dueDate`.
- [x] **Decided**: if the value does not fit the list field's type (e.g. a category outside a `select`'s options) it is dropped with a warning; if the list does not define the field, it is still saved in `extra`.
- [x] **Decided**: if no list with alias `tarea` exists (target of `hoy:` / `mañana:`; "today" / "tomorrow") the capture falls back to a note card **with a warning**. No list is created automatically.
- [x] Angular: the bar sends to the API, confirms and offers **Deshacer** (Undo; deletes the item or the card); open screens reload by themselves.
- [ ] **(decision)** User time zone: still the `Europe/Madrid` constant; consider making it configurable.

## Phase 4 — Expenses and accounts (done)

Goal: import the bank statement, categorize it and see where the money goes.

- [x] The bank CSV format (`HEADER_ALIASES` in `apps/api/src/modules/expenses/csv.ts`) is covered by a test. If a header is not recognized the API responds `400 invalid_csv` with a clear message.
- [x] CSV parser: auto-detected separator (`;`, `,` or tab), header located by column name (supports a preamble), signed amount or separate debit/credit, comma decimals, `dd/mm/yyyy` dates, UTF-8 or Windows-1252 encoding.
- [x] `POST /api/accounts/:id/imports` with the CSV as raw body (`Content-Type: text/csv`, no multipart or new dependency; 5 MB limit). `?dryRun=true` returns the **preview** (new, duplicates, uncategorized, first 20 rows). Duplicates are skipped by comparing hashes and, on a race, by the unique index.
- [x] Undo a whole import (`DELETE /api/imports/:id`) and list previous ones.
- [x] `GET /api/transactions` with filters by account, month, category (or `none`) and text, paginated (`limit`, `offset`).
- [x] Manual category correction (`PATCH /api/transactions/:id/category`, `categorySource: manual`, never overwritten) (the movements screen no longer offers to create a rule; the review view keeps its own).
- [x] Reapply rules to uncategorized transactions (`POST /api/rules/apply`).
- [x] CRUD for rules (validates category and regular expression) and categories (an in-use one cannot be deleted).
- [x] `GET /api/expenses/summary`: aggregation by month and category, expenses or income.
- [x] Accounts: `GET/POST/PATCH /api/accounts` with computed balance (opening + sum of transactions) and transaction count.
- [x] **Decided**: transfers between own accounts are marked with the `traspaso` category (`TRANSFER_CATEGORY`, included by default) and stay **out of the summaries**. It is assigned with a rule or by hand; they are not detected automatically.
- [x] Angular: accounts (create, archive, balances and total), transactions (filters, per-row category, pagination), import with mandatory preview before importing, previous imports with undo, monthly summary as a table and rule and category management.
- [ ] **(decision)** Charting library (ECharts, Chart.js or another): depends on the phase 6 design system. Today the summary is a table.
- [ ] Detect transfers between own accounts automatically (same amount with opposite sign on nearby dates).
- [ ] Support for statement formats other than CSV (if the bank offers them).

## Phase 5 — Calendar (done, with minimal functional UI)

- [x] `GET /api/calendar?from=&to=`: items with `dueDate` in the range (max. 400 days) from non-archived lists, with the name and slug of their list.
- [x] Angular: monthly grid (week starting on Monday), month agenda, quick add of an item on a date (with optional time and list), mark done from the agenda and an **overdue** marker.
- [ ] **(decision)** Multi-day events: today only `dueDate` + `time` exist. If ranges are needed, add `endDate`/`endTime` to the `Item` schema and an index.
- [ ] Week view and reminders (optional).

## Phase 6 — Aesthetics and token system (done; PrimeNG license key still to be set)

Full contract in [DESIGN.md](DESIGN.md). The look is the one of the redesign of 2026-12-28 (below).

- [x] **Decided**: custom CSS with tokens (`apps/web/src/styles/`) + **PrimeNG 22 only for the complex parts** (`p-table`, `p-select`, `p-datepicker`, `p-checkbox`, `p-toggleswitch`). PrimeNG is styled with the tokens (`styles/_primeng.scss`) and its configuration is declared **in the routes that use it** (`core/theme/provide-primeng.ts`), not at bootstrap, which keeps it out of the initial bundle.
- [x] Self-hosted Inter typeface, light/dark theme saved on the account, light until one is chosen (`ThemeService`, no flash on load), responsive design (under 768 px).
- [x] Shell: side bar and command palette (Ctrl+K) with real search, commands, quick capture with "/" (preview of the target list) and Shift+N · L · C · G shortcuts (body loaded lazily).
- [x] Screens: notes (canvas), lists and Kanban (drag with CDK and keyboard), calendar (month/agenda), expenses (category chips, table with in-cell editing and bulk actions, summary, import, rules), accounts and sign-in.
- [x] Accessibility: visible focus, labels, 44 px touch targets on mobile, keyboard support for everything important.
- [x] **Decided**: **PrimeNG 22 license** with the free Community key (personal use, yearly renewal at primeui.dev). The plumbing is in place: `PRIMEUI_LICENSE` is read at build time and passed to `providePrimeNG({ license })` (see [DEVELOPMENT.md](DEVELOPMENT.md#primeui-license-key)).
- [ ] **(blocks the production release)** Set the key itself: `apps/web/.env` locally and the `PRIMEUI_LICENSE` repository secret for CI. Until then the red "Invalid PrimeUI License" notice shows on the screens that use PrimeNG.
- [ ] Expenses: the design called for "mark as paid", delete and add transactions by hand and edit amount/description; the API does not support it (only the category changes). Decide whether to extend it.
- [ ] Palette search: the server searches by whole word ("re" does not find "Reforma").
- [x] CSP in nginx: scripts limited to `self` plus build-time hashes of the inline scripts; styles allow `unsafe-inline` because Angular and PrimeNG inject them.

## Management area (in progress)

A second area next to the personal one, under `/gestion`: dashboard, stock, sales and tickets.

- [x] Stock: `products` and `stock_categories` collections, `/api/stock/*` with integration tests, and the screen (table of the whole stock, search, folding filter panel by category and stock level, product dialog, the user's own categories). The seeder adds sample stock.
- [x] Sales (`/gestion/ventas`, replacing the planned cart section): two columns. Left, three quarters: products as a bento grid with the best sellers on larger cards, over a category bar with arrows. Right: the cart (drag a card onto it or press "Añadir"; quantity stepper, remove) and "Imprimir ticket". `POST /api/tickets` numbers the ticket and takes the units out of the stock, refusing a sale without enough stock. The cart lives in memory and is lost on reload.
- [x] Tickets (`/gestion/tickets`): the newest 200 tickets with a search by number or product, and the chosen one opened next to the list as a receipt. `?ticket=<id>` opens a specific one; sales links to it after generating a ticket.
- [x] Tickets can be filtered by date (shortcuts and exact days; the server filters, so the cap applies inside the range). Stock categories have a look of their own (icon, icon color and square color), chosen in an editor with a live preview and shown as a badge in stock and sales.
- [x] Stock categories are managed with the list and the editor side by side (rename and delete on each row, color pairs on one row, icon search) and their icons are Tabler Icons, generated into the bundle.
- [x] The whole app draws its icons with `<app-icon>` (Tabler); PrimeIcons is only left inside PrimeNG's own widgets. The icon module is in the initial bundle, which grew from 367 to 381 kB.
- [x] Expense categories work like the stock ones: the user manages them (icon, icon color, square color, rename, delete) in the same manager, opened from the expenses header, and they show with their badge in the movements table and chips, the summary, the rules, the import preview and the review. The old form with a manual key is gone. Run `pnpm --filter @rayrecords/api sync-catalog` (or the seeder in development) so the default categories get their look.
- [x] Expenses reorganised as one view (option A of the layout study): Resumen removed, the totals card over the category list on the left and the movements table on the right. Month-by-month charts and the per-category-and-month table are gone with it (the API endpoint `GET /api/expenses/summary` stays).
- [x] Receipts print from the browser (printing, phase A): the receipt is data in `shared` (`buildReceipt`), drawn as an 80 mm or 58 mm HTML page and printed from a hidden frame (`core/print`). "Imprimir ticket" in Ventas creates the ticket, prints it and empties the cart, staying on the sale (a notice links to the ticket); Tickets has "Imprimir" to print one again and "Formato de ticket" (now a screen of its own, see below) with a live preview (a lifted sheet of paper) for the content of the receipt (logo, title, address and shop data, tax id, closing line) and the roll width. The business and its logo live on the account (`GET/PUT /api/business`, `user.business`; the logo is scaled to 384 px, reduced to 16 greys and re-encoded in the browser until it fits 48 KB, and the server re-checks it) and show in the user menu (the side bar keeps the RayRecords brand); only the roll width stays in the browser's `localStorage`. The seeder and `create-demo` give the demo user a fictional business ("Ray Complementos") with a logo. For no print dialog, open Chrome with `--kiosk-printing`; the cutter is set in the printer driver.
- [ ] Thermal printer, phase B (once the printer is at hand): a local agent on `127.0.0.1` (token, CORS to the app's origin) that takes the same `Receipt` and sends raw ESC/POS (CP858 for the euro sign and accents, cut, cash drawer). The web would pick it as another strategy in `TicketPrinter`. Other options weighed: WebUSB (needs a WinUSB driver on Windows) and WebSerial (only for printers with a COM port).
- [ ] Tickets has no paging beyond the newest 200 (the export reaches 5000).
- [x] Dashboard (`/gestion/dashboard`): headline figures (sales against the previous period with tickets and average ticket, profit and margin, today, stock value at price and at cost), sales per day, stock left of the best sellers, best sellers, sales by category and the last tickets, for 7, 30 or 90 days. One request (`GET /api/dashboard`); the charts are plain boxes, no chart library.
- [x] Manufacturers (`/gestion/proveedores`, "Proveedores" on screen, `manufacturers` in the code): who each product is bought from, with contact data, the number of products and links to their stock and purchases. Products carry a `manufacturerId`; the stock filters and searches by it.
- [x] Purchases (`/gestion/compras`): what a manufacturer delivered in one go (date, delivery note or invoice number, lines with quantity and unit cost before VAT). Recording one adds the units to the stock and updates the cost of each product; undoing it takes them back out unless they were sold. Filters by manufacturer and date.
- [x] Purchase screen (`/gestion/compras/:id`): a new purchase starts by picking its manufacturer in a dialog (where one can also be created or edited) and opens on its own screen. The manufacturer card on the left holds the day, the delivery note, the notes and the totals with the VAT of each rate; the table on the right takes each product as it is typed (or creates it), and quantity, cost and VAT are edited in place and saved at once, moving the stock. Each row shows the reference under the name and the product's PVP (editable, saved on the product); a Columns menu adds the sale VAT and the totals before VAT, with VAT and at PVP. The purchase VAT is kept apart from the sale VAT, and a new line starts at the purchase VAT of the last one. A purchase is open until it is closed; it can be reopened. One started and left untouched (no lines, no delivery note, no notes) is discarded on leaving its screen. Manufacturers have a colour pair and show as their initials.
- [x] VAT: each product has a rate (21, 10, 4 or 0 %), the retail price includes it and the purchase price does not. The product form shows purchase price, purchase price with VAT (worked out) and retail price, explains every field with an info tip (shown over the label or its icon, in the top layer so no dialog header covers it) and creates categories in place. A new product starts with the category, manufacturer and VAT rate of the last one created in that browser, to load a batch faster. Margins and the profit of the dashboard are net of VAT.
- [x] Receipts as simplified invoices: number (padded), issue date, each line with its reference, unit price, VAT rate and VAT amount, quantity and total, and the base and VAT of each rate. A ticket can be made out to a customer who asks for an invoice (name, tax id and address), when selling or afterwards. Tickets filter by date and by invoice and export to CSV (one row per ticket or per line, `;` and decimal commas for Spanish spreadsheets).
- [x] Dashboard as a grid of widgets the user arranges like the lists mosaic: move, resize (1 to 4 columns, 1 to 3 rows), take off and add from a list; the arrangement is kept on the account (`/api/dashboard/layout`). New widgets: sales by manufacturer, purchases of the period and products to restock. Rows lead on: the stock of the best sellers to the stock sorted by sales and to the tickets of a product, a manufacturer to its stock.
- [x] Gift tickets, phase 1 of 3 (gift, exchange, voucher): the cart has two ticks, "Factura" (left) and "Regalo" (right). A gift sale gets a random `giftCode` (`RG-XXXXXX`) and prints two copies in one job, one page each: the customer's, with prices (and the invoice data if asked), and the gift copy, with the items and quantities but no price, VAT, total or customer, plus the code and the last day it is accepted. The exchange period (15 days by default, 0 for none) and a note for the gift copy live on the account's business, are set in "Formato de ticket" (which previews both copies) and the search in Tickets finds a gift ticket by its code. Phase 2 (exchange in one ticket with negative lines) and phase 3 (vouchers) are open: see the questions below.
- [x] Gift tickets, phase 2 of 3: exchange in one ticket. "Cambio de un ticket" in the cart looks a ticket up by number or gift code (`GET /api/tickets/lookup`, by `number` or `giftCode`), lists what is left to return of each line and lets the cashier choose units and whether each goes back to the stock ("Reponer al stock", off for a defective one). The returns sit above the cart, are valued at what the customer paid (the original line's price, VAT and cost, not the product's current ones) and are taken off the total: the cart shows "A cobrar". The exchange is one ticket in the normal series, with `returns[]` and `exchangeOf`, printed with a "Devolución del ticket n.º N" block; the original ticket counts the units given back (`returnedQuantity`, compare-and-swap, so a unit cannot be returned twice). Past the exchange period (15 days by default) it only warns; the cashier decides. The dashboard and the best-seller ranking subtract the returns. A ticket can also be made a gift afterwards ("Hacer regalo" in Tickets, `PATCH` with `gift: true`).
- [x] Gift tickets, phase 3: vouchers. Money is never given back: when an exchange returns more than it takes (or takes nothing) the rest is a voucher (`vouchers`, code `VL-XXXXXX`) printed as a third copy with its amount and expiry (180 days by default, set in days with a note in "Formato de ticket", which previews it). "Pagar con vale" in the cart looks it up (`GET /api/vouchers/:code`), shows balance and expiry and pays as much as the sale costs; the rest stays on the voucher. An expired voucher only warns: the cashier can accept it. For tax, the voucher is a means of payment and not a sale: the exchange ticket takes the VAT of the returned goods off, the voucher carries none, and the sale it pays for charges its VAT in full (see the open question on tax compliance).
- [x] Ticket format screen: "Formato de ticket" in Tickets opens `/gestion/tickets/formato`, headed by the breadcrumb "Tickets / Formato de ticket" (PageHeader `crumb`, as in Listas). A menu on the left groups the settings (business data and printing, then, apart, the gift receipt with its default exchange period and the voucher with its default validity); the preview of the receipt stays on the right, as tall as the window allows and scrolling inside, and picking the gift or voucher section switches it to that copy. There is no save button: business data are saved to the account half a second after the last change (and at once when the screen is left), roll width and text go to the browser at once, and each form says so with its state.
- [x] Tickets list: the table reaches the bottom of the window and scrolls inside under a fixed header (`core/ui/fill-height`); numbers show in full (`000051`) and the search finds them as shown, also an old number beyond the newest 200, asked for apart (`GET /api/tickets?number=`). The chosen ticket shows its date right after the number, the gift code on a row of its own under them, and is at least 26rem tall.
- [x] Ticket format, second pass: the menu has no section titles (only a rule sets the gift receipt and the voucher apart) and the picked option thickens its icon with its text (`--icon-stroke` on `app-icon`). Business data ask for title, tax id, address and footer in that order; address, footer and the notes of the gift receipt and the voucher are Markdown in a text area (`core/print/receipt-markdown.ts`: paragraphs and line breaks, bold, italics, headings, lists and a rule; all escaped) and print as typed. The voucher lasts a number of days (`voucherDays`, 180 by default) instead of months. In Tickets the list's scrollbar starts under the header row.
- [x] Ticket format, third pass: on a computer the screen is two columns as tall as the window. On the left the breadcrumb and the menu stay put and only the form scrolls; it has no section title (the menu says where you are) and every text field has a float label (`.float-field`). On the right the preview starts at the top of the page, with the Cliente / Regalo / Vale switch across its width and no heading, and scrolls inside.
- [x] Ticket format, fourth pass: every text field has an example as placeholder, so its float label starts raised; the logo is a box like the fields (label on its edge, the image on a dashed frame or «Sin logo», Cambiar/Quitar with icons). On the receipt the logo takes at most 80 % of the printable width (`LOGO_WIDTH_SHARE`), and the printer's black-and-white copy is drawn at that width.
- [x] Cleanup and review of the shop work (outside purchases and manufacturers): the ticket screens fit the window with `appFitViewport` (the extra `fill-height` helper is gone); the code, ticket-number and voucher rules (`normalizeCode`, `exactTicketNumber`, `unitsLeft`, `voucherState`, `expiryAfter`) live once in `shared/receipt.ts` for the API and the web; the receipt HTML draws its header and footer once and the Markdown escaper is shared. Fixes: a reprint from Tickets leaves the voucher copy out (it may be partly spent); two «Hacer regalo» at once never replace a printed gift code; a ticket found by its number shows the changes made to it; the format screen sends one save at a time and does not save an emptied days box; the till warns of a late exchange from the day after the date printed on the gift receipt; «Regalo» needs something in the cart.
- [x] Ticket card built around what a customer asks for at the counter: another ticket, a gift receipt, an invoice or an exchange. The head shows the number, the date and the exchange period («Cambios hasta el 17 dic», in the warning colour once it is over, from `giftDays`), with the gift code across. The foot puts the units and the VAT in one line by the total (several rates add up, with the breakdown in its tooltip). One wide «Imprimir ticket» prints only the copy with prices (`TicketPrinter.print` takes `only`); under it, three buttons: «Regalo» (makes the code the first time, then prints the copy without prices again with the same code), «Factura» (the data are saved and that copy prints at once; with data saved the button looks filled with a pencil and opens them to see or edit, so they take no room in the card) and, while something is left to return, «Cambio», which opens Ventas with `?cambio=<number>`: «Canjear» looks the ticket up as it opens and the address forgets it. The phone sheet carries the same foot and buttons.
- [x] Ventas cart built for the counter: «Canjear» in its header takes a whole code (ticket number, `RG-XXXXXX` or `VL-XXXXXX`) and shows the ticket or voucher read-only before loading it as a card on top of the cart (with the period or expiry warning). A ticket's lines start unticked; each ticked one says how many units, «Reponer stock» or «Defectuoso», and «Otro igual» adds another of the same product. Lines read name and unit price, quantity, total and bin (two rows in a narrow cart). Under them, the breakdown (new, returned, voucher), what is left in the customer's favour (printed as a voucher) and the links «Vaciar carrito» and «Aparcar venta» / «Recuperar venta aparcada». The foot: the total, the print button, then «Factura» (customer data asked up front) and «Regalo» (a preview of the gift copy). The whole sale lives in `CartStore`, so leaving Ventas keeps it.
- [x] Rectifying invoices and reopen closes. Editing a ticket (void it and sell a new one in its place) was replaced, before it was ever released, by rectifying invoices, as the invoicing rules ask: «Rectificar» in Tickets opens the ticket in Ventas («Rectificar ticket n.º N» over the cart, «Rectificativa» as its title): tick what comes off (back to the stock by default), add what was missing, correct a unit price, and the foot shows the «Diferencia» and «Cobrar X €» or «Devolver X €» (cash or card). It makes a document of series R (`R-000001`…) linked both ways (`rectifies` / `rectifiedBy`), printed as «Factura rectificativa» with the ticket it corrects and its date; the original never changes and can be rectified again, even after a close. Tickets lists them as «R-…» with a «Rectificativa» tag («Rectificado» on the original), and finds them by «R-3»; Caja counts them apart and the refunds take their cash out. «Aplicar vale» in Tickets corrects how an open ticket was paid when the customer had a voucher that was not used: it pays part of what was charged and the screen says how much to give back. «Reabrir» on the last close (with an optional reason) gives its tickets and movements back to the open till; closing again saves it under the same number as a new revision, with the earlier ones in its detail and on the Z. The close dialog lists its tickets with a tick each: an unticked one waits for the next close and its cash stays in the drawer. A close's detail lists its tickets and its badge in Tickets filters by it. Tickets also lists the compensation vouchers, with filters by kind (tickets, vouchers), state and close.
- [x] Wider page with slim sides: `--page-max` 1440 px (1600 from 1920; it used to reach 1840, too wide to follow on a large monitor) and `--page-gutter` 24 px (32 from 1440). Since the redesign the column stops at 1456 px on any screen, as wide as on a laptop, and the rest is margin.
- [x] Vouchers can be voided, for good: «Anular vale» in the detail of a compensation voucher and in the ticket that issued one asks for its code typed again. A voided voucher keeps its balance on record but pays for nothing, and Tickets has a filter for them.
- [x] Products without stock and with an open price: «No lleva stock» and «Preguntar el precio al vender» in the product form (`noStock`, `openPrice`). The first is never counted, never sold out and adds nothing to the value of the stock (its quantity and minimum are set to 0); the second asks for the price as it goes in the cart, where it can still be changed. A ticket holds a product at a single price, so two units at different prices need two tickets.
- [x] Gift vouchers sold for money: «Cheque regalo» in Ventas asks for an amount and puts it in the cart, as many as needed, each with its own amount. Paid in cash or by card (never with another voucher), each prints on a paper of its own with its code and expiry (the validity days of the vouchers) and is spent with «Pagar con vale». It is a sale the day it is charged, spent or not, and not again when it is spent (`voucherPaid.gift`, `giftPaidCents`): Caja, the Z, the dashboard and the exports say what part of the sales is gift vouchers and what was paid with them, already counted. Its VAT still goes with the ticket that spends it. Tickets lists them with their balance; voiding the ticket that sold them voids them too, which is refused once any was spent.
- [x] Ticket numbers that start at 1 every year, as the accountant asked: from 2027 the tickets are «2027-000001», «2027-000002»… and the rectifying invoices «R-2027-000001»…. **Decided**: the year is printed and stored inside the one integer (`2027000001`), so two years never share a number, references and closes need no second field and no ticket already issued changes (the ones of 2026 keep theirs). A search by a bare number finds the one of every year («Canjear» asks which) and «2027-51» that one only; «Este año» and «Año pasado» join the date shortcuts. Cash closes and purchases stay consecutive, without a reset.
- [ ] **(question for the accountant)** VAT of the gift vouchers: they are treated as multi-purpose vouchers (VAT due when spent). A shop that sells everything at one rate may have to treat them as single-purpose ones, with the VAT due when they are sold; that would move the VAT to the ticket that sells them. Also what to do with the VAT of one that expires unspent.
- [ ] Vouchers, still open: the ones an exchange left are not in the list of Tickets (it has the compensation and gift ones), and there is no figure for what all the vouchers still owe.
- [ ] Gift tickets, still open: the numbering series of an exchange ticket (for now the normal one, linked to the original), which depends on the tax advice below. Rectifying invoices already have their own (R).
- [ ] Verifactu, if the tax advice says it applies: a chained hash over every issued document (tickets and rectifying invoices), the QR on the receipt, records that cannot be altered or deleted (voiding included), sending them to the AEAT or the no-submission mode, and the producer's declaration.
- [x] «Anular»: ask for a reason («Prueba», «Ticket duplicado», «El cliente no compró», «Otro motivo» with its words), kept on the ticket (`voidReason`, `voidNote`) and shown with the void in Tickets. A ticket a cash close took in can be voided too: it keeps the close, whose figures do not change; its detail and its Z name it under «Anulados después del cierre» and its ticket list shows it struck through. Such a ticket is not reopened.
- [ ] **(decision, before selling for real)** Tax compliance of the receipts: the content follows the invoicing regulation (RD 1619/2012, arts. 6 and 7), but the app does not implement VERI\*FACTU (RD 1007/2023: chained records, QR, producer's declaration; deadline moved to 2028 according to the tax agency's note of November 2026). Confirm with the shop's accountant whether it applies (a retailer under "recargo de equivalencia" does not have to invoice and is generally out of scope) and whether suppliers charge that surcharge, which the purchase cost does not model.
- [x] Payment method and cash close. «Imprimir ticket» in Ventas opens «Cobrar»: what is due in large and two large buttons, Efectivo and Tarjeta (blue on hover). A switch, remembered by the browser, works the change out: the amount handed over (typed or one of the usual notes) shows the change before the ticket is made, and the receipt prints how it was paid, what was given and the change. Tickets store `payment` (`cash` or `card`; older ones count as cash) and `cashGivenCents`; Tickets shows it and can switch it until the ticket is in a close. «Caja» (`/gestion/caja`) has no opening: it sums the tickets since the last close (cash, card, vouchers, exchanges, vouchers issued, VAT by rate), takes the float from what the last close left (editable), counts the drawer by notes and coins against float plus cash taken, says what is short or over, and asks what stays for the next day. Closing (`cash_closes`, consecutive `number`) takes those tickets in (`cashClose` on each, so their payment no longer changes) and prints a «Z» report on the receipt roll; the closes made are listed and can be printed again. Not done: a close per register or per cashier. Money only goes back through a rectifying invoice; an exchange still leaves a voucher.
- [x] Cash close, second pass. «Caja» is now one card and one table: on the left «Ventas de hoy» (cash, card, vouchers and the total in one box, and under them the float, the cash taken, the cash moved by hand and what the drawer should hold) with «Cerrar caja»; on the right the closes made, each row opening its detail (payments, what stayed, what went to the bank, its note and the Z again), a page of 20 at a time. The header holds the tools: «Movimientos» (cash put in or taken out by hand, `cash_movements`, which changes what is expected and prints on the Z; E), «Contar efectivo» (the count by notes and coins, kept in the browser until the close; C) and «Exportar». The close is confirmed in a dialog that shows expected against counted, asks what stays in the drawer and works out what goes to the bank; without a count it sends to count first, and a difference over 2,00 € needs its reason (the API enforces it). The float is no longer typed: it is what the previous close kept. «Caja / Exportar» (`/gestion/caja/exportar`) downloads a CSV of a month, a quarter, a year or two dates: the closes, the VAT by day and rate, or the tickets, with a preview. Not done: Excel and PDF exports (they need a library), a link from a close to its tickets, gift cards as a means of payment of their own (they count with the vouchers), and the card total against the terminal's.
- [x] Correct the count of the last close without reopening it. «Corregir arqueo» in the detail of the last close (not while reopened) opens the count prefilled with the close's notes and coins, what stayed and its note, shows the new difference as it is typed and asks the same as closing, plus an optional reason (`POST /api/cash-closes/:id/recount`). Its tickets and totals stay; the earlier version goes to its history («Arqueo corregido el …»), the detail says «Rev. N · corregido el …», the Z prints the revision and when it was corrected, and the next float follows what stays now. A close reopened and closed again keeps its original date (`createdAt`) and records `correctedAt` instead.
- [x] Exports for the accountant (`/exportacion`): the `management` provider of the common export module (see «Exports» below and [EXPORTS.md](EXPORTS.md)): cash closes, sales by VAT (daily summary per rate) and issued invoices one by one. «Caja / Exportar» points to it; the old CSV export is gone. The questions for the accountant are still open in that file.
- [ ] From the market study, not built (returns and refunds are now rectifying invoices): a ledger of stock movements with a reason (counts, losses), purchase orders before the goods arrive, discounts, and barcode scanning.
- [ ] Dragging onto the cart uses native drag and drop, which touch screens do not fire: on a phone only the button adds.

## Restaurant area

A third area, «Restauración» (`/restauracion`), for users with the `restaurant` service (part of `management` until 2026-12). Details in [RESTAURANT.md](RESTAURANT.md); planner design in [ARCHITECTURE.md](ARCHITECTURE.md).

- [x] Pure logic in `shared` with tests: geometry and chairs, plan checks, combinations of adjacent tables, automatic distribution, table assignment (constraint search with branch and bound, deterministic by a node budget), availability with alternative times, layout suggestion.
- [x] API `/api/restaurant/*` with integration tests: plans (one default, never the last), settings, reservations with status transitions and undo, availability, assignment with apply, layout suggestion; `table_busy` is never overridable.
- [x] Plano: SVG editor in metres (palette, snap, rotate, resize, duplicate, multi-select, undo and redo, properties, live checks with clearance lines, combinations, automatic distribution, several plans, explicit save with an unsaved-changes guard); read-only on a phone.
- [x] Reservas: the book by day and service, search, status actions with undo, dialog with live availability.
- [x] Servicio: table states over time, timeline, proposal diff with apply, assignment by drag and drop with conflicts explained, layout suggestion with ghosts, figures before and after and «Guardar como plano».
- [x] Ajustes: services, durations, clearances and planner weights.
- [x] Tables assigned by hand without dragging: a table picker in the reservation dialog and «Asignar mesa» in Servicio (keyboard and touch).
- [ ] Pinch zoom on the plan (the phone has zoom buttons, and a drag pans also from a table).
- [x] A styled unsaved-changes dialog instead of the browser's.
- [ ] Live updates between devices during service.
- [ ] From the concept, not built: menu and recipe costing, allergens, open orders on tables, kitchen output, online booking, reminders and customer history.

## Exports (common module)

One module for every service: period, formats (Excel, PDF, CSV), packaging (one file, one workbook, one PDF or a ZIP), preview with checks, streamed generation and background jobs. Each service plugs in its own blocks through a provider; the screen is one for the whole business (`/exportacion`, in «Negocio») and shows the blocks of the user's services, which go in one download. Design in [EXPORTS.md](EXPORTS.md).

- [x] **Phase 1, core + management**: generic table (`shared/data-export.ts`, the old `CashExport*` types gone), CSV, Excel and PDF writers streamed into the response, the packaging rule (`exportPlan`), `/exports/preview` and `/exports/file` with the service check, the shared page remembering the choice, and the `management` blocks: closes (with «De ello, facturado»), sales by VAT (daily summary per rate, first and last number, invoices out by default), issued invoices, tickets. The check compares the closes with the tickets of the period and explains a gap. No catalogue endpoint (the web reads it from `shared`); totals are values, not formulas.
- [ ] **Phase 2, second provider**: `restaurant` (reservation book, covers and occupancy, no-shows, customers), `management.purchases` (needs the supplier's tax id on manufacturers) and `management.categories`, Z pages in the PDF, `sensitive` blocks off by default and every export in the activity log.
- [ ] **Phase 3, big ranges**: `export_jobs` with progress, file on a volume, TTL of 24 h; one export at a time per user. Worker threads only if a measured export blocks the event loop.
- [ ] **Phase 4**: the `appointments` provider, with VAT-exempt lines and income tax withholding on invoices.
- [ ] Optional: the `personal` provider (expenses, movements, JSON backup).
- [x] **(decision)** Libraries: `exceljs`, `pdfkit`, `archiver` (API only). To look at again for the desktop build.
- [ ] **(decision, with the accountant)** The questions in [EXPORTS.md](EXPORTS.md) §2.5: VAT regime, summary layout, format or import template, purchases, vouchers, card totals.

## Appointments area (first version)

A fourth service, `appointments` («Citas», `/citas`), with a public booking page per business (`/:slug`). **Decided** (2026-12): it starts with hair salons, one professional; teams came right after. How it works in [APPOINTMENTS.md](APPOINTMENTS.md).

- [x] Phase 1, the agenda: services, weekly hours and exceptions, appointments by hand, blocks, statuses.
- [x] Phase 2, the public page: booking with free times, confirmation and change emails, cancelling by private link, calendar file, limits against abuse.
- [x] Privacy notice of each business, automatic deletion of old client data (24 months by default) and erasing one client when they ask.
- [x] Reminder by email the day before.
- [x] Clients: record with visit history and a note.
- [x] Charging: from the appointment to a ticket in the till of `management`.
- [x] Exports: the `appointments` provider (appointments, income by service, clients).
- [ ] **(before a real business)** Legal review of the privacy notice, and a processing agreement.
- [ ] A Resend key of its own for RayRecords (it shares the account of another project).
- [ ] **(decision)** Several professionals, with their own hours and logins: whether the client picks one, and what each may see.
- [ ] **(decision)** WhatsApp or SMS: a provider and who pays for each message.
- [ ] Clinics (physiotherapists, dentists) need more: health data are a special category under the GDPR, with consents.
- [ ] Idea: a directory of professionals inside RayRecords.

## User administration

Roles, services per user, account security and the administration screens. Details and decisions in [ADMIN.md](ADMIN.md).

- [x] Roles `admin` / `user` and three services (`personal`, `management`, `restaurant`) on each user; every API route classified by service (`ROUTE_ACCESS`), with a start-up check that no route is left unclassified.
- [x] Contact data (name to show, email, phone, address) and internal notes; usernames unique case-insensitively, email unique.
- [x] Password rules shared by the API and the live checklist of the web; temporary passwords with a forced change; one-time invitation (7 days) and reset (24 h) links, copied by the admin.
- [x] Login lockout (5 wrong passwords, 15 min; wrong current passwords count too), per-IP limits behind a trusted proxy only (`TRUST_PROXY`), disabled accounts.
- [x] Sessions: list and close one or all the others («Mi cuenta»), close all of a user (admin).
- [x] Audit log (`audit_events`, a year) with the «Actividad» screen.
- [x] Viewing the app as another user from the user page («Ver como este usuario»): read-only by default, changes only when allowed, 60 minutes at most, never the administration or the user's account, every start, end and change in the audit log.
- [ ] Let users see that an admin viewed their app (it needs an activity screen of one's own).
- [x] Web: areas, sections, shortcuts and palette follow the services; guards per section; «Mi cuenta» (Perfil, Seguridad, Sesiones); `/restablecer`; `/admin/usuarios` with filters and the «Nuevo usuario» dialog; the user page (profile, role and services, status, security, notes, activity, deletion); `/admin/actividad`.
- [x] Seed users `ana` (personal) and `luis` (management and restaurant); `create-user --services`.
- [x] More seed users for the administration (`carmen` to edit, `marta` disabled, `jorge` with a temporary password), two weeks of audit history, the sample restaurant for every seed user with Restauración, and sample reservations that move to the current date when the API starts (`sampleAnchor`).
- [x] **Decided** (2026-12): merge the Personal services (notes, lists, calendar, expenses) into one `personal` service and split the restaurant out of `management` into a `restaurant` service. Nothing in production stored a list before the merge, so no migration is needed; services are chosen with one card per service (see [ADMIN.md](ADMIN.md)).
- [ ] Email delivery of invitation and reset links (today the admin copies them). The token design does not change; it needs an SMTP or provider setting and templates.
- [ ] Two-factor authentication or passkeys (the `credentials` collection is already there; passkeys need HTTPS).
- [ ] Shared business accounts with staff roles: several people working on the same stock, tickets and cash (a cashier who sells but does not close the till, a manager who sees the dashboard). Needs data shared between accounts instead of one prefix per user, so it is a data-model change, not only roles.
- [ ] Self-service «¿Has olvidado la contraseña?» (it needs email delivery first; today the login says to ask an admin).

## Redesign (done on 2026-12-28, not released yet)

Full contract in [DESIGN.md](DESIGN.md).

- [x] The look: a page in one tone and cards one step apart from it, no borders or shadows, pills and circles, one blue. Dark and light, each with high contrast.
- [x] Shell: one side bar with every section, icons at rest and names when it opens, which can be pinned; a top bar and a drawer on a phone.
- [x] Main tables (`core/ui/data-table/`): sorting, columns to show or hide and widths to drag, remembered in the browser. Stock, Tickets, Compras, Proveedores and Usuarios use it.
- [x] Notes: cards and groups never overlap, a group has one options button, a note has a title and a description and can belong to a list (then it is that list entry), and it is marked as done from its editor.
- [x] Permissions by section (`services.ts` in `shared`): what each user, admins included, may open inside Personal, Gestión, Restauración and Citas, applied by the API and the screens. See [ADMIN.md](ADMIN.md).
- [x] Public booking pages at `/:slug`, just the name of the business.
- [x] Lighter: dialogs load when they are needed, Ventas draws the cards in steps, one set of motion times and keyframes for the whole app.
- [x] Citas, second version: each day of the agenda carries its hours (the screen Horario is gone), services as cards with a colour, and the public page with its rules and a live preview. See [APPOINTMENTS.md](APPOINTMENTS.md).
- [x] The public booking page on one screen (service, day and time), with the card at the foot and its motion, on a phone and on a computer.
- [x] Citas for one person or for a team, chosen in «Usuarios»: people with their hours and services, the agenda by columns and by hours, and a phone version around the day. See [One person or a team](APPOINTMENTS.md#one-person-or-a-team).
- [x] A demo account per service, and links an admin gives to try one for 20 minutes without a password. See [Demo links](ADMIN.md#demo-links).
- [x] One dashboard for the whole business (`/dashboard`; `/gestion/dashboard` redirects): its widgets follow the services of the user (new section `appointments.dashboard`), and with Gestión and Citas the income adds both up, counting once an appointment charged at the till. Categories and suppliers come in the same request. Soft entrance, figures that count up and bars that grow. An account whose sections are a stored list needs the new one ticked in «Usuarios». Restauración is left out until it is thought over.
- [x] One export for the whole business (`/exportacion`; `/gestion/exportacion` and `/citas/exportacion` redirect): the blocks of every service of the user, grouped by service, one preview with the figures of each and one download that joins them. See [EXPORTS.md](EXPORTS.md).
- [x] Forms after iOS: the name inside the field, grouped rows on a phone, one grey cross to empty what is being written; and the bottom sheet of a product rises to the top, follows the finger and stays over the keyboard. Not tried yet on a real iPhone.
- [x] One frame for everything that opens (`app-card-modal`): always a sheet on a phone, which changes its state (reading, editing, a step in) and has a way back that asks before losing anything, and a dialog on a computer with the same title and foot. The dialogs and questions of PrimeNG are gone. See [DESIGN.md](DESIGN.md).

## Phase 7 — Production rollout and operations

- [ ] Create the `rayrecords` database and its `readWrite` user in Mongo (see [deploy/README.md](../deploy/README.md)).
- [ ] `deploy/.env` on the server, the existing Mongo's network and `docker login ghcr.io`.
- [ ] Open the public URL through the tunnel and check HTTPS, the `Secure` cookie and the `X-Forwarded-Proto` header.
- [ ] **(decision)** Apply `wiredTigerCacheSizeGB 0.5` to the shared Mongo: it also affects the other project.
- [x] Backups: a daily `mongodump` of the `rayrecords` database, with retention and a test restore of each copy (`deploy/backup.sh`, see [deploy/README.md](../deploy/README.md#backups)).
- [ ] Backups in Cloudflare R2: the script sends them; the bucket and its keys are still to be set up on the server.
- [ ] A notice when a backup fails.
- [ ] Docker log rotation (`json-file` with `max-size` and `max-file`) so the disk does not fill up.
- [ ] Measure real memory use with real data and adjust `mem_limit`.
- [ ] Documented and tested update and rollback procedure (`TAG=<sha>`).

## Optional

- [ ] **Passkeys** (WebAuthn with `@simplewebauthn`): `credentials` collection already planned; requires HTTPS.
- [ ] **Public demo for the portfolio**: static build with an in-memory `ApiClient` adapter and the seeder's data, deployed on GitHub Pages. Possible because the screens depend on `ApiClient`, not `HttpClient`.
- [ ] Export and import all data as JSON (the export side as a block of the `personal` provider of the export module, see [EXPORTS.md](EXPORTS.md)).
- [ ] ESLint with Angular and TypeScript rules.
- [ ] E2E tests (Playwright) for the capture and import flows.
- [ ] Dependabot or Renovate for dependencies.
- [x] PWA: manifest, icons and a minimal service worker (installable; no offline mode).
- [ ] Capture shortcut on mobile.

## Open questions

| Question                                                                                     | Who  | Blocks                                                 |
| -------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------ |
| Does the server's Mongo run in a container (another compose file or network) or on the host? | User | Phase 7 (decides whether the network override is used) |
| Can `wiredTigerCacheSizeGB 0.5` be applied to the shared Mongo?                              | User | Phase 7                                                |
| Do you want the public demo with mock data?                                                  | User | Optional                                               |
| Design system and charting library                                                           | User | Phase 6 and the phase 4 charts                         |

## Technical debt and known risks

| Item                                   | Detail                                                                                                                                                                   | When                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------- |
| Integration tests                      | Cover auth, lists, items, notes, capture, calendar and expenses against a real Mongo; skipped if there is no Mongo. Each new module adds its own with `test/harness.ts`. | Every phase                   |
| No ESLint                              | Only prettier and typecheck.                                                                                                                                             | Optional                      |
| CSP styles                             | `style-src` still needs `unsafe-inline` (Angular and PrimeNG inject styles).                                                                                             | If a nonce setup is added     |
| Fixed time zone                        | `Europe/Madrid` as a constant in `shared`.                                                                                                                               | If needed                     |
| Fixed currency                         | EUR only in the parser and in the presentation.                                                                                                                          | If needed                     |
| TypeScript in two versions             | `shared` and `api` use TS 7; `web` uses TS 6 because the Angular compiler requires it. The `shared` code must compile with both.                                         | Review when upgrading Angular |
| The client does not validate responses | It trusts the `shared` types; the server does validate and serialize. A deliberate decision to keep Zod out of the browser (692 → 257 kB).                               | —                             |
| Shared Mongo                           | A memory failure in the other project can affect this one.                                                                                                               | Phase 7                       |
