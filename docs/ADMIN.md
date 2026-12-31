# User administration, roles, services and account security

How accounts work: who may use what, how an admin manages users from the web, and how passwords,
sessions and the audit log protect them. The endpoints are listed in [API.md](API.md); the
collections and indexes in [ARCHITECTURE.md](ARCHITECTURE.md).

## Model

Every account is a document of `users` (shared by all users; their data lives in their own
prefixed collections, see "Users and data isolation" in ARCHITECTURE.md).

| Field                                                                     | Meaning                                                                                                                                                                    |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `username`                                                                | Login id. Lowercase, `[a-z0-9._-]`, 3 to 64 characters, unique **case-insensitively**, immutable                                                                           |
| `role`                                                                    | `admin` or `user` (missing means `user`)                                                                                                                                   |
| `sections`                                                                | What the account may use, section by section (see below), for an admin too. Missing means every section of its `services`                                                  |
| `services`                                                                | The services of those sections, written with them. Alone (accounts older than the sections) a `user` has them whole and an `admin` everything; missing means every service |
| `status`                                                                  | `active` or `disabled` (missing means active)                                                                                                                              |
| `mustChangePassword`                                                      | Set by a temporary password: until it is changed only the forced-change screen works                                                                                       |
| `failedLogins`, `lockedUntil`                                             | The login lockout                                                                                                                                                          |
| `passwordResetRequestedAt`                                                | A pending «forgot password» request from the login (see "Forgotten passwords")                                                                                             |
| `displayName`, `email`, `phone`, `address`                                | Contact data; the user edits them in «Mi cuenta», an admin on the user page. `email` is unique when present                                                                |
| `notes`                                                                   | The admin's internal note about the user; never shown to the user                                                                                                          |
| `createdAt`, `createdBy`, `updatedAt`, `lastLoginAt`, `passwordChangedAt` | Dates shown in the administration                                                                                                                                          |

`User` (what `/auth/login` and `/auth/me` return) carries the **effective** `sections`, their `services`, the role,
`mustChangePassword`, `displayName` and `email`, so the web never has to work them out.

## Roles

- **admin**: the administration area (`/admin/*` in the web and the API) and, with Listas, the
  element inspector. The administration comes with the role and nothing else, so an admin can change
  their own sections (to try the app as a shop or a salon would see it) without locking themselves
  out; with none they land on «Usuarios».
- **user**: only the sections granted to it, at least one. It never sees the administration.

The first admin is made with the command line (`create-user` then `set-role <name> admin`); from then
on admins manage users from the web. `set-role <name> <role> [--services a,b.c]` takes whole services
and single sections. It demotes with the same rule as the API: a `user` needs at least one section,
so it refuses when the account would be left with none unless `--services` sets them in the same
step. Both compute the change with one helper (`accessChange` in
`apps/api/src/modules/auth/users.ts`), which writes only when the access really changes. An admin
with every section stores no list at all, so a section added later is theirs too.

## Services, sections and route map

The catalogue is `packages/shared/src/services.ts` (no Zod, so the web can import it): the services
with their sections, each with an id (`management.stock`) and its label. With it go the pure rules:
`expandSections` (service or section ids to sections, canonical order, unknown ids dropped),
`compactSections` (a whole service as its own id: the audit log and the commands), `effectiveSections`
(what a stored account may use) and `sectionsProblem` (a `user` needs at least one).

| Service        | Label          | Sections (`<service>.<id>`) and their screens                                                                                                                                                 |
| -------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `personal`     | Personal       | `notes` `/notas`, `lists` `/listas`, `calendar` `/calendario`, `expenses` `/gastos`                                                                                                           |
| `management`   | Gestión        | `dashboard` `/dashboard`, `stock`, `sales` `/gestion/ventas`, `tickets`, `cash` `/gestion/caja`, `purchases` `/gestion/compras`, `suppliers` `/gestion/proveedores`, `exports` `/exportacion` |
| `restaurant`   | Restauración   | `reservations` `/restauracion/reservas`, `service` `/restauracion/servicio`, `plan` `/restauracion/plano`, `settings` `/restauracion/ajustes`                                                 |
| `appointments` | Citas          | `dashboard` `/dashboard`, `agenda`, `clients` `/citas/clientes`, `services` `/citas/servicios`, `page` `/citas/pagina`, `exports` `/exportacion`                                              |
| (admin)        | Administración | `/admin/usuarios`, `/admin/actividad`                                                                                                                                                         |

