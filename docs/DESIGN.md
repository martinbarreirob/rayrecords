# Interface design (phase 6)

A page in one tone and cards one step apart from it. Inspired by the system apps of a tablet: no borders and no shadows, big radii, pill controls, icon buttons that are full circles, one intense blue for the main action and for the current thing, and hairlines to split what lives inside a card. A single typeface (Inter, self-hosted). Two themes, dark ("Noche") and light, each with a high contrast variant that only strengthens the colours. A side bar with every section, icons at rest and names when it opens. Keyboard first (Ctrl+K opens the command palette). Primarily desktop use, adapted to mobile.

The rules that make it look like one piece:

- **Tone, not lines**: a box stands out by its background (`surface.card`, `surface.inset`), never by a border or a shadow (what floats has a soft one). A border exists only as the ring of a checkbox and as a hairline (`--line`) between the items of a list.
- **One blue**: `--accent` fills the main action and the current item. Text and icons in blue use `--accent-text`, which has the contrast that the fill colour lacks.
- **Pills and circles**: every control is 44 px high and fully round; next to the title of a screen, 48 px; small, 36 px. An icon alone is a circle.
- **A state is a dot**, inside a badge or next to a name; never a coloured stripe on the side of a card.
- **A row of a table lights up whole**: the highlight of a hovered or selected row fills it edge to edge and takes the corner of the group it is in; there is no rounded box inside the row.
- **A table has a little air over its first row and under its last one** (`--rows-pad`, 4 px), so that the round corners do not crowd the text. It is part of those two rows: their highlight reaches the corner.
- **An option of a menu lights up as a grey pill** inside the menu, never the whole row; the list has air all around (`--menu-gap`).
- **A line in a menu tells groups apart**, never one option from the next: what destroys something, what puts things back, what creates. It is centred, from text to text.
- **An open menu dims all the rest** and has no edge (`--menu-shadow`: the veil is a shadow of the menu itself, so any kind of menu has it with no element behind). A dialog and a bottom sheet dim more, with `--overlay`. What floats while the page stays in use (the open side bar, the pieces over the restaurant plan, the suggestions under a field) dims nothing: `surface.menu($dims: false)`.
- **Type**: 34/700 the title of a screen and the big figures, 22/700 a detail or a dialog, 17/600 a card, 15 the text, 13 what is secondary. Figures are tabular.

## When to use PrimeNG and when custom CSS

| Use **PrimeNG** (complex, accessible behavior already solved) | Use **custom CSS** (what defines the identity or is very specific)                             |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `p-table`: rows with selection, secondary tables              | Side bar, command palette (with capture), main tables                                          |
| `p-select`, `p-datepicker`: selectors and dates               | Notes canvas (cards, groups, dragging)                                                         |
| `p-checkbox`, `p-toggleswitch`, `p-inputnumber` when needed   | Kanban board and its dragging, notices (`app-toast`)                                           |
|                                                               | Modals and questions (`app-card-modal`), calendar grid, cards, chips, simple buttons and forms |

Rule of thumb: if you would have to reimplement keyboard handling, focus, ARIA and edge cases (tables, selectors), use PrimeNG. If it is a visual piece of the design, use custom CSS with the tokens. **Do not mix**: a normal button is `.btn`, not `p-button`.

The PrimeNG configuration (`providePrimeNgTheme()` in `core/theme/provide-primeng.ts`) is declared in the `providers` of the **routes** that use it, never in `app.config.ts`: this keeps its theming engine in lazy chunks, out of the initial bundle. A new screen using PrimeNG adds that provider to its route.

Each component is imported individually (`import { TableModule } from 'primeng/table'`), never a general module. PrimeNG is already styled with the tokens (see `styles/_primeng.scss`), so it changes with the theme alone. PrimeNG colors are not overridden with loose values: adjust the matching `--p-*` variable in `_primeng.scss` or use a token.

## Tokens (`apps/web/src/styles/_tokens.scss`)

