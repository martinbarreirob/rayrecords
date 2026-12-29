# Development guide

## Requirements and versions

| Tool             | Version                                  | Note                                                        |
| ---------------- | ---------------------------------------- | ----------------------------------------------------------- |
| Node.js          | ≥ 22.12 (tested with 22.23)              | `engines` in the root `package.json`                        |
| pnpm             | 10.34.9                                  | Pinned in `packageManager`                                  |
| Docker           | 29.x                                     | For the development Mongo and for building images           |
| Angular          | 22.2                                     | Standalone, signals, no zone.js, tests with Vitest          |
| TypeScript       | 7.0 in `shared` and `api`; ~6.0 in `web` | Angular requires TS 6; `shared` code must compile with both |
| Fastify          | 5.12                                     | With `fastify-type-provider-zod` 7                          |
| MongoDB (driver) | 7.8                                      | `mongo:8` image in development                              |
| Zod              | 4.6                                      |                                                             |
| Vitest           | 5                                        | In all three packages                                       |

## Getting started

Shortcut: `pnpm bootstrap` (install + Mongo + seed) the first time and `pnpm dev` (Mongo + API + web) every day. Step by step:

```bash
pnpm install
pnpm dev:db      # MongoDB in Docker
pnpm seed        # sample data in rayrecords_dev and a development user (see seed/user.ts)
pnpm --filter @rayrecords/api create-user <username> [--prefix <prefix_>] [--services personal,restaurant]   # create a user or change its password (prompts); a prefix gives it collections of its own, like demo_; --services limits what it may use: whole services (personal, management, restaurant, appointments) or single sections (management.sales); default: all
pnpm --filter @rayrecords/api set-role <username> <admin|user> [--services personal,management]   # change the role of an existing user (password and sessions untouched); --services replaces what it may use in the same step, for an admin too; demoting to user is refused if it would be left with none
pnpm --filter @rayrecords/api create-demo [username...]   # the demo accounts (one with everything and one per service), each with sample data in collections of its own; resets what they had
pnpm --filter @rayrecords/api migrate-notes           # old daily notes -> cards (does not repeat if cards already exist; --force skips the check)
pnpm dev:api     # http://localhost:3000
pnpm dev:web     # http://localhost:4300
```

To change the API configuration, copy `apps/api/.env.example` to `apps/api/.env` (not versioned; `tsx` loads it automatically if it exists).

### API environment variables

| Variable          | Default                     | Notes                                                                                        |
| ----------------- | --------------------------- | -------------------------------------------------------------------------------------------- |
| `NODE_ENV`        | `development`               | In `development` logs are printed with `pino-pretty`                                         |
| `PORT`            | `3000`                      |                                                                                              |
| `HOST`            | `0.0.0.0`                   |                                                                                              |
| `MONGO_URI`       | `mongodb://127.0.0.1:27017` | **Required in production**                                                                   |
| `MONGO_DB`        | `rayrecords_dev`            | **Required in production**. The seeder requires it to end in `_dev` or `_demo`               |
| `ALLOWED_ORIGINS` | empty                       | Extra origins (comma-separated) accepted on requests that modify data                        |
| `TRUST_PROXY`     | loopback + private networks | Peers allowed to set `X-Forwarded-For` (`true`, `false` or comma-separated CIDRs); see below |
| `LOG_LEVEL`       | `info`                      |                                                                                              |