The dashboard and the exports are one screen each for the whole business, in the group «Negocio» of the
side bar. Any of their sections opens them (`DASHBOARD_SECTIONS`, `EXPORT_SECTIONS`), and each one
brings the part of its own service: somebody with Gestión and Citas but only the dashboard of Citas
sees nothing of the sales there. Nobody lands on the exports when signing in unless they have nothing
else.

**Adding a section** is one entry in the catalogue, one in `core/nav/areas.ts` (its address and icon)
and its routes in `ROUTE_ACCESS`. Accounts with a stored list start without it; the rest have it.

**Enforcement.** The API is the authority. `ROUTE_ACCESS` (`apps/api/src/modules/auth/access.ts`) is
one table from route prefix to the sections that open it (any of them is enough), split in read,
write or a single method where it matters; the longest prefix wins. At start-up a hook refuses to
boot if a route is not classified, so a new one cannot be left open by mistake. The auth guard
answers 403 `service_forbidden` (or `admin_only`) before the handler runs.

A screen often reads what another one manages: the till needs the products and the plan is needed to
place a reservation. Each section alone opens all its screen needs and no more:

| Routes                     | Read                                     | Write                                                |
| -------------------------- | ---------------------------------------- | ---------------------------------------------------- |
| `lists`                    | lists, notes, calendar                   | lists                                                |
| `lists/:id/items`, `items` | lists                                    | lists                                                |
| `events`                   | calendar, lists                          | calendar, lists                                      |
| `capture`                  |                                          | notes or lists                                       |
| `stock/products`           | stock, sales, purchases, suppliers       | stock, purchases (deleting: stock)                   |
| `stock/categories`         | stock, sales                             | stock                                                |
| `tickets`                  | the list: tickets, cash; `lookup`: sales | selling: sales; edit, void, reopen: tickets          |
| `vouchers`                 | the list: tickets; one by code: + sales  | issuing: sales; voiding: tickets                     |
| `manufacturers`            | suppliers, stock, purchases              | adding: suppliers, stock, purchases; rest: suppliers |
| `business`                 | everyone (the shell shows name and logo) | tickets                                              |
| `restaurant/plans`         | plan, reservations, service              | plan (a copy: + service)                             |
| `restaurant/reservations`  | reservations, service                    | reservations (editing one: + service)                |
| `restaurant/settings`      | the four                                 | settings                                             |
| `appointments/settings`    | agenda, services, page                   | agenda, services, page                               |

Any other prefix belongs to one section. `health`, `auth`, `account` and the public pages (`book`) are
open; those pages check that their owner is active and has Citas.

Some answers depend on the section, inside the handler:

- `GET /calendar` leaves the items of the lists out without Listas.
- `POST /capture`: without Listas all of it becomes a note; without Notas it must name a list (400
  `list_required`).
- `PATCH /appointments/settings` takes each part from its section: the services from Servicios, the hours from Agenda and the rules from Página pública (403 otherwise).
- `POST /tickets` with an `appointmentId` also needs the Agenda of Citas: it changes the appointment.
- `exports` checks the section of each block (`section` in `packages/shared/src/data-export.ts`).
  The Exportación of Gestión alone exports every management block: it is what an accountant gets.

New users start with the whole of Personal (`DEFAULT_NEW_USER_SECTIONS`).

**The web** only mirrors the rules for comfort:

- `core/nav/areas.ts` says what opens what: each section carries its `access`, and `accessOf`,
  `canVisit`, `visibleAreas` and `firstAllowedUrl` derive from it (an address in none of the sections
  takes the access of its area; anything else, such as `/cuenta`, is open to everyone).
  `AuthStore.can(...)` answers for the signed-in user.
- Links from one screen to another: `*appIfCan="'/gestion/stock'"` (`core/auth/if-can.ts`) leaves
  the link out, and `[routerLink]="auth.link(url)"` turns a name in a table into plain text.