| Group           | Tokens                                                                                                                                                                                                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surfaces        | `--bg` (page), `--surface` (card), `--surface-2` (a fill inside a card), `--surface-3`, `--surface-4` (on top of it, pressed), `--well` (sunken: a lane, an empty state), `--menu`, `--canvas*` and `--note` (the notes canvas), `--floor*` (the restaurant plan)            |
| Controls        | `--control`, `--control-hover`, `--control-press`, `--track`, `--thumb`, `--tint`, `--tint-text`                                                                                                                                                                             |
| Rows of a table | `--rows`, `--rows-hover`, `--rows-radius`, `--rows-pad`, `--rows-control`                                                                                                                                                                                                    |
| Lines           | `--line` (hairline), `--line-strong` (the ring of a checkbox)                                                                                                                                                                                                                |
| Text            | `--text`, `--muted`, `--faint`                                                                                                                                                                                                                                               |
| Accent          | `--accent`, `--accent-hover`, `--accent-press`, `--on-accent` (fills), `--accent-text` (text and icons), `--accent-soft` (the selected row)                                                                                                                                  |
| States          | `--danger`, `--success`, `--warning`, each with `-soft` (background) and `-solid` (dot); `--danger-fill` (a solid button)                                                                                                                                                    |
| Shape           | `--radius-xs … xl`, `--radius-menu`, `--radius-option`, `--radius-dialog`, `--radius-pill`, `--radius-control`, `--radius-container`                                                                                                                                         |
| Size            | `--text-2xs … 3xl`, `--space-1 … 7`, `--card-pad`, `--gap`, `--control-height` (`-sm`, `-lg`), `--row-height`, `--touch-target`, `--page-max`, `--page-gutter`, `--topbar-height`, `--bar-width`, `--bar-open-width`, `--rail-width` (what the page leaves free for the bar) |
| Motion          | `--motion-fast` (a hover), `--motion` (comes or goes), `--motion-slow` (travels), `--ease`; shared keyframes in `styles/_motion.scss`                                                                                                                                        |
| Layers          | `--z-*` (see [Layers](#layers))                                                                                                                                                                                                                                              |

**Surfaces re-aim the controls.** `--control` and its family are what a `.btn`, an `.input`, a `.segmented` or a `.badge` is painted with. The mixins of `core/ui/_surface.scss` (`card`, `inset`, `menu`, `dialog`) set them for what goes inside, so the same button reads well on the page (white), in a card (grey) and in a menu, with no rule of its own:

```scss
@use '../../../core/ui/surface';

// A card with its padding.
.panel {
  @include surface.card;
}

// A card whose content reaches its edges.
.rows {
  @include surface.card($pad: 0);
}

// A block inside a card.
.total {
  @include surface.inset;
}

// A floating panel.
.list {
  @include surface.menu;
  padding: var(--menu-gap);
}

// An option of a menu that cannot use `.dd-opt`.
.item {
  @include surface.option;
  min-height: var(--menu-row-height);
  padding: 0 var(--option-pad);

  // It starts a group: a hairline before it.
  &.danger {
    @include surface.group;
  }

  &:hover {
    @include surface.option-on;
  }
}
```

**No loose colors, ever**: no `#fff`, no `rgb(...)` outside `_tokens.scss`. Everything uses `var(--token)`, so the dark theme works on its own. The theme is applied with `data-theme="light|dark"` on `<html>`, and high contrast with `data-contrast="high"` on top of either; `@media (prefers-color-scheme)` is not used in components.

## Reusable global classes (`styles/_components.scss` and `_base.scss`)

| Class                                                                                                              | Use                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.page`                                                                                                            | Page container (max width and margins). Every screen starts with it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `<app-page-header>`, `<app-add-button>`                                                                            | Screen header (title, a small line next to it, actions on the right) and the "add" button, which shows and answers to Alt+N (a browser tab keeps Ctrl+N for "new window" and never passes it to the page; Ctrl+N is still accepted for where it does get through). On a phone the top bar names the screen, so the title is hidden (unless there is a `crumb`) and the header is one row of actions (`split` makes it two); the button can shrink to a plus sign (`iconOnMobile`) or take all the width left (`fillOnMobile`). Every main screen uses both.                                          |
| `.btn` + `.primary` / `.ghost` / `.danger` / `.sm` / `.lg` / `.icon`                                               | Buttons: pills with no border; `.icon` is a circle. A button that is on takes `aria-pressed="true"`. Only one `.primary` per area.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `.input`, `.select`, `.textarea`, `.field`                                                                         | Form fields (`.field` wraps label + control; `.field-rows` groups them on a phone; see **Form fields**). A field the screen marks as wrong with `aria-invalid="true"` gets a danger outline from a global rule: a screen does not repeat it.                                                                                                                                                                                                                                                                                                                                                         |
| `.card`, `.chip` (`aria-pressed`), `.badge` (`.accent/.success/.warning/.danger`, `.bare`), `.kbd`                 | Surfaces and labels. A badge with a tone carries a dot of its colour; `.bare` leaves it out (a count).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Native `checkbox`, `radio`, `role="switch"`                                                                        | Drawn by a global rule with no specificity: a screen adds nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `.segmented`                                                                                                       | View switch (Lista · Kanban · Cuadrícula). Its thumb slides from one choice to the next by itself (CSS anchors). Keep the switch the same element, and what is next to it as wide, in every view it changes: drawn again or pushed aside, it cannot slide. Children `button`/`a`; the active one has `aria-pressed="true"` or `.active`. `.segmented.sm` is the compact one, as tall as a `.btn.sm`; `.segmented.fill` takes the whole row with every choice as wide (`.fill-phone`, only on a phone).                                                                                               |
| `.alert` (`.info/.success/.warning`), `.empty`                                                                     | Notices and empty states (a sunken plate that says what to do).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `.stat-strip`                                                                                                      | 2 to 4 figures side by side, each a block with a `dt` label over a `dd` value.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `.stat-strip.grid`, `.stat-strip.wrap-phone`, `.stat-strip .total`                                                 | `.grid` lays the figures two by two (four figures on a narrow card); `.wrap-phone` does the same only on a phone. A `.total` cell is one tone stronger: the figure the others add up to.                                                                                                                                                                                                                                                                                                                                                                                                             |
| `.sum-list` (`.sum`)                                                                                               | A list of sums in a soft box (`dl` of `div`s, label on the left, amount on the right); a closing `.sum` row sits under a rule in bold (what the drawer should hold, a count against what was expected).                                                                                                                                                                                                                                                                                                                                                                                              |
| `.row-key`                                                                                                         | The number of a table row: the real control of the row (keyboard and screen readers) in Tickets, Compras and Caja. It reads as text; the whole row shows which one is open.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `.search`                                                                                                          | A search box: `<label class="search"><app-icon name="search" /><input class="input" type="search" /></label>`, the magnifier inside the field.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `.inset-card`, `.inset-card-head`, `.inset-card-meta`, `.inset-card-close`, `.inset-card-note`, `.inset-card-sums` | A block set inside another surface: the ticket or voucher the customer brings to the cart of Ventas, and the exchange and vouchers of a ticket in Tickets. The head is the title (`strong`) with an optional close button (`.btn.ghost.icon.inset-card-close`) across and the meta line under both; then notes (also as an `.alert`), lists and the sums (label left, amount right, under a rule).                                                                                                                                                                                                   |
| `.icon-phone`                                                                                                      | A header tool (a `.btn` or a dropdown trigger) that keeps its icon on a phone and hides its `.label` text (still read aloud): at least a square as tall as a button, wider when it holds a count badge.                                                                                                                                                                                                                                                                                                                                                                                              |
| `app-toast`                                                                                                        | The floating notice at the bottom centre of the screen (a pill in the inverse of the page, with a check and an X) that goes away by itself after 8 s, waiting while the pointer or the focus is on it. It shows over the dialogs; on a phone the shell puts it at the top, clear of the sheets. Every action that creates, saves, voids or deletes confirms itself with `NoticeService.done(text)`, shown by the shell; what is seen at once (a checkbox, a drag, an autosave) does not. Screens with their own: the printed ticket in Ventas, a close made or reopened in Caja, Reservas and Plano. |
| `.action-list` + `.action-row` (`.danger`)                                                                         | Actions as the rows of one block split by hairlines, an icon and a label each (what can be done with the access of a user). In a sheet a `.dd-menu` already looks like this.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `.table`                                                                                                           | Plain table: quiet labels over a rounded group of rows split by hairlines (`surface.cell`: a background at the top of each cell, so a filled row hides it). `--cell-height` is the height of its rows. On the page the group is a card; inside a card, a block. The main list of a section uses `<app-data-table>`.                                                                                                                                                                                                                                                                                  |
| `.state-dot` (`.success/.warning/.danger`), `.hint`                                                                | A small dot that says a state by its colour, beside the text that names it; a quiet line of help.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `.muted`, `.num`, `.stack`, `.row`, `.spacer`, `.sr-only`                                                          | Utilities.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

**Form fields** follow those of iOS (`styles/_fields.scss`): the name of the field is inside it. The markup is always `label.field` (or `div.field` for a control with parts) with a `span` or `label` first and the control after it; what follows (a hint, an error) goes under the box.

- On a computer the name is at the top of the box, small, over the value.
- On a phone, the direct `.field` children of a `.field-rows` are the rows of one rounded block split by hairlines: the name on the left, what is written next to it (at the same point in every row, past the longest name, so names are short), and what is picked from a list at the end of the row, which opens it wherever it is pressed. Anything else between them parts the block in two. A new form puts `field-rows` on the element that holds its fields.
- An optional field says so in its placeholder (`Opcional`, or `Opcional: ` and an example), never in its name.
- While a field holds something and has the focus, `offerFieldClear` (`core/ui/field-clear.ts`, started once by `App`) puts at its end the grey cross that empties it. Search boxes and the pickers use the same mark (`--clear`). No screen adds it.
- A control that is not a box (`.segmented`, colours, a stepper) keeps its name above it.

**Icons**: every screen uses Tabler Icons through `<app-icon name="…">` (`core/ui/icon.ts`), drawn inline as SVG at the size and color of the text. Only the icons in `core/ui/tabler-icons.generated.ts` ship: the ones a stock category can pick (`CATEGORY_ICONS` in `shared`) plus the interface ones listed in `apps/web/scripts/generate-tabler-icons.mjs`; after changing either list run `pnpm --filter @rayrecords/web icons:tabler`. PrimeIcons (`pi pi-…`) is only left where PrimeNG draws the icon itself (the buttons of `p-inputnumber`). Do not add new `pi` icons to a template. Size and color an icon from its parent (`font-size`, `color`), targeting the `app-icon` element or a class set on it.

**Categories** (stock and expenses alike) are an icon on a colored disc, managed in one place: `features/categories/` holds the manager dialog (`<app-categories-dialog>`, list and editor side by side; the host gives it the data operations and the wording), the badge (`<app-category-badge>`) and the name with its badge (`<app-category-label>`, used wherever a category is named). Icons and color pairs are `CATEGORY_ICONS` and `CATEGORY_COLOR_PAIRS` in `shared`; the pair is chosen with `<app-color-pairs>` (`core/ui/color-pairs.ts`), the suppliers' too.

**Colors chosen by the user** are the one exception to "no loose colors": a stock category stores its own disc and icon colors (`#rrggbb`) and `<app-category-badge>` paints the ones mixed by hand as they are, the same in both themes. The pairs of the palette are drawn with their strong tone (`discOf`, `core/ui/disc.ts`), so a disc is seen over a hovered row; its two greys use tokens of the theme. A manufacturer does the same with the disc of its initials (`<app-supplier-avatar>`: the initials of its first two words, or the first two letters of a one-word name, from `manufacturerInitials` in `shared`). The suggested ones are the pairs in `CATEGORY_COLOR_PAIRS` (`shared`): a disc and an icon color that reads on it, picked together.

A box that scrolls inside the page takes the `appScrollFade` directive (`core/ui/scroll-fade.ts`): it adds the global `.scroll-fade` mask and fades the top and bottom edges only while there is more content that way. `appScrollFade="x"` does it with the sides of a row that scrolls sideways (the categories of Ventas, toward their arrows). The edges do not animate and nothing listens to the scroll through Angular: the app has to run well on a simple computer. `app-scroll-more` under such a box (`[of]="fade"`, from `#fade="scrollFade"`) adds the strip with three dots that scrolls it down. Scrollbars are styled once, in `_base.scss` (thin, no track, token colors).

If a screen needs a piece that will be reused on another, add it here (and to this table); do not copy it between components.

## Dates, times and other controls

- **Date and time**: `<app-date-field>` and `<app-time-field>` (`core/ui/`). String value `YYYY-MM-DD` / `HH:mm`. A time opens a wheel as those of an iPhone (`app-time-wheel`, minutes by 5), the same one on a phone and on a computer, where it can be typed too. A date opens the system's calendar on touch devices and `p-datepicker` on desktop. The native input of a date is there to be pressed but is never seen: on iOS it takes a width of its own, wider than its form, that Chrome does not show. Never a bare `type="date"`. They require `providePrimeNgTheme()` on the route. Declare them with `<label for>` and `inputId`, not wrapped in a `<label>`.
- **A range** (hours or days): two fields in a `.field-rows`, «De» and «A» or «Desde» and «Hasta», never two boxes with a dash. On a phone they are two rows of one block with the value in a grey pill at the end, and the days they are for are the last row of that block, as in iOS. The stretches of a day (`app-time-ranges`) are first read and then changed: a row for each with its hours and how long it lasts, «Añadir horario» as the last one, and «De» and «A» only under the row that was pressed.
- **The app does not zoom** (`holdPageZoom`): a pinch stays when a sheet opens, which then shows cut on one side and moves sideways. The page to book does, for who needs it.
- **Month or range picker**: `app-period-picker` (`single` mode picks one month with one click).
- **Dropdowns**: `p-select` when the options have an icon, a search or a way to make a new one; a native `select.input` for a few plain words. Both lists look the same where the browser lets a page style the native one (`appearance: base-select`); elsewhere it is the list of the system. A `p-select` that can make a new option (a category, a manufacturer, a VAT rate in the product form) gives a `button.select-create` in its `#header` template: it is drawn under the search box, as the first thing of the list, and opens the dialog that creates it (`app-category-select` does it with `createLabel`).
- **The bar over a list**: `.list-toolbar`, with the search (`--search-width`), the filters, a `.spacer`, the count (`.shown`, written with `shownLabel` of `core/format.ts`) and `<app-table-columns>`. A phone keeps the search and the filters.
- **Day of a screen**: `<app-day-picker [value] [today] (valueChange)>` (`core/ui/day-picker.ts`), one pill with the date between its two arrows, and «Hoy» next to it, always in its place (off while today is on screen) so the arrows never move under the pointer. Under 1024 px «Hoy» goes under the calendar. With `week` the arrows and the calendar work by whole weeks.
- **Filters of a list**: `<app-filter-menu [count] (cleared)>` (`core/ui/filter-menu.ts`), a «Filtros» button with how many are on and the fields in a menu that floats under it, a bottom sheet on a phone. The fields are `.field` children in two columns; `.field.wide` takes a row of its own. The search and the count of rows stay in the toolbar. In Gestión the days are `<app-date-range-filter [(range)]>`.
- **`app-dropdown`**: a button that opens a floating menu under it, or above when it only fits there, moved to the end of the body so nothing clips it. An element with `data-pick` closes it; so do Esc and a click outside. With `anchor` it has no button: it opens beside that element and dims nothing, since what it writes stays in sight (a new appointment, next to its place in the agenda). Its options use the global `.dd-menu` / `.dd-opt` classes, with `.dd-group` on the one that starts a group (`.danger` does by itself, and fills with a soft red under the pointer instead of grey, as in every menu); `.dd-title` names a group and starts it, as in the menu of a ticket; `.dd-note` is a line of text among them. With `block` it is a form field painted as an `.input`, with a menu as wide as the button: the select to use where PrimeNG is not set up, such as the shell. A long menu scrolls inside the room there is.
- **Options of a row**: one `<app-row-menu #menu>` (`core/ui/row-menu.ts`) for the whole list, opened from the button of each row with `menu.toggle($event, items)`.
- **Sections of a screen or a dialog**: `<app-side-menu [sections] [(active)]>` (`core/ui/side-menu.ts`), a column of pills at the left that flows in rows above the content on a phone. In a dialog (`app-side-menu-dialog`) a phone shows only the names, in one row.
- **Numbers**: a text field that only takes a number carries `appNumeric="integer"` or `"decimal"` (`core/ui/numeric-input.ts`), so letters cannot be typed. A stepped number is a `p-inputnumber`.
- **Help**: `<app-info-tip>` icons are out of the tab order.
- **Tables**: the highlight of a hovered row only with a real pointer (`@media (hover: hover)`); done rows turn neutral gray.
- **Selected text**: a soft blue of its own (`--selection`, one per theme and contrast).
- **Shared helpers**: `.truncate` (one line ending in an ellipsis), `core/storage.ts` (`readStored` / `writeStored`: `localStorage` that never throws) and `core/text-export.ts` (download or copy text). Fields are 16 px on a phone from a global rule (iOS zooms under that): a screen does not repeat it.

## Shell

`app.html` is the side bar (`core/nav/side-bar.*`) next to `<main>`, with the strip of a borrowed session above both. Login and the public booking pages have no bar. With a forced password change only the logo and the user show.

**Scroll.** The shell is as tall as the window and only `<main>` scrolls; `window.scrollY` is always 0, so use `pageScrollTop()` from `core/ui/page-scroll.ts`. `position: sticky` offsets are measured from the top of `<main>`. Changing screen puts the scroll back at the top. The room of the bar is the left padding of `<main>` (`--rail-width`), so what fills `<main>` goes on under the bar when it opens.

**The side bar** has one group per area the user may open, with every section of it. The first row is the search (Ctrl+K), the last one the user.

| State  | When                                                                                                | Width                                                 |
| ------ | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Rest   | Always, from 768 px                                                                                 | 68 px, icons only                                     |
| Open   | The mouse is over it, the keyboard focus is in it, or the user menu is open                         | 268 px, over the page, with the soft shadow of a menu |
| Pinned | «Fijar el menú», from 1024 px; remembered in this browser (`localStorage` `rayrecords.menu-pinned`) | 268 px, and the page makes room                       |

- **Animation**: only the right edge moves; the icons stay where they are. Names fade in while it grows and leave first when it closes. Opening waits 0.1 s, so crossing the bar with the mouse does not open it. The page slides only when the pin is pressed. The times are variables at the top of `side-bar.scss`.
- **Touch** (no hover, 768 px and up): the logo opens and closes it. A press outside, Escape or choosing something closes it.
- **Phone**: a slim top bar in the colour of the page, with the logo, the name of the screen, the search and the user's initial. Once the page has moved, what goes up fades under the bar (`app.scss`) instead of being cut by its edge. The logo opens the same menu as a drawer as wide as the screen: a dialog that takes the focus and gives it back, with 44 px rows, closed by its cross, Esc or a section.
- **Current section**: filled with the accent, with `aria-current="page"`. When the list is taller than the window it scrolls with faded edges and keeps the current section in view.
- **User menu** (`user-menu.ts`): the account, the theme, high contrast, the element inspector (admins; its floating button shows only while picking) and signing out.

**Add a section**: an entry `{ label, url, icon }` in its area of `core/nav/areas.ts`. If the icon is not in the generated set, add it to the list in `apps/web/scripts/generate-tabler-icons.mjs` and run `pnpm --filter @rayrecords/web icons:tabler`. The bar, the drawer and Alt+←/→ take it from there.

**Changing screen**: the new one slides in 16 px from the side it lies on inside its area. A screen of another area only fades, and so does every one on a phone.

**Theme.** The user menu picks light or dark and saves it on the account (`theme`: `system`, `light` or `dark`; `light` until one is chosen), so it comes back on every device. `system` is still accepted, but the menu does not offer it. **High contrast** is a switch in the same menu that works with both themes. It only overrides colour tokens (`:root[data-contrast='high']` in `_tokens.scss`): the page further from the cards, stronger hairlines and secondary text, deeper category colours. Saved on the account as `contrast`. The browser keeps a copy of both in `localStorage` (`rayrecords.theme`, `rayrecords.contrast`) only so `theme-init.js` can paint them before the session is known. A change made by the user fades from one look to the other (`document.startViewTransition` in `ThemeService`): the browser fades a picture of the page, so no component animates its colours for it.

**Global keyboard.** Shift+N / L / C / G go to Notes, Lists, Calendar and Expenses. They do nothing with the focus in a field, a selector or a calendar, with a modal open or with Ctrl/Alt/Meta. "/" outside a field opens the palette ready to write a note or task (also from its top row, for touch): you type, e.g., `compra: leche`, with a preview of the target list; Enter saves and Esc clears or exits. Alt+← / Alt+→ walk the sections of the area on view, in the order of the bar, without wrapping round, and replace the browser's back and forward: no screen uses Alt+←/→ for anything else.

**Installable app**: `public/manifest.webmanifest`, the icons in `public/icons` and a minimal `public/sw.js` (it caches nothing). The logo is `public/logo.svg`; the side bar and the login page use it as an image. After changing it, regenerate the icons with `pnpm --filter @rayrecords/web icons`.

## Layers

From low to high. A new layer gets a token in `_tokens.scss`, not arithmetic in a component.

| Token               | What is there                                                                         |
| ------------------- | ------------------------------------------------------------------------------------- |
| `--z-nav`           | The side bar                                                                          |
| `--z-popover`       | Period picker, filter menus (their lists open over them, in `--z-menu`), bottom sheet |
| `--z-overlay`       | Dialogs and the drawer of the phone                                                   |
| `--z-toast`         | The notice, over the dialogs                                                          |
| `--z-inspector`     | The dialog of the element inspector                                                   |
| `--z-menu`          | The menus of `app-dropdown` and the info tip, which can open inside any of the above  |
| `--z-inspector-top` | The outline and the button of the inspector                                           |

- **Dialogs drawn by the app** (the command palette, the card editor, the element inspector) share the `modal.backdrop($z)` and `modal.panel($width)` mixins of `core/ui/_modal.scss`.
- **A question before something happens** (`ConfirmationService.confirm`, drawn by `<app-confirm-dialog />`, `core/ui/confirm-dialog.ts`): written with `question(…)` or, when it deletes, voids or turns something off, `dangerQuestion(…)` (`core/ui/confirmations.ts`). «Cancelar» in grey, and what goes ahead in blue or red; on a phone one over the other. The focus starts on the answer that loses nothing. Never the `confirm()` of the browser: only closing the tab asks with its own words.
- **Something opened to be read or edited** (`app-card-modal`, `core/ui/card-modal.ts`) is always in this frame: a bottom sheet on a phone and a dialog on a computer, with the same content. There is no other kind of dialog in the app, except the command palette. It handles Esc, the click outside (a text selection dragged out does not close it), the focus and Tab; `closing` is the moment to save and `closed` the moment to stop drawing it.
  - **What it draws**: the title (`heading`), what went wrong (`error`) and the button that saves (`saveLabel` with `saveForm`, or `confirmed`). On a phone that button is the tick of the bar, with the cross at the other side; on a computer it is at the foot, after «Cancelar». What does something else than saving (charging, closing the till, voiding) keeps its words at the foot of the sheet too: `saveWide`, or `saveTone="danger"`. What takes something away goes in `foot` with the class `start`.
  - **A title of its own**: what opens to be read (an appointment) has its name at the left, large, with a line right under it (`subheading`). The title of a form goes in the middle of the bar. Every sheet has that bar with its cross; one that draws its own title on a computer passes `heading` only on a phone.
  - **One sheet, several states**: reading an appointment, moving it or editing it is the same sheet with other content and other buttons, never a sheet that turns into something else. `[back]` puts the arrow at the left and `backed` goes to the state before; the content slides and the height follows it.
  - **A sheet opened from another one** (a new supplier from the product) takes its place, with the arrow, and gives it back. On a computer it is a dialog over the other.
  - **Something would be lost** (`[guarded]`; by default, once something is typed): the cross, the arrow, a drag, a tap outside and Esc ask «Hay cambios sin guardar» over the same sheet (`app-loss-question`). `[guarded]="false"` is for what saves by itself.
  - **A question** is `role="alertdialog"`: its title, a sentence and two buttons, with `short` to leave out the strip that tells there is more.
- **Bottom sheet** (`app-bottom-sheet`; iOS calls it a "sheet"): what is opened on a phone rises from the bottom edge, up to 12 px from the top. With a summary (`[sheetPeek]`) it has two stops: as tall as the summary, and the whole screen with the body. One fades into the other under the finger as it is dragged, by its grip, anywhere on the summary (its buttons too) or by the `.sheet-bar` of the body; a flick is enough. A form in a sheet has that bar: a cross on the left to leave it (an arrow when it goes back to what was there before), its title in the middle and a tick on the right to save, off until something changes. The sheet follows `visualViewport`, because iOS draws the keyboard over the page without resizing it. Closed it is `inert`; a tap on the page above it, or Escape, closes it. `[collapsible]="false"` leaves out the summary: it is as tall as its content. Every one has a cross at its top right: it draws its own, except with `bare`, where the bar of the content has it.
- **Edges of an iPhone**: the page goes under the notch and the home indicator (`viewport-fit=cover`), so what is stuck to an edge leaves room for them with `--safe-top`, `--safe-right`, `--safe-bottom` and `--safe-left`. What ends at the bottom of the screen (a sheet, its buttons, a floating bar, a notice) ends `--foot-gap` over it: 16 px, or the home indicator where there is one. Never `env()` nor a gap of its own in a screen.
- **Nothing scrolls sideways in a sheet**: its body only scrolls down, and columns are `minmax(0, 1fr)`. A `span 2` belongs to a class that the phone undoes, never to an inline style, which makes a second column there.
- **Small controls in a sheet** (`.btn.sm`, `.chip`, the choices of a `.segmented`) are pressed as if they were 44 px, with the room they lack taken from around them; `.tap` asks for the same on a button drawn by a component.
- **Options in a sheet**: a `.dd-menu` inside it is one rounded block of rows split by hairlines, with the icon at the right.

## Main tables

`<app-data-table>` (`core/ui/data-table/`) is the main list of a screen: Stock, Tickets, Compras, Proveedores and Usuarios. A table inside a card or a dialog, or one with nothing to sort, is a plain `<table class="table">`.

```ts
@Component({
  imports: [DATA_TABLE, TableColumns],
  template: `
    <app-table-columns [table]="table" />
    <app-data-table
      label="Clientes"
      pressable
      [table]="table"
      [rows]="visible()"
      [loading]="loading()"
      (rowPress)="open($event)"
    >
      <ng-template [appCell]="table" column="name" let-row>{{ row.name }}</ng-template>
      <ng-template [appCell]="table" column="spent" let-row>{{ money(row.spent) }}</ng-template>
      <ng-template [appPhoneRow]="table" let-row>{{ row.name }}</ng-template>
      <ng-template appTableEmpty>Todavía no hay clientes.</ng-template>
    </app-data-table>
  `,
})
export class CustomersPage {
  readonly table = createTable<Customer>({
    id: 'customers',
    sort: { id: 'name', direction: 'asc' },
    resizable: true,
    columns: [
      { id: 'name', label: 'Nombre', width: 300, hideable: false, sort: (row) => row.name },
      { id: 'spent', label: 'Gastado', numeric: true, sort: (row) => row.spent },
    ],
  });
}
```

- **Add a column**: an entry in `columns` and its `[appCell]` template. Do not rename the `id` of a column or of a table later: it is the key of what is remembered.
- **A list drawn by its own screen** (the closes of Caja, whose rows open, and the tickets of one) sorts the same way: `createTable` for the order, `<app-sort-button [table] [column]>` in each header and `table.sorted(rows)`.
- **Sorting**: a column with `sort` (a function that gives the value) sorts when its header is pressed, and turns round when pressed again. The table sorts `rows` itself; empty values always go last. `numeric` aligns to the right and starts with the largest; `descFirst` starts with the newest, for dates. `table.sortForVisit(…)` applies an order asked for by a link, without remembering it.
- **Columns shown**: `<app-table-columns>` is the button that shows and hides them, with «Restablecer» to go back to the order, columns and widths of the start. `hideable: false` keeps a column always in view; `hidden: true` leaves it off until it is asked for. A phone has no button.
- **Widths**: `resizable: true` lets the edge of each header be dragged, or moved with the arrow keys; a double click gives the automatic width back. The columns share the width of the table: one grows with the room of the ones after it, down to the `minWidth` of each, so a table never scrolls sideways. What is stored are shares, so the widths adapt to the window. All the main tables have it on.
- **What is remembered**: the order, the columns and the widths, in this browser (`localStorage` `rayrecords.table.<id>`), and only what differs from the definition.
- **Paged or scrolling**: with `paged` the table takes the height it is given and shows as many whole rows as fit, never fewer than five, with the pages below; a phone shows eight. `[resetOn]` (the filters) goes back to the first page. Without it, a table with a height scrolls its rows under a fixed header (the mixins `surface.scroll-rows`, `sticky-head` and `corners`, which the closes of Caja use too). Stock is paged; the others scroll.
- **Rows**: `pressable` with `(rowPress)` opens the row. A link, a button or a field inside keeps its own press, except `.row-key`, which is the row's control for the keyboard. `[selected]` is the `id` of the row whose detail is open. `[appRowActions]` is a last narrow column for the options button.
- **Where the columns do not fit** (a phone, or beside a detail in a small window): with `[appPhoneRow]` the rows are one card split by hairlines and the screen draws each of them, usually as a `.ph`: two lines, what it is on the left, its figure or state on the right.

## Responsive standard

Every screen is designed for four window sizes, named once in `apps/web/src/app/core/ui/_breakpoints.scss` (and `breakpoints.ts` for code that asks the window). Never write a literal `@media (width ...)` in a component: use the mixins.

| Name      | Width       | What changes                                                                                                                                                                                |
| --------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `phone`   | < 768 px    | One column, 44 px touch targets, the page scrolls; a top bar and a drawer; secondary blocks fold behind a button.                                                                           |
| `tablet`  | 768 – 1023  | The side bar takes 80 px and the content starts 12 px from it (`--page-gutter`, as on a phone). Areas stack (a grid over its detail) and the screen fits the window.                        |
| `laptop`  | 1024 – 1439 | The full layout, 16 px from the bar and from the edge. The side bar can be pinned.                                                                                                          |
| `desktop` | >= 1440     | The same layout, with 24 px. The page column stops at 1456 px (`--page-max`), what it measures in a laptop of 1536: from there the screen grows in margins on both sides, never in content. |

Height counts as much as width. A window of 760 px or less is `short` (`bp.short`): blocks that are not the content of the screen fold or shrink instead of pushing the page down.

Rules:

- **Fit the window, scroll inside.** A screen that is one big surface (calendar, board, expenses, sales) takes exactly what is left of the window with `appFitViewport` and `fit-viewport.screen($min-height)`; the part that grows (a list, a column of cards) scrolls in its own box with `fit-viewport.scroll-region`, and the actions stay visible. The page itself scrolls only below the screen's `$min-height`, which must be what the content really needs, not a comfortable size. A box that should stay as short as its content (the table of a list, the events) uses `fit-viewport.capped($min-height)` instead (a list with its detail beside it, `fit-viewport.panes`; Tickets and Compras share all of that layout in `core/ui/_list-detail.scss`): it grows with its rows until it would leave the window and scrolls inside from there.
- **What is done with the open item leaves room for its detail.** The few actions of every day stay in sight and the rest go in a menu beside the main one, in named groups (a ticket: print, exchange and void; copies, payment and corrections in the menu).
- **Contents give way before the page does.** Chips are clipped, rows per page are recalculated, sections fold behind a button; the full information is always one click away (the day panel lists everything).
- **A card that shows a list has a minimum height of two items** and may grow up to the screen, never past it.
- **A whole cell is the click target.** If a cell is selectable, anything that overlays it (chips, dots, outlines) has `pointer-events: none` and only its own controls re-enable it.
- **A list on a phone**: the header keeps the icon tools; under it, a row with the search and the "Filtros" button, which opens its bottom sheet and is tinted while a filter is on, and the add button with its text.
- Test every screen at 1366×768, 1440×800, 1536×864, 1920×1080, 1920×1200, 1024×768 (tablet) and 375 px, with the browser at 100 % and at 125 % zoom.

## Component structure and styles

- Semantic HTML template: `button` for actions, `a` for navigation, a `label` linked to every control, a single `h1` per screen. No clickable `div`s.
- Own styles in the component's `styles:` (or a `.scss` next to it), with tokens and the global classes. No `!important`, no inline styles except dynamic values (positions, widths).
- Focus always visible (already defined in `_base.scss`); 44 px touch targets on mobile; sufficient contrast (the tokens already meet it).
- Mobile: below 768 px the screen must remain usable without horizontal page scroll. Wide tables scroll inside their box.
- Keyboard first: everything important is reachable without a mouse.
- **Dragging**: what is in the hand gets a 2 px accent ring and grows a little, with no shadow, and a faint plate stays in its place. Escape cancels. `core/ui/pointer-drag.ts` is shared by the notes and the mosaic: a press is a drag from 8 px.
- **Motion**: only opacity and transform, with the times of the tokens and the keyframes of `styles/_motion.scss` (`fade-in`, `rise-in`, `pop-in`, their exits and `pulse`); a component does not write its own. `_base.scss` switches all of it off for who asks for less motion. Something that glides from one place to another uses `--motion-glide` and `--ease-glide`. A change of a whole part of the screen (the theme, day and week in the agenda) goes through `viewTransition` (`core/ui/view-transition.ts`): the browser animates a picture of before into one of after. The mark of the chosen card in a group is one box that glides (`core/ui/_glide.scss`). A bar of a chart grows from its base (`grow-up`, `grow-right`) and a headline figure counts up to its value, slower and slower (`appCountUp`, `core/ui/count-up.ts`), always with `num` so its digits do not dance. What enters by itself does it once, behind a class the screen takes off when it is over (see `moving` in the dashboard): an element that is moved in the DOM starts its animation again. The one exception to opacity and transform is `appSmoothHeight`, for a short page whose card changes height.
- **Loading skeletons**: while data arrives for the first time, `.skeleton` blocks (`.line`, `.title`, `.pill`, `.circle`, `.block`) are drawn with the same dimensions as the real content, so nothing jumps (`app-notes-skeleton`, `app-lists-skeleton`, `app-expenses-skeleton`). The blocks carry `aria-hidden="true"` and a `role="status"` with the `.sr-only` class announces the loading. They appear after a 150 ms delay done in CSS: a fast load never shows them. The empty state is shown only after loading, never as a substitute for the skeleton.

## How a screen is verified

1. `pnpm --filter @rayrecords/web test` passes.
2. It builds: `pnpm --filter @rayrecords/web exec ng build --output-path <temporary folder outside the repo>`.
3. It is tested in the browser, with a dedicated seeded database (never the user's development one): light and dark, high contrast, at 1440×960, 1024×700 and a phone of 375 px. No console errors.
4. Everything it could do is still there: actions, filters, shortcuts, empty, loading and error states.

## Screens

### Notes

- **Canvas**: a plate in `--canvas`, in the `.page` column, that fills what remains of the window and scrolls inside. Nothing can be dragged or widened out of the visible box, and 8 px stay free at its edges. While something is dragged the dashed outline of that zone shows. Ctrl+Z undoes.
- **Nothing is on top of anything**: loose cards and groups keep 16 px between them. What is dragged goes to the free place nearest to the pointer: it stops, slides along or jumps past what is in the way. A card with the pointer over a group is about to go into it (the group lights up) and lands in its stack. The same rule places a new note, a new group and what a dissolved group leaves; what grows pushes down what is under it. Notes stored on top of each other are drawn apart, and saved so with the next move. The geometry is in `note-layout.ts` (`shared`).
- **Card**: the title, up to three lines of the description in `--muted` and, if it belongs to a list, the icon and name of that list. A press opens it; Shift or Ctrl adds it to the selection.
- **Group**: its title and one options button («Renombrar», «Disolver», «Borrar grupo y notas», which asks first). It is as tall as its notes and only its width changes, from its right side. The same 8 px surround the notes, whose corners are those of the group less that space.
- **Editor** (`app-note-editor`): the frame of the card of a board, with less in it: title, «Lista», «Hecha», description and, behind the options button, «Borrar». It saves once, when it closes; a new note left blank is not created. Being done and being deleted live here and in the bar under the canvas, never on the card.
- **Header**: lock · «Ordenar» · «Terminadas (N)» · «Nueva nota». On a phone only «Terminadas» remains, and «Nueva nota» is a round floating button.
- **Bar under the canvas**: the shortcuts, on one line; with notes selected, «Agrupar» (Ctrl+G), «Hecha» (X) and «Borrar» (Supr).
- **Lock and sort**: the lock (`aria-pressed`, locked by default, remembered in `rayrecords.notes.locked`) prevents moving, widening and the arrow keys; while locked you can still select, edit, group, delete and undo. A drag attempt shows the notice «Disposición bloqueada · Desbloquea para mover». «Ordenar» rearranges loose cards and groups into a grid (reading order, no overlaps) as a single undoable operation.
- **Focus and selection on cards**, here and on a board: selection is a fill (`--accent-soft`); the keyboard focus is a 2 px ring inside the card, never outside it.
- **Keyboard**: a bare N creates a note; Tab goes from one to the next and selects it, Enter opens it and Shift+arrows moves the selection.

### Expenses

- Four views as tabs in the page header, on the title's row (a row of their own on a phone): Movimientos, Revisar, Importar and Reglas. Changing tab shows `app-expenses-skeleton` for 300 ms, drawn for that tab's content (skipped with `prefers-reduced-motion`), and then fades the view in.
- **Movimientos** has two columns. On the left, a filter band (the period picker, «Agrupar por fecha» and the text search), the three figures of the period as cards (Balance, Gastos, Ingresos) and the table. On the right, on a desktop, the summary.
- **Summary**: its name with the count of movements; the categories of the period (badge, name, amount and a bar against the largest one) from the largest amount to the smallest, with «Sin categoría» last; «Categorías», which opens the category manager; Importar and Reglas; and the shortcut «N sin categoría · Revisar», only when something is pending. A category filters the table. Only the list scrolls, so the foot is always in view.
- **Table**: a row shows the category as in Stock and ends with a pencil that opens `app-movement-dialog`: the bank data read only and a category select (no rule is created from here). With a category chosen the table is titled with its name and count («Hogar · 8 movimientos») and the Categoría column is dropped, since it is implied.
- **«Agrupar por fecha»** is off from the start. On, each day opens with a heading (its date and what it adds up to) and the date is no column. Sorting by another column turns it off.
- **Phone, and a short window**: the figures fold behind «Resumen». On a phone one button says the category chosen and its amount and opens the list of them, a tap on a movement opens it and sorting is behind an options button.

### Calendar

- **Entries in a day**: a pill at the foot of the cell, 4 px inside the plate of the selected day on its three sides and with a curve that follows it (`--plate-*`, `--chip-*` in `calendar-page.scss`).

The month is chosen with `app-period-picker` in `single` mode (shortcuts «Este mes», «Mes anterior», «Mes siguiente»). The Mes / Agenda control lives in the right-hand column, above the day detail (alone in that column in the agenda); on phones it moves to the top of the page body.

### Dashboard

One for the whole business (`features/dashboard`): `DashboardWidget` draws any widget from its name. A headline figure and a ranked list are data (`figuresOf`, `ranksOf` in `dashboard-logic.ts`), the same for every service; a new one is an id in `DASHBOARD_WIDGETS`, an entry in `WIDGETS` (`widget-layout.ts`, with the service it is of) and its data. Three default arrangements: sales, appointments, or both. A saved one is never touched when a service is added: its widgets wait in «Añadir widget».

The first time, the widgets rise into place from the top left corner (`--order`, from `TileGrid`), the figures count up and the bars grow. Changing the period moves only the figures and the bars, from what was on screen.

### Stock

The screen fills the window: the table is `paged`, so its page navigation stays at the bottom and never moves from one page to the next. The count and the total stock (units and value) are at the top right of the toolbar. The filters are an `app-filter-menu`, so opening them never changes the height of the table. On a phone the page scrolls and the totals are a line at the foot.

### Lists

- **Mosaic**: a grid of 4 columns (3 or 2 when the grid itself is narrower, 1 on a phone) and rows of a fixed height (`TILE_ROW`). Each list is a tile of 1 x 1, 2 x 1, 1 x 2 or 2 x 2 cells (half the grid at most) and each kind of list (plain, table, board) has a preview for each size, showing whole lines only: what does not fit is left out, never cut. It is an `app-tile-grid` (`core/ui/tile-grid/`), as the dashboard is: the host gives the tiles, their names, the height of a row and the biggest size, and projects how a tile is drawn. The arrangement is just the ordered tiles with their size (`tile-layout.ts`); the grid packs them into the first gap each fits, so moving or resizing one makes the rest flow. «Editar distribución» (laptop and up) turns the tiles into things to arrange: drag to move, the corner to resize, the arrows to move the focused tile and Shift + arrows to resize it. Every change is saved on the account (`PUT /api/lists/layout`); «Restablecer» forgets it and the lists go back to most recently edited first with the first two big. Lists the arrangement does not know go last as small tiles.
- **New list** (`app-list-create`): the header of Listas stays on top and its title is a link back to the lists, with a «Volver» button under it (step 2 goes back to step 1). Step 1 is three cards of the same size, one under the other (Tabla, Kanban, Lista simple). Step 2 asks for the name, an optional capture alias and, for a table, its columns (name, kind Texto/Opciones/Número/Fecha and, for Opciones, the options to pick from) or, for a Kanban, its columns (To do / In progress / Done by default). Columns are put in order by dragging the grip on the left. A table is a free list with `fieldDefs`, a Kanban a `board` list, a simple list a free list with no fields.
- **Settings** (`app-list-settings`): «Configurar», in the header of every list, between «Exportar» and «Nuevo elemento». It opens a dialog with a side menu: General (name, alias, icon), Columnas (boards and tables, with the row editors of the new-list flow) and Zona de peligro (archive, delete). Existing columns keep their `key`; a Kanban column that still holds cards cannot be deleted, and a deleted table column only hides its data. A backdrop click does not close the dialog while there are unsaved changes.
- **New element** (Alt+N): on a table or a simple list it opens `app-item-dialog`. On a board it opens the card editor on an empty card, in the backlog column (the leftmost one when there is none); the plus of a column header does the same in that column. The card is created once it has a title (Enter, leaving the field or closing the editor); a draft closed without one leaves nothing.
- **Search and label filter** work on the loaded items in the browser: any part of the title, notes or labels, without accents or case, every word must match; the label filter needs that exact label.

### Boards

- A Kanban is always the board (no list view).
- **Drag**: the card in the hand is a clone of the real one. Dragging to another column turns the list of that column into a blurred drop area («Suelta la tarea aquí») with a dashed outline in the colour of the column, and the card goes to the end of it; the slot it leaves stays open meanwhile.
- **Card**: no description and no action buttons. Its foot starts with the day it was last edited (or created; the tooltip says which and the time), then the priority and at most two labels, with a "+N" chip whose hover lists the rest. Every card is at least 96 px tall, what a title of two lines takes, so one with a single line is as tall.
- **Card editor** (`app-item-sidebar`): one click on a card opens it in an `app-card-modal` (up to 960 × 760 px). One column: the title (a field that wraps and grows); a row with the date it was created, the state, the priority and the labels, with «Copiar» and «Eliminar» at its right end; then the description. Only the text of the description scrolls, with `app-scroll-more` under it; the sheet scrolls whole. Title and description save when they lose the focus or the editor closes.
- **Description**: Markdown (`app-markdown-editor`) with a switch, «Editar» (the source, every mark visible) and «Vista» (formatted, read only). It opens in «Vista» when there is text; a double click on it goes to «Editar». It is stored as the Markdown source in `text`. The TipTap code (about 150 kB gzipped) is downloaded when the first editor opens, never with the board.
- **Labels** (`app-label-picker`, `label-logic.ts`): a chip is a small pill filled with `--control`, and only its dot has colour (`.label-dot.label-red`, nine tones in the `--label-*` tokens; grey by default). The "+" of a card, or L, opens a menu with a search field, the labels the card has (ticked, first) and the rest of the list; ticking does not close it. What is typed and is not a label yet can be created: the menu asks for its colour and the label is kept in the list and put on the card. The palette button at the end of a row changes the colour of that label in the whole list. Arrows, Enter and Esc work from the field.
- **Priority** (`app-priority-icon`, `extra.priority` = low · medium · high · urgent): four vertical bars inside a round silhouette, one more filled for each step; urgent is a full disc in the text colour with an exclamation mark. The `prioridad` select of older boards (baja/media/alta) is read as a priority until one is set, and setting one clears it.
- **Status icon** (`app-status-icon`, `COLUMN_ICONS` in shared): seven circles in the colour of the column: backlog (dashed), to do (empty), in progress (half), in review (three quarters), blocked (minus), done (tick) and canceled (cross). A column may choose one (`column.icon`); without one it shows to do first, done last and in progress in between.
- **Column colour and icon** (`app-column-style`, in the new-list flow and the settings): two compact buttons per column, each opening an `app-dropdown`. A column colour is the name of a tone or `#rrggbb`.

### Receipts

A ticket prints as a receipt for a thermal roll (80 mm by default, 58 mm optional), plain black on white. It is drawn from the `Receipt` model in `shared`, so any other printer would draw from the same data. «Formato de ticket» (from Tickets) is a screen with a live preview (on a phone, in a sheet that «Vista previa» opens): the business data are saved on the account; the roll width and the text option in the browser. The text option («Negrita», «Consolas», «Más grande») exists because thin text prints faded on cheap heads, and which one reads best depends on the printer. When printing, the logo is dithered to pure black and white at one pixel per dot of a 203 dpi head: receipt printer drivers drop greys.