The client IP (used by the per-IP rate limits of the login, the password change and the password links) is taken from `X-Forwarded-For` only when the request comes from a trusted proxy. By default those are `127.0.0.0/8`, `::1`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` and `fc00::/7`: in production nginx reaches the API over the Docker network and overwrites the header with the real client address. A peer outside those ranges is the client itself and its header is ignored, so a client cannot write a new address on each request to dodge the limits. Never set `TRUST_PROXY=true` if the API port is reachable from outside.

### PrimeUI license key

PrimeNG 22 needs a license key; without one it works but shows a red "Invalid PrimeUI License" notice on the screens that use it. The key is never versioned. `apps/web/scripts/write-license.mjs` runs before `start`, `build`, `watch` and `test`, takes the key from `PRIMEUI_LICENSE` and writes it to `src/app/core/theme/primeng-license.generated.ts` (ignored by git), which `providePrimeNgTheme()` passes to `providePrimeNG({ license })`.

| Where              | How to set it                                                                        |
| ------------------ | ------------------------------------------------------------------------------------ |
| Local development  | Copy `apps/web/.env.example` to `apps/web/.env` and fill in `PRIMEUI_LICENSE`        |
| CI image           | Repository secret `PRIMEUI_LICENSE` (the `images` job passes it as a build argument) |
| Manual image build | `docker build --build-arg PRIMEUI_LICENSE=<key> -f apps/web/Dockerfile ...`          |

An environment variable wins over `apps/web/.env`. After changing the key, restart `pnpm dev:web` (or run `pnpm --filter @rayrecords/web run license` and let it rebuild). The key ends up in the JavaScript the browser downloads, so it is not a secret in the strict sense; it is kept out of the repo because it is personal. A Community key is renewed yearly at primeui.dev and has a 30-day grace period after its end date: replace the value and rebuild.

### Deployment variables

See `deploy/.env.example`: `GHCR_OWNER`, `TAG`, `BIND_ADDR`, `WEB_PORT`, `MONGO_URI`, `MONGO_DB`, `COMPOSE_FILE` and `MONGO_NETWORK`; for the emails of the appointments, `MAIL_DRIVER`, `RESEND_API_KEY`, `MAIL_FROM` and `PUBLIC_URL`.

## Commands

From the root:

| Command          | What it does                                                          |
| ---------------- | --------------------------------------------------------------------- |
| `pnpm dev`       | Mongo + API + web at once (`Ctrl+C` stops both processes)             |
| `pnpm bootstrap` | First time: `install` + Mongo + `seed` (the seed wipes the database)  |
| `pnpm dev:db`    | Starts the development Mongo and waits for the healthcheck            |
| `pnpm seed`      | Wipes and refills `rayrecords_dev`                                    |
| `pnpm dev:api`   | API with reload (`tsx watch`)                                         |
| `pnpm dev:web`   | Angular with `/api` proxied to `localhost:3000`                       |
| `pnpm test`      | Tests of the three packages                                           |
| `pnpm typecheck` | `tsc --noEmit` in `shared` and `api` (`web` is checked by `ng build`) |
| `pnpm build`     | API bundle (esbuild) and Angular production build                     |
| `pnpm format`    | Prettier over the whole repo                                          |

For a single package: `pnpm --filter @rayrecords/api test`, `pnpm --filter @rayrecords/shared typecheck`, etc.

To delete the development data: `docker compose -f deploy/compose.dev.yml down -v` (the volume is `rayrecords-dev_mongo-data`).

## Code structure

```
apps/api/src/
  server.ts            Startup: config -> Mongo -> indexes -> app -> listen, with graceful shutdown
  app.ts               Builds Fastify: Zod validators, `app.db`, modules under /api
  config.ts            Validated environment variables
  http/                Uniform error format and Origin check
  cli/                 create-user, set-role, migrate-notes and sync-catalog (also compiled to dist/cli/)
  db/
    client.ts          Connection (pool of 5) and typed collections
    documents.ts       Mongo document types, derived from shared
    indexes.ts         ensureIndexes, idempotent, on every startup
  modules/
    health/            GET /api/health
    auth/              login/logout/me, global guard, sessions, scrypt, user creation
    lists/ items/      Lists and their items (routes.ts + mapper.ts is the module template)
    notes/ note-cards/ Notes canvas (daily notes are legacy)
    capture/           POST /api/capture
    calendar/          Items with a date in a range
    accounts/ expenses/   Accounts, CSV import, categorization and review queue (pure logic, with tests)
    appointments/      The agenda and its settings (/api/appointments/*), the public booking (/api/book/*) and its emails
    restaurant/        Floor plans, settings, reservations and the planner endpoints (/api/restaurant/*)
  seed/                Seeder: catalog, generated transactions, seeded RNG

apps/web/src/app/
  app.ts · app.html    Shell: side bar and router-outlet
  app.config.ts        Router with parameter binding to input(), API providers
  app.routes.ts        One lazy route per module
  core/api/            ApiClient (contract), HttpApiClient (implementation), provideApi()
  core/auth/           AuthStore (user in a signal), guards (auth with the access of each address, home, forced change) and the 401/403 interceptor
  core/nav/            Areas and sections, each with its icon, filtered by the user's sections (visibleAreas, firstAllowedUrl, canVisit); the side bar and the user menu
  core/theme/ ui/      Theme service, PrimeNG setup, shared UI pieces (ui/data-table/ is the main table)
  features/
    auth/              Login screen and the public password link page (/restablecer)
    account/           «Mi cuenta» (profile, password, sessions) and the forced password change
    admin/             Administration: users, user page and activity log (admins only)
    capture/           Prefixes and preview of the quick capture (written in the palette)
    palette/           Command palette
    lists/ notes/ calendar/ expenses/   One folder per screen, each with its own routes
    appointments/      «Citas»: agenda, services, hours and public page
    booking/           The public booking pages (/:slug), outside the session
    restaurant/        «Restauración»: plan editor (SVG canvas, store, pure canvas maths in plan-canvas-logic.ts), reservations, service, settings

packages/shared/src/
  schemas/             Zod schemas, one file per area (list, item, note-card, account, ...)
  presets/             LIST_PRESETS, DEFAULT_CATEGORIES, DEFAULT_RULES, BANK_RULES
  capture/             parse.ts, price.ts, types.ts (+ tests)
  dates.ts · slug.ts   Utilities for calendar dates and slugs
  note-layout.ts       Pure geometry for the notes canvas (no Zod, safe for the web bundle)
  appointments/        Free times, holds, schedule checks and page addresses (no Zod)
  restaurant/          Plan geometry and checks, combinations, distribution, table assignment, availability, layout suggestion (no Zod)
```

## How to…

### Add a module to the API

1. Create `apps/api/src/modules/<name>/` with `routes.ts` (a `FastifyPluginAsyncZod`) and, if needed, `mapper.ts` (Mongo document → DTO).
2. Declare the input and output schemas using those from `@rayrecords/shared` in `schema: { body, querystring, response }`: they are then validated and serialized automatically.
3. Register the plugin inside the `/api`-prefixed block in `app.ts`.
4. If it uses a new collection: add its type in `db/documents.ts`, its accessor in `db/client.ts` and its indexes in `db/indexes.ts`.

### Add a screen or module to the web

1. Create `features/<name>/` with `<name>.routes.ts` (a constant of type `Routes`) and the page.
2. Add the route with `loadChildren` in `app.routes.ts` and the section, with its icon, in `core/nav/areas.ts` (its id and label go in `packages/shared/src/services.ts`; see [DESIGN.md](DESIGN.md#shell) for the icons); `authChildGuard` then guards it by the section's access. A new API prefix needs its entry in `ROUTE_ACCESS` (`apps/api/src/modules/auth/access.ts`), or the API will not start.
3. Data is requested through `ApiClient`: add the method to the abstract class and to `HttpApiClient`. Screens **never** inject `HttpClient` directly, so the implementation can be swapped (in-memory demo data, tests).

### Change the data model

Make the change in this order: Zod schema in `shared` → document type in `api/db/documents.ts` → mapper → indexes if needed → seeder → tests. Since document types are derived from the schemas with `Omit`, the compiler flags whatever is missing.

### Add a list type

It requires no code: it is data. Add an entry to `LIST_PRESETS` (if it should be offered as a template) or create the list with its `fieldDefs`. `money` fields are stored in cents inside `item.extra`.

### Add a capture prefix

List aliases are not coded: they are each list's `captureAlias` and are passed to the parser. Only `hoy` ("today") and `mañana` ("tomorrow") are in the code (`DATE_PREFIXES` in `capture/parse.ts`). A new date prefix (for example `pasado`, "the day after tomorrow") is added there with its offset in days and a test.

## The seeder

`pnpm seed` runs `apps/api/src/seed/index.ts`. It **wipes the entire database** and refills it deterministically (seed 42), with dates relative to today so the calendar always has data:

| What               | Amount                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Categories / rules | 9 / 18                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Lists              | 6: Películas (movies), Series (shows), Compras (shopping), Tareas (tasks), Campaña de temporada (board with five columns, each with its state icon and colour, cards with description, labels and priority), Ideas. Every tag is a coloured label of its list                                                                                                                                                                      |
| Items              | 44, with 69 entries in `item_history` (a creation each, the column moves of every board card and the finished ones). Three are tasks, two with a date                                                                                                                                                                                                                                                                              |
| Events             | 6, in the calendar's own collection: they are what the locked «Eventos» list shows                                                                                                                                                                                                                                                                                                                                                 |
| Notes              | 10 cards: one group of 3, one done 3 h ago, another 22 h ago (hidden soon) and another 30 h ago (already hidden; shows in "Terminadas" / done)                                                                                                                                                                                                                                                                                     |
| Stock              | A shop of accessories, bags, jewellery and clothes: 5 categories and 40 products (two without a category), some low on stock or sold out. All at 21 % VAT but a book (4 %). Servicios holds three without stock, two of them with an open price                                                                                                                                                                                    |
| Manufacturers      | 4, one per category, with contact data; the products without a category have none                                                                                                                                                                                                                                                                                                                                                  |
| Purchases          | 9: the opening delivery of each manufacturer and one bought from nobody 35 days ago, and a restock of the popular products of each manufacturer within the last 18 days                                                                                                                                                                                                                                                            |
| Tickets            | About 157 sales over the last 30 days, within shop hours; the product quantities are what the purchases brought less what the tickets sold (the products start with three times the units of a quieter shop, so some still end low or sold out). One in nine is made out to a customer (invoice)                                                                                                                                   |
| Vouchers           | 4 (`seed/vouchers.ts`): a gift voucher of 50 € just sold, one of 30 € sold weeks ago and partly spent, one left by an exchange and a compensation. Their tickets are among the open ones, with a sale of goods and services, a gift one and a voided one                                                                                                                                                                           |
| Cash closes        | 3, splitting all but the last 30 tickets in order (about 43 each; the days do not matter), each made between its last ticket and the next and leaving a 150 € float. One matches, one is over and one is short enough to carry its reason; each has cash moved by hand (a courier, change from the bank, a supplier, shop supplies). The last 30 tickets stay open, with one movement, so the demo always has a full till to close |
| Accounts           | 1 (checking)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Transactions       | About 150 over 6 months, with one manual correction, several uncategorized and two identical coffees on the same day to exercise deduplication                                                                                                                                                                                                                                                                                     |

The seeder keeps `credentials` but **replaces the user and closes the sessions**: it creates the development user defined in `apps/api/src/seed/user.ts` (default credentials are there; they can be changed with `SEED_USERNAME` and `SEED_PASSWORD`). For a real DB use `create-user`.

It also creates sample users to try services and the administration, each with collections of its own and contact data. Their password is their username (weak passwords are allowed in the seed only). Their collections get the default catalog on the first sign-in; those with Restauración also get the sample restaurant (room and reservations) right away:

| User     | Password | Role   | Services                                          | Prefix    | What it is for                                     |
| -------- | -------- | ------ | ------------------------------------------------- | --------- | -------------------------------------------------- |
| `ana`    | `ana`    | `user` | personal                                          | `ana_`    | Personal only                                      |
| `luis`   | `luis`   | `user` | management, restaurant                            | `luis_`   | The business services, with the sample restaurant  |
| `carmen` | `carmen` | `user` | personal, restaurant (Reservas and Servicio only) | `carmen_` | Full profile and an internal note: the one to edit |
| `sara`   | `sara`   | `user` | appointments                                      | `sara_`   | A hair salon, with its page at `/peluqueria-sara`  |
| `marta`  | `marta`  | `user` | management                                        | `marta_`  | Disabled account (cannot sign in)                  |
| `jorge`  | `jorge`  | `user` | restaurant                                        | `jorge_`  | Temporary password: asks for a new one on sign-in  |

Accounts have a creation date and a last sign-in spread over the last weeks, and the audit log gets two weeks of history about them (`seed/activity.ts`): invitations, sign-ins, a lockout after failed logins and its unlock, a role and services change, the disabled account and the temporary password.

`create-demo` creates or resets the **demo accounts**, the ones to show the app with (`seed/demo-accounts.ts`), and is safe in production: it touches only their users and collections, and skips a username that belongs to somebody else (in development `demo` is the seeder's own user).

| User                | Services                               | Prefix              | Password                                       |
| ------------------- | -------------------------------------- | ------------------- | ---------------------------------------------- |
| `demo`              | All of them, with the agenda of a team | `demo_`             | `demo`                                         |
| `demo-personal`     | Personal                               | `demopersonal_`     | A random one nobody knows: an admin opens them |
| `demo-gestion`      | Personal and Gestión                   | `demogestion_`      | The same                                       |
| `demo-restauracion` | Personal and Restauración              | `demorestauracion_` | The same                                       |
| `demo-citas`        | Personal and Citas, for one person     | `democitas_`        | The same                                       |

They carry `demo: true`: strangers use them, so they never send an email, and neither their public page nor the account itself (name, password, sessions, business) can be changed: the API answers 403 `demo_locked`.

**Sample reservations follow the calendar.** Each one the seeder (or `create-demo`) writes carries `sampleAnchor`, the day it was laid out for. When the API starts it moves every reservation with an anchor, in every user's collections, so that day becomes today (`modules/restaurant/sample-dates.ts`): what was today stays today and tomorrow stays tomorrow, with any status, tables or edits made since. Real reservations have no anchor and are never touched. Restart the API on a new day to see them move (the log says how many moved).

**Sample appointments follow the calendar too**, by whole weeks (`modules/appointments/sample-dates.ts`): the seeder lays out two weeks behind and four ahead of the current one, and when the API starts on another week they all move to it, so each stays on a day of the week the business opens. What is over at the time it starts is marked as attended. `pnpm --filter @rayrecords/api seed-appointments [username] [--team]` puts them in the agenda of a user (`demo` by default) **without wiping anything**: it replaces earlier sample ones and keeps the real ones, the services and the hours.

Guards: it refuses to run with `NODE_ENV=production` or if `MONGO_DB` does not end in `_dev` or `_demo`.

## Tests

- `shared`: capture parser, amounts, dates, slugs and canvas geometry. The parser is the piece with the most edge cases.
- `api`: categorization, deduplication hash, `prepareTransactions`, seeder generator, passwords, origin check and **integration tests** for every module. The integration tests use a real Mongo (`MONGO_URI`, by default the one from `pnpm dev:db`) with a temporary `rayrecords_test_*` database that is dropped at the end; **if no Mongo is reachable they are skipped** (`describe.skipIf`). In CI a Mongo service is started.
- `web`: component, store and logic specs. `pnpm --filter @rayrecords/web test` for a single run.

## Conventions

- **Money**: integer cents, always. Expenses are negative.
- **Calendar dates**: `YYYY-MM-DD` as a string; instants as `Date`/ISO. Never use `Date` for anything that is not an instant.
- **Language**: code, comments and docs in English. UI text and product data (category names, capture prefixes such as `hoy` and `mañana`) are Spanish. Keys in presets are Spanish without accents (`anio`, `puntuacion`, `porHacer`).
- **Layers**: business logic goes in pure functions with tests (such as `categorize` or `prepareTransactions`); routes and components only orchestrate.
- **Formatting**: prettier (`pnpm format`), LF in all files (`.gitattributes`).
- **Comments**: they explain the why (a constraint, a decision), they do not repeat the code.
- **Bundle size**: the web app must not import a `shared` module that calls `z.object` or similar, or Zod ends up in the bundle. Constants and pure functions go in modules without Zod (`note-constants.ts`, `expense-constants.ts`, `note-layout.ts`).

## Known issues and tips

- **Moving or renaming the repo folder on Windows breaks `node_modules`**: pnpm uses links with absolute paths. Reinstall with `CI=true pnpm install` (in PowerShell: `$env:CI='true'; pnpm install`), because without a terminal pnpm refuses to purge the directory.
- **`shared` is consumed as TypeScript source**, uncompiled. The API resolves it through `exports` (`./src/index.ts`) and Angular through `paths` in `apps/web/tsconfig.json`. If another entry point is added it must be declared in both places.
- **`"sideEffects": false` in `shared` is what keeps Zod out of the web bundle.** Do not add code with import-time side effects. If the web ever imports a Zod schema (for example to validate forms), the initial bundle will grow by about 435 kB: consider `zod/mini`.
- **If a web test imports `shared` code that uses a package that is only a dependency of `shared`** (such as `zod`), the test builder cannot find it: add it as a dependency of `web`. It is not needed today because it is dropped at compile time.
- **Angular inline templates**: do not write backticks inside them, not even in HTML comments; they close the template literal.
- **Content-Security-Policy**: nginx lists the hashes of the inline scripts Angular puts in `index.html`. The web Dockerfile computes them at build time and fills the `__SCRIPT_HASHES__` placeholder in `deploy/nginx/nginx.conf`, so changing the inline theme script needs no manual step. Styles use `unsafe-inline` because Angular and PrimeNG inject them.
- **`pnpm deploy` needs `--legacy`** in the API Dockerfile (pnpm 10 requires it if the workspace does not inject packages).
- **The API is bundled with esbuild**, leaving `dependencies` external and bundling `@rayrecords/shared` inside (which is why it is a `devDependency`). A new runtime dependency must go in `dependencies`.
- **Both Dockerfiles copy the `package.json` of every workspace package** so that `--frozen-lockfile` works. A new workspace package needs its `COPY` line in both.
- **`ng new` fails with `pnpm dlx` inside a workspace**: use `npx @angular/cli@latest`.
- **The seeder wipes all data collections** (not the access ones): do not change the guards.
- **`Secure` cookie and development**: the cookie is only marked `Secure` if the request arrived over HTTPS. On `http://localhost` it is not, so the session works without a certificate.
- **nginx passes `Host` with the port** (`$http_host`): the API compares the browser's `Origin` with that host; with `$host`, logins on `127.0.0.1:8080` would fail.
- **Passwords use scrypt** (`node:crypto`) instead of argon2: it avoids a native dependency in the Alpine image. The stored format carries the parameters, so the algorithm can be changed later.

## CI

`.github/workflows/ci.yml` defines three jobs:

1. `check`: `pnpm install --frozen-lockfile`, `typecheck`, `test` and `build`, on every push to `main` and every pull request.
2. `images`: only on push to `main`, builds `rayrecords-api` and `rayrecords-web` and publishes them to GHCR tagged `latest` and with the commit SHA. The web image takes the PrimeUI key from the `PRIMEUI_LICENSE` secret.
3. `deploy`: after `images`, connects to the server over SSH (`environment: production`), copies the compose files to `~/rayrecords/deploy` and runs `TAG=<sha> docker compose pull && up -d`. Secrets required in GitHub: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` (dedicated key, no passphrase) and `DEPLOY_KNOWN_HOSTS` (`ssh-keyscan <host>`). `~/rayrecords/deploy/.env` must exist on the server.

**Git flow:** trunk directly on `main`. Commits follow Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`); every push to `main` goes through CI and, if it passes, deploys automatically. To roll back: `TAG=<previous-sha> docker compose up -d` on the server. Dependabot opens weekly dependency PRs.

Images are always built in CI (or locally for testing): the 4 GB server never runs `pnpm install` or `ng build`. The app is served through a Cloudflare Tunnel (`cloudflared` container).

## Bank statement and expense catalog

- Supported format (`Data,Concepto,Saldo,Importe,Data operación,Data valor`, `dd-mm-yyyy` dates, amounts like `-5.77 €` with floating-point noise). **"Data operación"** is used as the movement date and amounts are rounded to cents. If the bank gets the year wrong on some rows (late December with the following year) it is corrected and a warning is shown.
- `pnpm --filter @rayrecords/api sync-catalog` (in Docker: `node dist/cli/sync-catalog.js`) adds the default categories and the bank rules (`BANK_RULES`), computes `merchantKey` for earlier movements and applies the rules to those that had no category. It is idempotent and only adds. **Run it once against the real database.**
- Ambiguous merchants are deliberately left out of `BANK_RULES`: they are decided in the "Revisar" (review) tab.
- Review is keyboard-driven: `1`–`9` and `0` pick a category (always the same one per number; `0` is Otros, "Other"), `Intro` (Enter) accepts the suggested one, `C` searches for another category (Enter confirms the first), `S` skips, `Z` or `Ctrl+Z` undoes, `R` toggles remembering the decision.