- Guards: `authChildGuard` on the app's parent route checks every address with `canVisit` (nested
  and unknown sub-pages included); an address the user may not open sends them to the first
  allowed section with a notice. `homeGuard` on the root (first allowed section, or `/cuenta` for
  a user with none). The four guards share one helper that makes sure the session is known.
- The palette only offers the commands, chips, shortcuts and searches of the user's sections, and
  capture with Notas or Listas. Shift+N/L/C/G and Alt+arrows skip the sections the user lacks.
- Navigating the app never requests an endpoint the user may not use; a 403 only comes when an admin
  changes the user's sections while they work.
- The HTTP interceptor only updates the user: 403 `password_change_required` marks the change as
  pending; `service_forbidden` / `admin_only` read the user again (an admin may have changed them).
  The shell follows the user: a pending change opens `/cuenta/contrasena`, and a screen that is no
  longer theirs goes to the first one that is with the one notice «Ya no tienes acceso a esa
  sección.».
- The shell reads the user again when the window regains focus (at most every 30 s) and after an
  admin edits their own account, so a change of sections, role or status shows without reloading.

## Account security

### Passwords

Rules (`packages/shared/src/password-rules.ts`, shared by the API and the live checklist of the
web): 12 to 256 characters, not containing the username, not one of a list of common passwords,
and different from the current one when changing it. The API answers 400 `weak_password` with the
broken rules as `details`. Hashing is scrypt (unchanged).

Ways a password is set:

| How                           | Who                 | Effect                                                                       |
| ----------------------------- | ------------------- | ---------------------------------------------------------------------------- |
| «Mi cuenta» › Seguridad       | the user            | Needs the current password; closes the user's other sessions, keeps this one |
| Temporary password            | an admin            | `mustChangePassword`; closes all the user's sessions                         |
| Invitation link (on creation) | the new user        | Valid 7 days, once                                                           |
| Reset link (user page)        | the user, via admin | Valid 24 h, once; creating one voids the earlier unused links of the user    |

### Password links

`/restablecer?token=…` is public. The raw token appears only in the URL the admin copies; Mongo
keeps its sha256 (`password_tokens`, with a TTL index). Using a link is atomic (two tabs cannot both
use it), closes every session of the user and does **not** sign in: the user logs in afterwards
with the new password. Unknown tokens answer 404, used or expired ones 410 with their own code, so
the page can say which. The link's host comes from the request's `Origin` (or protocol and host).

### Demo links

An admin can give somebody a way into a demo account (`demo: true`, see
[DEVELOPMENT.md](DEVELOPMENT.md)) without a password: «Crear enlace de acceso», in the header of its
user page. `/demostracion?token=…` signs in by itself; only somebody with an account open in that
browser is asked first.

- **20 minutes, counted once.** They start when the link is first opened. Opened again meanwhile, on
  another device or after leaving, it enters until that same moment; later it answers 410. The session
  (`guest`) ends at that date and is never renewed, whatever is done in it.
- Unopened, a link waits 7 days. Each one is for somebody, so a new one does not void the others;
  «Cerrar todas sus sesiones» in Seguridad voids them all.
- A visitor can change the data, which everybody who enters that account shares, but not the account
  (403 `demo_locked`). `create-demo` puts the data back.
- A strip on top says how long is left. When the time is up the page is the same one, without a link:
  it says goodbye.
- Only the sha256 of the token is stored (`access_links`), and the audit log keeps who made each link
  and when it was opened.

### Forgotten passwords

There is no mail delivery, so the login's «¿Has olvidado la contraseña?» asks an admin instead:
the user types their username (prefilled from the login field) and presses «Solicitar
restablecimiento». `POST /auth/password-reset-request` is public and always answers 204, and the
page always shows the same neutral message, so it never tells whether the username exists.

- For an existing, **active** account it stores `passwordResetRequestedAt`. A repeat only refreshes
  the date; the audit log gets `password.reset_requested` («Restablecimiento solicitado») at most
  once an hour per user, with the account as target and no actor (anyone can type a username). A
  disabled account stores nothing, and a request stored before disabling is hidden until it is
  enabled again.
