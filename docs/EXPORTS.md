# Exports: one for the whole business

Status: **built** for `management` and `appointments`; the rest of the document is design.

Exports are **one common module** (period, formats, packaging, preview, generation, jobs). Each
service plugs in its own **blocks**: what it can export and how it builds the rows. There is **one
screen**, `/exportacion`, in the group «Negocio» like the dashboard: it offers the blocks of every
service the user has (`packages/shared/src/services.ts`), and one download joins them.

| Service                     | What it exports (blocks)                                                                                       |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `management` (Gestión)      | Cash closes, sales by VAT, issued invoices, tickets, purchase invoices, sales by category. For the accountant. |
| `restaurant` (Restauración) | Reservation book, covers and occupancy by service, no-shows and cancellations, customer list.                  |
| `appointments` (Citas)      | Appointments, attendance and no-shows, income by service and professional, issued invoices, client list.       |
| `personal` (optional)       | Expenses by category and account, movements, and the full JSON backup.                                         |

The app does **not** do the tax work (no VAT returns, no model 303 or 130, no ledger entries): the
business leaves that to its accountant (`gestoría`). Exports only hand over clean, consistent data.

It grew out of «Caja / Exportar», whose tables (`apps/api/src/modules/cash/export.ts`) are the first
blocks of the `management` provider.

## 1. The common module

### 1.1 What every export has

- **Period**: a month, a quarter, a year or a range of months (`2026-11`, `2026-T4`, `2026`,
  `2026-01_2026-06`). Default: last month.
- **Blocks**: what to include, ticks with one line each. Each block declares its formats, whether it
  is on by default, and options of its own (a switch, a filter).
- **Format**: Excel (.xlsx), PDF and CSV.
- **Preview**: the figures of the period, the checks of each provider (for example sales against
  closes) and the first rows of each block.
- **Header** of every document: the business (`BusinessSchema`: name, tax id, address), the services,
  the period and when it was generated.

### 1.2 Packaging rule

The user never picks «ZIP»; it follows from the selection:

| Selection                                        | Result                                                           |
| ------------------------------------------------ | ---------------------------------------------------------------- |
| One block, one format                            | That file alone (`gestion-cierres-2026-11.pdf`).                 |
| Several blocks, Excel                            | One workbook, a sheet per block plus «Resumen» with the checks.  |
| Several blocks, PDF                              | One PDF: a summary page, then a section per block, page numbers. |
| Both formats, or «Un archivo por mes» on a range | ZIP (a folder per month when split).                             |
| CSV with several blocks                          | ZIP (CSV has no sheets).                                         |

Excel cells are real numbers with a euro format and dates as dates, so the accountant can filter
and add up; the totals rows are written as values (a streamed sheet cannot hold formulas over rows
it has already let go). File names come from `exportPlan` in `shared`:
`<service>[-<block> when only one]-<period>.<ext>`, with the period as `2026-11`, `2026-T4`, `2026`
or `<from>_<to>`. With blocks of several services the file is `negocio-<period>.<ext>`; a CSV holds one
block, so it keeps the word of its own service.

**The figures of the services are never added up.** «Resumen», the first page of the PDF and the
preview give those of each service apart: an appointment charged at the till is in both, by its price in
Citas and by its ticket in Gestión. The dashboard is where they come together, counting it once.

### 1.3 Provider contract

Each service registers a provider in the API. The core knows nothing about tickets or reservations.

The catalogue lives in a Zod-free module of `shared` (`data-export.ts`), so the web reads it
without pulling Zod into the bundle and the API checks requests against the same list:

```ts
interface ExportBlockDef {
  id: ExportBlockId; // 'management.invoices'
  service: ServiceId;
  label: string; // 'Facturas emitidas'
  hint: string; // one line under the tick
  fileWord: string; // 'facturas', in file names
  defaultOn: boolean;
  options?: ExportOptionId[]; // 'invoicesInSummary'
}

// apps/api/src/modules/exports/types.ts
interface ExportProvider {
  /** Reads the period once; the session answers the figures, the checks and each table. */
  open(data: Collections, ctx: ExportContext): Promise<ExportSession>;
}

interface ExportSession {
  figures: ExportFigure[];
  checks: ExportCheck[];
  table(id: ExportBlockId): Promise<BlockTable>; // columns, rows (iterable or async), rowCount, footer
}
```

- The **writers** (`writers.ts`: CSV, Excel, PDF) only render `BlockTable`, so a new service adds
  no writer code. `package.ts` applies the packaging rule and streams the file or the ZIP.
- Table builders are pure functions with their tests (`management-tables.ts`, `closesTable`).
- A provider is registered in `EXPORT_PROVIDERS` (`providers.ts`). `openExport` opens the period only in
  the services of the blocks asked for, once for every file of a ZIP.

### 1.4 Screen

`features/exports/export-page.ts`, at `/exportacion`. Top to bottom: Periodo, «Qué incluir» (a list
per service when the user exports several), Formato («Un archivo por mes» when the period spans
months), Vista previa (figures, checks and blocks of each service), Descargar (with the file name it
will get, and progress for long ones). The old addresses of each area lead here.

The last selection is remembered (`rayrecords.exports`), so the monthly export is: open, check the
month, download. The first time it starts from the one kept for Gestión when each service had a screen
of its own (`rayrecords.exports.management`).

### 1.5 API

| Method | Path                                                                     | Does                                                       |
| ------ | ------------------------------------------------------------------------ | ---------------------------------------------------------- |
| `GET`  | `/exports/preview?from&to&blocks&invoicesInSummary`                      | Figures, checks and the first rows of each block.          |
| `GET`  | `/exports/file?from&to&blocks&invoicesInSummary&formats&splitByMonth`    | The file or the ZIP, streamed, with `Content-Disposition`. |
| `POST` | `/exports/jobs` · `GET /exports/jobs/:id` · `GET /exports/jobs/:id/file` | Background jobs (phase 3).                                 |

`from` and `to` are days; `blocks` and `formats` are comma lists. There is no catalogue endpoint:
the screen reads the blocks from `shared` and shows those of the sections the user has.

Access: each block names the section that opens it (`management.exports`), and a request needs that of
every block it asks for (`service_forbidden` otherwise; see [ADMIN.md](ADMIN.md)). The section is
enough by itself: an accountant gets the figures without the till.

Every export is to be written to the activity log (who, service, blocks, period), since it takes
data out: phase 2, with the `sensitive` blocks.

### 1.6 Personal and health data

Restaurant and appointment exports may carry names, phones and, for clinics, health data (a special
category under the GDPR). Blocks marked `sensitive`:

- are off by default and say what they contain before downloading;
- never include clinical notes or treatment details: only what billing needs (name, tax id,
  service, amount). Clinical records, if they are ever built, export through their own flow;
- are logged with the block names, so the business can answer who took what out.

### 1.7 Generation and performance

**Volumes.** A busy shop: ~300 tickets a day, ~110,000 a year, one close a day. A clinic or a
hair salon: a few dozen appointments a day. Only ticket-level blocks are large.

**Decision: stream in the API process; no worker threads in phase 1.**

- Read with a Mongo cursor sorted by date, never the whole period in memory; write while reading
  (Excel with a streaming workbook writer, PDF with a streaming writer, ZIP with a streaming
  archiver), piped into the response. Memory stays flat whatever the range: it matters on the 4 GB
  server and on a customer's PC in the desktop version.
- Worker threads (`node:worker_threads`, a pool of 1–2) only if a measured export blocks the event
  loop more than ~200 ms, and then only for the PDF of a ticket-level block.
- Up to 12 months are generated on the spot. Longer ranges, or more than ~50,000 rows, become a
  background job: an `export_jobs` document with its state and progress, the file on a volume, a
  notice when it is ready, deleted after 24 h (TTL index).
- One export at a time per user (409 `export_running`).

**Libraries** (API only): `exceljs` (streaming `WorkbookWriter`), `pdfkit` (its standard Helvetica
covers accents and «€»; wide tables take a smaller type, down to 6 pt, before cells are cut), and
`archiver` (ZIP stream).

## 2. Provider `management` (Gestión)

The first one, and the reason for the module: what the shop's accountant asked for.

### 2.1 What the accountant asked for