- The request is **resolved** (the field is cleared) when an admin creates a reset link or sets a
  temporary password, or when a new password is set by the user («Mi cuenta», a password link, the
  `create-user` command on an existing name): `storePassword` (the only place that stores a
  password, also used by `upsertUser`) clears it, and so does `createPasswordToken` for a reset link.
- The admin sees it in three places: a «Pide contraseña» label next to the state in the users table
  (and «Pide contraseña» in the state filter, also reachable as `/admin/usuarios?estado=reset-requested`);
  a callout at the top of the user's Seguridad tab, «Solicitó restablecer la contraseña el …», with
  «Crear enlace para restablecer» right there; and a notice when an admin enters the app (after the
  login, or loading it with a session; once per sign-in). The shell asks
  `GET /admin/password-reset-requests`, which reads only the accounts that asked: one request names
  the person and links to their Seguridad tab, several say how many and link to the filtered list.
- Limit: 5 requests per IP in 15 minutes.

### Login lockout and rate limits

- 5 wrong passwords in a row lock the account for 15 minutes (`failedLogins`, `lockedUntil`). A
  locked account answers the same generic 401 as wrong credentials (no user enumeration) and the
  attempt is audited. An admin can unlock it earlier.
- A wrong **current** password in «Mi cuenta» counts too, so a stolen session cannot be used to
  guess the password; when that locks the account every session of the user is closed (401
  `account_locked`). A lock reached at the login does not close sessions.
- A disabled account answers 403 `account_disabled`, but only after a correct password.
- Per-IP limits: login 10 per 15 min, password change 10 per 15 min, password links 30 per 15 min,
  reset requests 5 per 15 min.
- `TRUST_PROXY`: the client IP comes from `X-Forwarded-For` only when the peer is a trusted proxy
  (loopback and private networks by default, see DEVELOPMENT.md), so a client cannot dodge the
  per-IP limits by writing a new header on each request.

### Sessions

`sessions` stores the sha256 of the cookie token. The public id of a session (what «Sesiones» and
the API show) is the sha256 of that stored id: opaque, derived, with no extra field. A user can
close any other session or all of them; the current one is closed by logging out. An admin can
close all the sessions of a user; disabling a user or setting a temporary password closes them too.

### Viewing the app as another user

An admin can open the app as a user (`POST /admin/users/:id/impersonate`, «Ver como este usuario»
in the header of the user page) to see exactly what they see and help with a problem, without
their password. The session stays the admin's: it gets an `impersonation` field (`userId`,
`allowWrites`, `startedAt`, `expiresAt`) and, while it holds, the guard answers every request as
the target: their data prefix, their services, their role. `request.impersonation` keeps the admin,
and the audit log names the admin as the actor of anything done meanwhile.

- **Read-only by default.** Any write answers 403 `impersonation_read_only` unless the admin ticked
  «Permitir cambios en sus datos» when starting (`allowWrites`).
- **Never** the administration, nor the user's own account: writes to `/account/*` and `/auth/*`
  (password, sessions, preferences) answer 403 `impersonation_forbidden`. Reading `/account` is
  allowed (it is what they see).