1. Monthly sales broken down by VAT. Doubt: by product, or what was sold each day adding up to the
   month's total with VAT?
2. The cash closes of each month, as PDF or Excel.
3. The invoices, apart from the closes.
4. The closes keep **everything** (an invoiced sale is still money in the drawer), but the export
   gives the closes on one side and the invoices on the other.

### 2.2 What the rules say

As far as they shape the export; the accountant has the last word.

- **The sales ledger (`libro registro de facturas expedidas`) goes by VAT rate, not by product**:
  date, number, base, rate and VAT. A breakdown by product is a management report, not a tax one.
- **Tickets without an identified customer can go as one daily summary per rate** (`asiento
resumen`): same issue date, no customer, first and last number, base and VAT of each rate
  (Reglamento del IVA, art. 63.4; AEAT FAQ on the ledger).
- **Invoices with a customer go one by one**: number, date, customer, tax id, base, rate, VAT,
  total. Here: tickets with `customer` (qualified simplified invoices) and the rectifying invoices
  of series `R`, which subtract and name the invoice they correct.
- **What an accountant usually asks for every month** (practice, not law): the sales summary or the
  issued invoices, the Z closes, the purchase invoices with VAT and the bank statements; card
  totals are checked against the terminal's settlements.
- **Retail under `recargo de equivalencia`**: no VAT return for those sales and no sales ledger.
  The closes still matter (income tax); the VAT blocks matter less.

**Answer to the doubt: by VAT rate, day by day.** One row per day and rate (first and last number,
base, VAT, total), adding up to the month and to the month by rate. By product or category is an
optional extra block.

### 2.3 Closes and invoices: two views of the same tickets

```
                   tickets of the period (issue date)
                 ┌──────────────────┴──────────────────┐
       without customer (plain tickets)        with customer + series R
                 │                                     │
     Sales by VAT: daily summary per rate      Issued invoices, one by one
                 └──────────────┬──────────────────────┘
                     together = sales of the period
                                │
     Cash closes: every ticket, as the drawer saw it (unchanged)
```

- The closes stay as stored, with one more column, «De ello, facturado», so nobody counts an
  invoice twice.
- The summary leaves the invoices out by default; the switch «Incluir las facturas en el resumen»
  gives the full daily VAT for an accountant who prefers it.
- **Check** (preview and «Resumen»): summary + invoices = sales of the period, and the closes
  against that, with the gap explained. The VAT blocks go by **issue date**; the closes by **close
  date**: a ticket sold on the 31st at 23:50 and closed on the 1st falls in different months, and
  the check says so.

### 2.4 Blocks

| Block                                        | Content                                                                                                           | Default | Phase |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------- | ----- |
| `management.closes` Cierres de caja          | One row per close (`closesTable`) + «De ello, facturado»; in PDF optionally each Z, one per page.                 | On      | 1     |
| `management.vat` Resumen de ventas por IVA   | Day, first and last number, rate, base, VAT, total; month by rate.                                                | On      | 1     |
| `management.invoices` Facturas emitidas      | One row per invoice and rate (`invoicesTable`, new), rectifying ones in negative with the original.               | On      | 1     |
| `management.tickets` Detalle de tickets      | Every ticket (`ticketsTable`). For audits.                                                                        | Off     | 1     |
| `management.purchases` Facturas recibidas    | Purchases with the supplier's invoice number, base and VAT by rate. Needs the supplier's tax id on manufacturers. | Off     | 2     |
| `management.categories` Ventas por categoría | Units and amount by category or product.                                                                          | Off     | 2     |

### 2.5 Questions for the accountant

1. **Recargo de equivalencia** or general regime?
2. Is the daily summary by rate enough, with invoices one by one, or one figure per day with them?
3. Excel or PDF, and does their software import a fixed layout? (Then a «Plantilla de la gestoría»
   block is cheaper than guessing.)
4. Do they want the purchase invoices from the app?
5. Vouchers: a sale paid with a voucher counts the day it is redeemed; a voucher issued in an
   exchange is not a sale. Agreed?