- **Who:** not oneself, another admin or a disabled account (409 `cannot_impersonate_*`; the pure
  rule is `impersonationProblem` in `account-rules.ts`, shown by the web as the button's reason).
  A view cannot be started from inside another one, since the administration is out of reach.
- **Ends** by hand (`DELETE /auth/impersonation`, «Volver a mi cuenta»), after
  `IMPERSONATION_MINUTES` (60), or as soon as it no longer holds: the admin is no longer an admin,
  or the target was disabled, made admin or deleted. The guard checks that on every request; when
  it fails it removes the field and logs the end (`reason: expired | invalid`), and a request meant
  for the target answers 409 `impersonation_ended` instead of running on the admin's data
  (`/auth/me`, logout and the end itself answer as the admin).
- A pending forced password change of the target does not lock the view (`mustChangePassword` is
  `false` while viewing); it is theirs to make. Logging out closes the admin's session.
- **Audit:** `impersonation.start` (with `allowWrites` and the minutes), `impersonation.end` (with
  the reason: `stopped`, `expired` or `invalid`) and one `impersonation.write` per successful change
  (method, route and status), all with the admin as actor and the user as target. The user does not
  see these events: there is no activity screen of one's own yet.

In the web the app reloads from scratch when the view starts or ends (`PageReload`), so no store
keeps the other user's data. While viewing, a strip above the bar (`ImpersonationBar`) says whose app
it is, the mode and until when, with «Volver a mi cuenta» (also in the user menu, which hides «Mi
cuenta»); at its end time it ends the view by itself. Theme changes apply for the visit only.

The strip must match the session on every page, also one that did not start or end the view:
another tab left open, or a page the browser restores from its back/forward cache with the back
button. Every signed-in API answer carries `x-session-view` (`SESSION_VIEW_HEADER`: the user id,
plus the admin's while viewing); when it is not the app on screen, `AuthStore` reads `/auth/me`
again and reloads into the right one (the user's app at `/`, or the admin's at the user's page).
Starting, ending and logging out also tell the other tabs (`SessionSync`, a `BroadcastChannel`),
and a `pageshow` from the back/forward cache reads the session again. `/login` opens the app
instead while a session exists.

### Audit log

`audit_events` records sign-ins (successful, failed with the reason, locks), logouts, account
changes (fields, role, services, status), deletions, unlocks, password changes, links and reset
requests, closed sessions and views of the app as another user, with the actor, the target, the IP and the user agent. It never stores passwords, tokens
or hashes; failed sign-ins of unknown usernames are stored without the typed name (people type their
password there by mistake). Events expire after a year (TTL). The «Actividad» screen filters by user,
action and dates and loads older pages with a cursor. The `_id` of an event carries its time, so the
log is sorted and paged by `_id` alone (the cursor is the `_id` of the last event of a page); a
request that records several events writes them in one `insertMany` (`recordAudits`).

## Administration invariants

- An admin cannot disable, demote or delete **their own** account (409 `self_action`).
- There must always be at least one active admin (409 `last_admin`). The check runs again after the
  write and rolls back the fields of that request if a concurrent change left no admin.
- The **primary** account (the first one, with no data prefix) cannot be deleted: its collections
  are the unprefixed ones and cannot be told apart from shared ones.
- Deleting asks for the username typed again (`confirmUsername`), disables the account first and
  then drops exactly the collections with that user's prefix.

The pure rules (`isActiveAdmin`, `accountChangeProblem`) live in
`packages/shared/src/account-rules.ts` (no Zod); the API turns a problem into the 409 and the web
(`protectedReason`, `deleteBlockedReason` in `features/admin/users-logic.ts`) into the reason shown
next to the button. The user
detail carries `lastActiveAdmin` (this is an active admin and no other one exists), counted by the
server, so the web explains disabled actions (own account, last admin, primary account) next to the
button without loading the other admins.

## The user page

`/admin/usuarios/:id` (`features/admin/user-page.ts`) opens with a summary header: the initials
avatar, the name, `@username`, the role and state badges, email · phone · last login, and the
reset link as the key action on the right (it opens Seguridad and shows the link there), next to
«Ver como este usuario» (see above). Under it,
four tabs kept in the address as `?tab=perfil|acceso|seguridad|actividad` (no parameter is
Perfil), so a reload, «back» and a shared link open the same tab. The tabs are a `role="tablist"`:
the arrows move between them (wrapping), Home and End go to the ends, and only the open one is in
the tab order.

| Tab       | Content                                                                                                                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Perfil    | «Datos de contacto» and «Rol y servicios», side by side from a laptop up                                                                                                                                  |
| Acceso    | «Estado de la cuenta» (the active switch, with its confirmation; whether a password change is forced, which only a temporary password sets) and «Notas internas»                                          |
| Seguridad | A pending password request as a callout on top; reset link, temporary password, unlock, close sessions; last login, open sessions and password date; the danger zone (delete by typing the username) last |
| Actividad | The latest 10 events of the user (scrolling inside the card), with a link to the full «Actividad» screen filtered by them                                                                                 |

Cards read as text, each field a small label over its value. The cards with data to change
(contact, role and services, notes) have «Editar», which turns that card into fields in place with
«Guardar» and «Cancelar»; cancelling drops what was typed, saving goes back to reading, and a
refused save keeps the card open with the field marked. Saving one card never wipes what is being
typed in another. Each tab is laid out for a 1366×768 laptop without page scroll; on a phone
the cards stack and the tabs scroll sideways.

**Structure.** The page keeps the header, the tabs and the loading; each tab is a component of its
own (`user-profile-tab.ts`, `user-access-tab.ts`, `user-security-tab.ts`, `user-activity-tab.ts`)
that receives the user and emits the user the server answers after a change. The editable cards
are one component, `edit-card.ts`: the host gives the read view and the fields as templates
(`<ng-template cardRead>`, `<ng-template cardEdit>`), fills the fields on `opened`, saves on `saved`
and calls `close()` when the save went through; the card owns whether it is editing and the focus.
Each request runs through `Pending` (`pending.ts`: busy while it runs, the API's message on
failure). The temporary password (typed or «Generar», with its live rules) is one component,
`temp-password-field.ts`, shared by Seguridad and «Nuevo usuario». The header's reset shortcut opens
Seguridad with a request the tab takes once. The Actividad tab reads the latest events each time it
opens. «Nuevo usuario» is only rendered while open, so each opening starts empty.

**Choosing services.** «Rol y servicios» (in edit mode) and «Nuevo usuario» share one component,
`features/admin/service-cards.ts`: the role as Usuario / Administrador, then one card per service with
its icon, name and a switch for the whole of it. While it is on, its sections show under it as chips
to leave out one by one, with the count («3 de 8 secciones»); with only some of them the switch stays
half way and pressing it turns the rest on. An admin, the own account included, chooses the same way,
with a line saying that Administración always stays. Read mode shows a chip per service, with the
sections in brackets when they are not all.

## Decisions and rejected alternatives

- **Two roles (admin, user) plus services, no manager/staff roles yet.** Today every installation is
  one owner plus a few people with their own data; the useful distinction is _what_ someone may use,
  not a hierarchy. Staff roles only make sense with shared business data (several people working on
  the same stock and tickets), which needs a different data model (see ROADMAP.md). Adding roles
  before that would be names without behaviour.
- **Sections on the user, grouped by service, not per-route permissions.** What an admin decides is
  which screens someone gets, so that is what the account stores, with one switch per area for the
  usual case. The matrix from routes to sections lives in the code and is tested section by section; a
  permission per endpoint would be unreadable in the UI and easy to get wrong. Reading and writing are
  not separate permissions either: nobody has asked for a screen that only looks.
- **A new field instead of narrower values in `services`.** The `services` stored on an admin were
  ignored until sections existed, and they may be old and short (a promoted user, an admin created
  before Citas). Honouring them would have closed screens to a working owner without anyone asking, so
  they still count for nothing: only an explicit `sections` list limits an admin.
- **Missing means all.** Existing accounts keep working with no migration; a user created from the web
  always gets an explicit list, and does not get later sections by surprise.
- **Forgot-password requests go to the admin, not to an email.** Same reason as the links: there is
  no delivery. The request is a date on the user, not a collection of its own: there is at most one
  pending request per user and it disappears with the password change that answers it. Rejected: a
  notification table (more to keep in sync for a handful of accounts) and showing the request to
  the user (it would reveal that the username exists).
- **Links instead of email.** The server has no mail delivery configured and the installations are
  small: the admin copies the link and sends it by whatever channel they already use. The token
  design (hashed, one use, short expiry, voided by a new one) is the same an email flow would use,
  so adding delivery later only changes how the link travels.
- **Temporary password as an alternative.** For someone sitting next to the admin a link is
  overkill; the forced change keeps the admin from knowing the final password.
- **Generic 401 for locked accounts.** Saying "locked" would confirm the username exists.
- **Disabled reported after a correct password only.** Same reason; whoever knows the password
  deserves to know why they cannot enter.
- **Case-insensitive usernames via a collation index** rather than lowercasing old data in place:
  old accounts keep their stored form and `Ana`/`ana` can no longer coexist.
- **Session public id derived by hashing** rather than a stored random id: no migration, nothing to
  keep in sync, and the stored hash is never exposed.
- **No self sign-up.** Accounts are created by an admin or the command line.