6. Must the card total per day match the terminal's settlements?
7. Gift vouchers sold for money: the app counts them as a sale the day they are charged (and not again
   when they are spent), but their VAT goes with the ticket that spends them (multi-purpose
   voucher). If everything the shop sells goes at one rate, should the VAT be declared when the
   voucher is sold instead (single-purpose)? And the VAT of one that expires unspent? Two columns tie the sales to the VAT: «Cheques regalo vendidos» (in the total, no VAT
   yet) and «Pagado con cheques regalo» (VAT, but already counted).

## 3. Provider `restaurant` (Restauración)

The restaurant has no till of its own yet (open orders on tables are not built): its **sales and
VAT come from `management`** when the business has both. Its own blocks are about the room:

| Block                                               | Content                                                                            | Default | Phase |
| --------------------------------------------------- | ---------------------------------------------------------------------------------- | ------- | ----- |
| `restaurant.book` Libro de reservas                 | One row per reservation: day, service, time, name, party, table, state, channel.   | On      | 2     |
| `restaurant.covers` Cubiertos y ocupación           | By day and service: reservations, covers, tables used, occupancy against capacity. | On      | 2     |
| `restaurant.noshows` No presentados y cancelaciones | By day and by customer; the rate of the period.                                    | Off     | 2     |
| `restaurant.customers` Clientes                     | Name, phone, email, visits, no-shows. `sensitive`.                                 | Off     | 2     |
| `restaurant.sales` Ventas por servicio              | Sales by service (lunch, dinner) and table, once orders exist.                     | Off     | later |

## 4. Provider `appointments` (Citas)

For businesses that work by appointment and keep a client record: physiotherapists, dentists, hair
salons, beauty, psychologists. See «Appointments area» in [ROADMAP.md](ROADMAP.md).

Fiscal points that differ from a shop, to confirm with an accountant:

- **Health services are usually VAT exempt** (Ley del IVA, art. 20.Uno.3º: physiotherapy, dentistry,
  psychology by qualified professionals); hair and beauty pay 21 %. The VAT blocks must handle
  exempt lines (base, no VAT, the exemption reason on the invoice).
- Many of these businesses are **self-employed** and keep the income tax ledger (`libro registro de
ventas e ingresos`) rather than or besides the VAT one.
- A professional invoicing a company may apply an **income tax withholding** (`retención`), which
  the invoice block must show.

| Block                                         | Content                                                                             | Default | Phase |
| --------------------------------------------- | ----------------------------------------------------------------------------------- | ------- | ----- |
| `appointments.list` Citas                     | One row per appointment: day, time, client, contact, service, price, state, origin. | On      | done  |
| `appointments.services` Ingresos por servicio | Appointments, attended, missed, cancelled and income of each service.               | On      | done  |
| `appointments.clients` Clientes               | Who came in those days: contact, visits, misses, income. Never the notes.           | Off     | done  |
| `appointments.invoices` Facturas emitidas     | Same shape as `management.invoices`, plus exemption reason and withholding.         | On      | later |

The income goes by the price of each attended appointment, not by what the till charged; that is in the blocks of `management`. The preview warns of past appointments nobody marked, since they do not count.

## 5. Provider `personal` (optional)

Expenses by category and account, the movements of a period, and the full JSON backup that the
roadmap already lists («Export and import all data as JSON»). Small, and useful to prove the module
works for a service without money from customers.

## 6. Phases

1. **Core + management** (done): the generic table, the writers (CSV, Excel, PDF), the packaging
   rule, the preview and file endpoints, the shared page (choice
   remembered), the `management` blocks (closes, VAT summary, invoices, tickets) and
   the closes-against-tickets check. «Caja / Exportar» points to it; the old
   `/cash-closes/export` endpoints are gone.
2. **Second provider and more blocks**: `restaurant` (it proves the contract with a service that
   has no money in it), `management.purchases` and `management.categories`, Z pages in the PDF,
   `sensitive` blocks with the activity log.
3. **Big ranges**: background jobs, progress, measured limits; worker threads only if measured.
4. **Appointments**: the provider is done; exempt VAT and withholding in the invoice block are not.
5. **Optional**: `personal` provider.
6. **One screen for the business** (done): `/exportacion`, blocks of several services in one file.
