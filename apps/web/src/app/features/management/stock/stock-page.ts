import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import type { Manufacturer, Product, ProductSales, StockCategory } from '@rayrecords/shared';
import { ConfirmationService, type MenuItem } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { Menu, MenuModule } from 'primeng/menu';
import { PaginatorModule, type PaginatorState } from 'primeng/paginator';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { forkJoin } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { formatCents, formatUnits } from '../../../core/format';
import { AddButton } from '../../../core/ui/add-button';
import { PageHeader } from '../../../core/ui/page-header';
import { DEFAULT_PAGE_SIZE, fitPageSize } from '../../../core/ui/page-size';
import {
  CategoriesDialog,
  type CategoryOps,
  type CategoryTexts,
} from '../../categories/categories-dialog';
import {
  ALL_CATEGORY_NAME,
  AllCategoryStore,
  allCategoryEntry,
  withAllCategory,
} from '../../categories/all-category';
import { CategoryLabel } from '../../categories/category-label';
import { CategorySelect, type CategoryOption } from '../../categories/category-select';
import { ProductDialog } from './product-dialog';
import { ProductSheet } from './product-sheet';
import type { SheetState } from '../../../core/ui/bottom-sheet';

/** Used until the real heights can be measured (first paint). */
const ROW_FALLBACK = 41;
const CARD_BORDER = 2;
/** Fewest rows the desktop table pages by; `.table-area` keeps room for them (see the styles). */
const MIN_ROWS = 5;
/** Rows per page on a phone, where the page scrolls instead of fitting the window. */
const MOBILE_PAGE_SIZE = 8;
import {
  LEVEL_CHOICES,
  NO_CATEGORY,
  stockTotals,
  priceText,
  activeFilterCount,
  filterProducts,
  netMarginText,
  productCounts,
  toRows,
  type CategoryFilter,
  type LevelFilter,
  type ManufacturerFilter,
  type ProductRow,
} from './stock-logic';
import { Icon } from '../../../core/ui/icon';
import { injectIsPhone } from '../../../core/ui/viewport';
import { byName } from '../../../core/text';
import { NoticeService } from '../../../core/ui/notice.service';
import { withManufacturer } from '../manufacturers/manufacturers-logic';

/**
 * The whole stock in one table, with a search box and a folding filter panel. Products are added
 * and edited in a dialog; categories are the user's own and are managed in another one.
 */
@Component({
  selector: 'app-stock-page',
  imports: [
    Icon,
    FormsModule,
    TableModule,
    SelectModule,
    ConfirmDialogModule,
    MenuModule,
    PageHeader,
    AddButton,
    ProductDialog,
    ProductSheet,
    CategoriesDialog,
    CategoryLabel,
    CategorySelect,
    PaginatorModule,
  ],
  providers: [ConfirmationService],
  host: {
    class: 'page',
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'filtersOpen.set(false)',
  },
  styleUrl: './stock-page.scss',
  template: `
    <app-page-header title="Stock" eyebrow="Gestión" [hideEyebrowOnMobile]="true">
      <button type="button" class="btn categories-btn" (click)="categoriesOpen.set(true)">
        <app-icon name="tag" />
        Categorías
      </button>
      <app-add-button label="Nuevo producto" (pressed)="openCreate()" />
    </app-page-header>

    @if (error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }

    <div class="toolbar">
      <label class="search">
        <span class="sr-only">Buscar en el stock</span>
        <input
          class="input"
          type="search"
          autocomplete="off"
          enterkeyhint="search"
          placeholder="Buscar por nombre, referencia, categoría o proveedor…"
          [ngModel]="query()"
          (ngModelChange)="setQuery($event)"
        />
      </label>
      <div class="filters-wrap">
        <button
          type="button"
          class="btn filters-toggle"
          aria-label="Filtros"
          aria-controls="stock-filters"
          [attr.aria-expanded]="filtersOpen()"
          (click)="filtersOpen.set(!filtersOpen())"
        >
          <app-icon name="adjustments-horizontal" />
          <span class="label">Filtros</span>
          @if (filterCount(); as count) {
            <span class="badge accent">{{ count }}</span>
          }
          <app-icon class="caret" [name]="!filtersOpen() ? 'chevron-down' : 'chevron-up'" />
        </button>
        <section
          id="stock-filters"
          class="filters"
          aria-label="Filtros del stock"
          [hidden]="!filtersOpen()"
        >
          <div class="field">
            <span id="stock-filter-category">Categoría</span>
            <app-category-select
              [options]="categoryOptions()"
              [value]="category()"
              (valueChange)="setCategory($event)"
              ariaLabelledBy="stock-filter-category"
            />
          </div>
          @if (manufacturers().length) {
            <div class="field">
              <span id="stock-filter-manufacturer">Proveedor</span>
              <p-select
                [options]="manufacturerOptions()"
                optionLabel="name"
                optionValue="id"
                [ngModel]="manufacturer()"
                (ngModelChange)="setManufacturer($event)"
                [filter]="manufacturerOptions().length > 8"
                filterBy="name"
                filterPlaceholder="Buscar proveedor"
                ariaLabelledBy="stock-filter-manufacturer"
                appendTo="body"
                styleClass="w-full"
              />
            </div>
          }
          <div class="field">
            <span id="stock-filter-level">Estado</span>
            <div class="segmented" role="group" aria-labelledby="stock-filter-level">
              @for (choice of levels; track choice.id) {
                <button
                  type="button"
                  [attr.aria-pressed]="level() === choice.id"
                  (click)="setLevel(choice.id)"
                >
                  {{ choice.label }}
                </button>
              }
            </div>
          </div>
          @if (filterCount() || query()) {
            <button type="button" class="btn ghost clear-in-panel" (click)="clearFilters()">
              Quitar filtros
            </button>
          }
        </section>
      </div>
      @if (filterCount() || query()) {
        <button type="button" class="btn ghost clear-toolbar" (click)="clearFilters()">
          Quitar filtros
        </button>
      }
      <span class="spacer"></span>
      <p class="shown muted" aria-live="polite">
        <span>{{ shownLabel() }}</span>
        @if (visible().length) {
          <span class="totals">
            {{ units(totals().units) }} uds. · <strong>{{ money(totals().valueCents) }}</strong>
          </span>
        }
      </p>
    </div>

    <div #area class="table-area">
      <div
        class="table-card"
        [class.is-empty]="isEmpty()"
        [class.is-refreshing]="loading() && rows().length > 0"
        [attr.aria-busy]="loading()"
      >
        <p-table
          [value]="visible()"
          dataKey="id"
          [sortField]="sort().field"
          [sortOrder]="sort().order"
          [paginator]="true"
          [rows]="pageSize()"
          [(first)]="first"
          [rowHover]="true"
          styleClass="stock-table"
        >
          <ng-template #header>
            <tr>
              <th class="c-name" pSortableColumn="name">
                <span class="th-sort">Producto <p-sorticon field="name" /></span>
              </th>
              <th class="c-cat" pSortableColumn="categoryName">
                <span class="th-sort">Categoría <p-sorticon field="categoryName" /></span>
              </th>
              <th class="c-qty num" pSortableColumn="quantity">
                <span class="th-sort">Cantidad <p-sorticon field="quantity" /></span>
              </th>
              <th class="c-sold num" pSortableColumn="soldUnits">
                <span class="th-sort">Vendidos <p-sorticon field="soldUnits" /></span>
              </th>
              <th class="c-cost num" pSortableColumn="costCents">
                <span class="th-sort">Compra <p-sorticon field="costCents" /></span>
              </th>
              <th class="c-price num" pSortableColumn="priceCents">
                <span class="th-sort">PVP <p-sorticon field="priceCents" /></span>
              </th>
              <th class="c-margin num" pSortableColumn="marginCents">
                <span class="th-sort">Margen <p-sorticon field="marginCents" /></span>
              </th>
              <th class="c-value num" pSortableColumn="valueCents">
                <span class="th-sort">Valor <p-sorticon field="valueCents" /></span>
              </th>
              <th class="c-actions"><span class="sr-only">Acciones</span></th>
            </tr>
          </ng-template>

          <ng-template #body let-row>
            <tr
              class="st-row"
              [attr.role]="phone() ? 'button' : null"
              [attr.tabindex]="phone() ? 0 : null"
              (click)="onRowClick(row, $event)"
              (keydown.enter)="onRowClick(row, $event)"
            >
              <td class="c-name">
                <span class="name" [title]="row.notes ?? row.name">{{ row.name }}</span>
                @if (row.sku) {
                  <span class="sku">{{ row.sku }}</span>
                }
              </td>
              <td class="c-cat">
                <span class="cat" [class.cat-none]="row.category === null">
                  <app-category-label
                    [look]="row.category"
                    [name]="row.categoryName"
                    [size]="phone() ? 'md' : 'sm'"
                  />
                </span>
              </td>
              <td class="c-qty num">
                @if (row.level === 'out') {
                  <span class="badge danger">Agotado</span>
                } @else if (row.level === 'low') {
                  <span class="badge warning">Bajo</span>
                }
                @if (row.level === 'none') {
                  <span class="muted" title="No lleva stock: se vende sin límite">Sin stock</span>
                } @else {
                  <span class="qty">{{ units(row.quantity) }}</span>
                }
              </td>
              <td class="c-sold num">{{ units(row.soldUnits) }}</td>
              <td class="c-cost num">{{ money(row.costCents) }}</td>
              <td class="c-price num">{{ price(row) }}</td>
              <td class="c-margin num">{{ row.openPrice ? '—' : margin(row) }}</td>
              <td class="c-value num">
                {{ row.level === 'none' ? '—' : money(row.valueCents) }}
              </td>
              <!-- Phone only: the row is an icon and two lines (name and price; stock and total). -->
              <td class="c-phone">
                <div class="ph-line">
                  <span class="ph-name">{{ row.name }}</span>
                  <span class="ph-price">{{ price(row) }}</span>
                </div>
                <div class="ph-line">
                  @if (row.level === 'none') {
                    <span class="ph-qty"><span class="ph-unit">No lleva stock</span></span>
                  } @else {
                    <span class="ph-qty">
                      {{ units(row.quantity) }}
                      <span class="ph-unit">{{ row.quantity === 1 ? 'unidad' : 'unidades' }}</span>
                    </span>
                    <span class="ph-total">{{ money(row.valueCents) }}</span>
                  }
                </div>
              </td>
              <td class="c-actions">
                <button
                  type="button"
                  class="btn ghost icon"
                  aria-haspopup="menu"
                  [attr.aria-label]="'Opciones: ' + row.name"
                  (click)="openMenu($event, row, menu)"
                >
                  <app-icon name="dots" />
                </button>
              </td>
            </tr>
          </ng-template>

          <ng-template #emptymessage>
            @if (loading()) {
              <tr class="ghost-status">
                <td colspan="9"><span class="sr-only" role="status">Cargando el stock…</span></td>
              </tr>
              @for (width of ghostRows; track $index) {
                <tr class="st-row skel-in" aria-hidden="true">
                  <td class="c-name">
                    <span class="skeleton ghost-name" [style.width.%]="width"></span>
                  </td>
                  <td class="c-cat"><span class="skeleton ghost-pill"></span></td>
                  <td class="c-qty num"><span class="skeleton ghost-num"></span></td>
                  <td class="c-sold num"><span class="skeleton ghost-num"></span></td>
                  <td class="c-cost num"><span class="skeleton ghost-num"></span></td>
                  <td class="c-price num"><span class="skeleton ghost-num"></span></td>
                  <td class="c-margin num"><span class="skeleton ghost-num"></span></td>
                  <td class="c-value num"><span class="skeleton ghost-num"></span></td>
                  <td class="c-actions"></td>
                  <td class="c-phone">
                    <span class="skeleton ghost-name" [style.width.%]="width"></span>
                    <span class="skeleton ghost-name" [style.width.%]="width - 20"></span>
                  </td>
                </tr>
              }
            } @else {
              <tr class="empty-row">
                <td colspan="9" class="empty-cell" [style.height.px]="emptyHeight()">
                  @if (rows().length === 0) {
                    <strong>Todavía no hay productos.</strong>
                    <span>
                      Añade el primero con
                      <button type="button" class="link" (click)="openCreate()">
                        Nuevo producto</button
                      >.
                    </span>
                  } @else {
                    <strong>Ningún producto coincide.</strong>
                    <span>Prueba con otra búsqueda o cambia los filtros.</span>
                    <button type="button" class="btn sm" (click)="clearFilters()">
                      Quitar filtros
                    </button>
                  }
                </td>
              </tr>
            }
          </ng-template>
        </p-table>
      </div>
    </div>

    @if (visible().length) {
      <p class="foot muted" aria-live="polite">
        {{ shownLabel() }} · {{ units(totals().units) }} uds. ·
        <strong>{{ money(totals().valueCents) }}</strong>
      </p>
    }

    <div class="pager">
      <p-paginator
        [first]="first()"
        [rows]="pageSize()"
        [totalRecords]="visible().length"
        [pageLinkSize]="phone() ? 3 : 5"
        (onPageChange)="onPage($event)"
      />
    </div>

    <app-product-dialog
      [open]="editorOpen()"
      [product]="editing()"
      [categories]="categories()"
      [manufacturers]="manufacturers()"
      [vatRates]="vatRates()"
      (saved)="onSaved($event)"
      (categoryCreated)="onCategoryCreated($event)"
      (manufacturerCreated)="onManufacturerCreated($event)"
      (closed)="editorOpen.set(false)"
    />
    <app-categories-dialog
      [open]="categoriesOpen()"
      [categories]="managedCategories()"
      [counts]="managedCounts()"
      [ops]="categoryOps"
      [texts]="categoryTexts"
      (changed)="load()"
      (closed)="categoriesOpen.set(false)"
    />
    @if (phone()) {
      <app-product-sheet
        [(state)]="sheetState"
        [row]="sheetRow()"
        [categories]="categories()"
        [manufacturers]="manufacturers()"
        [vatRates]="vatRates()"
        [resetOn]="sheetKey()"
        (saved)="onSaved($event)"
        (categoryCreated)="onCategoryCreated($event)"
        (manufacturerCreated)="onManufacturerCreated($event)"
        (removed)="remove($event)"
      />
    }
    <p-menu #menu [model]="menuItems()" [popup]="true" appendTo="body">
      <ng-template #item let-item>
        <a class="p-menu-item-link" role="menuitem" tabindex="-1">
          <app-icon class="p-menu-item-icon" [name]="$any(item.icon)" />
          <span class="p-menu-item-label">{{ item.label }}</span>
        </a>
      </ng-template>
    </p-menu>
    <p-confirmdialog />
  `,
})
export class StockPage {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly confirmation = inject(ConfirmationService);

  /** What the category manager does with the stock categories. */
  private readonly allCategory = inject(AllCategoryStore);
  protected readonly categoryOps: CategoryOps = withAllCategory(
    {
      create: (input) => this.api.createStockCategory(input),
      update: (id, changes) => this.api.updateStockCategory(id, changes),
      remove: (id) => this.api.deleteStockCategory(id),
    },
    this.allCategory,
  );
  protected readonly categoryTexts: CategoryTexts = {
    count: (n) => (n === 0 ? 'sin productos' : n === 1 ? '1 producto' : `${n} productos`),
    deleteEffect: (n) =>
      n === 0
        ? 'No tiene productos.'
        : n === 1
          ? 'Su producto se quedará sin categoría.'
          : `Sus ${n} productos se quedarán sin categoría.`,
  };

  protected readonly money = formatCents;
  protected margin = (product: Pick<Product, 'priceCents' | 'costCents' | 'vatRate'>): string =>
    netMarginText(product.priceCents, product.costCents, product.vatRate);
  protected readonly levels = LEVEL_CHOICES;
  protected readonly price = priceText;
  protected readonly totals = computed(() => stockTotals(this.visible()));
  protected readonly shownLabel = computed(() => {
    const total = this.rows().length;
    const shown = this.visible().length;
    const noun = total === 1 ? 'producto' : 'productos';
    return shown === total ? `${total} ${noun}` : `${shown} de ${total} ${noun}`;
  });
  protected readonly ghostRows = [62, 48, 70, 54, 66, 44];

  // Data
  private readonly products = signal<Product[]>([]);
  protected readonly categories = signal<StockCategory[]>([]);
  protected readonly manufacturers = signal<Manufacturer[]>([]);
  private readonly sales = signal<ProductSales[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');

  // Search and filters
  protected readonly query = signal('');
  protected readonly category = signal<CategoryFilter>('all');
  protected readonly level = signal<LevelFilter>('all');
  protected readonly manufacturer = signal<ManufacturerFilter>('all');
  /** How the table starts sorted: by name, or best sellers first when the address asks for it. */
  protected readonly sort = signal<{ field: string; order: 1 | -1 }>({ field: 'name', order: 1 });
  protected readonly filtersOpen = signal(false);

  // Paging
  /** Rows per page: as many as fit the window (see `fit`), so the screen never scrolls. */
  protected readonly pageSize = signal(DEFAULT_PAGE_SIZE);
  /** Height the empty message takes, so it fills the table area; `null` lets it be as tall as its text. */
  protected readonly emptyHeight = signal<number | null>(null);
  private readonly area = viewChild<ElementRef<HTMLElement>>('area');
  protected readonly first = signal(0);

  // Dialogs
  protected readonly editorOpen = signal(false);
  /** Phone: the product sheet replaces the dialog and the row menu. */
  protected readonly phone = injectIsPhone();
  protected readonly sheetState = signal<SheetState>('closed');
  private readonly sheetId = signal<string | null>(null);
  /** Counts the openings of the sheet, so its form starts over each time. */
  protected readonly sheetKey = signal(0);
  protected readonly sheetRow = computed(
    () => this.rows().find(({ id }) => id === this.sheetId()) ?? null,
  );
  protected readonly editing = signal<Product | null>(null);
  protected readonly categoriesOpen = signal(false);

  protected readonly rows = computed(() =>
    toRows(this.products(), this.categories(), this.manufacturers(), this.sales()),
  );
  private readonly filters = computed(() => ({
    query: this.query(),
    category: this.category(),
    level: this.level(),
    manufacturer: this.manufacturer(),
  }));
  protected readonly visible = computed(() => filterProducts(this.rows(), this.filters()));
  /** Nothing to list (and not because it is still loading): the card shows the empty message. */
  protected readonly isEmpty = computed(() => !this.loading() && this.visible().length === 0);
  /** The VAT rates the stock already uses, for the product form to offer. */
  protected readonly vatRates = computed(() => [
    ...new Set(this.products().map(({ vatRate }) => vatRate)),
  ]);
  /** The manufacturer filter: everyone first, then each one. */
  protected readonly manufacturerOptions = computed(() => [
    { id: 'all', name: 'Todos' },
    ...this.manufacturers(),
  ]);
  protected readonly counts = computed(() => productCounts(this.products()));
  protected readonly filterCount = computed(() => activeFilterCount(this.filters()));

  /** "Todas" first, with the look the user gave it, then the stock categories. */
  protected readonly managedCategories = computed(() => [
    allCategoryEntry(this.allCategory.look()),
    ...this.categories(),
  ]);
  protected readonly managedCounts = computed(
    () => new Map([...this.counts(), ['all', this.products().length]]),
  );

  protected readonly categoryOptions = computed<CategoryOption[]>(() => [
    { value: 'all', label: ALL_CATEGORY_NAME, look: this.allCategory.look() },
    { value: 'none', label: NO_CATEGORY, look: null },
    ...this.categories().map((category) => ({
      value: category.id,
      label: category.name,
      look: category,
    })),
  ]);

  constructor() {
    this.load();
    // Leaving the phone layout drops the sheet.
    effect(() => {
      if (!this.phone()) untracked(() => this.sheetState.set('closed'));
    });
    // The page size follows the window and what the table holds (rows and the room they have).
    const injector = inject(Injector);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const area = this.area()?.nativeElement;
      if (!area || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => this.fit());
      observer.observe(area);
      destroyRef.onDestroy(() => observer.disconnect());
    });
    effect(() => {
      this.visible();
      this.loading();
      afterNextRender(() => this.fit(), { injector });
    });
    // "Añadir un producto al stock" from the stock search arrives as ?nuevo=1: open the form once.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      // The dashboard and the manufacturers screen link here with a sort or a filter already on.
      const order = params.get('orden');
      if (order === 'vendidos') this.sort.set({ field: 'soldUnits', order: -1 });
      else if (order === 'menos-vendidos') this.sort.set({ field: 'soldUnits', order: 1 });
      const maker = params.get('proveedor');
      if (maker) this.setManufacturer(maker);
      const search = params.get('buscar');
      if (!params.has('nuevo') && search === null) return;
      if (params.has('nuevo')) this.openCreate();
      // A product picked in the command palette arrives as ?buscar=<name>: fill the search box.
      if (search !== null) this.setQuery(search);
      void this.router.navigate([], {
        queryParams: { nuevo: null, buscar: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    });
  }

  /**
   * Sets the rows per page to as many whole rows as fit in the space the table area has: its
   * height minus the header row, over the height of a row (never under `MIN_ROWS`, which the area
   * always has room for). The card is as tall as its rows, so no row is ever cut and no blank
   * band is left inside it; only the empty message is stretched to fill the area. On a phone the
   * page scrolls, so a fixed `MOBILE_PAGE_SIZE` is used.
   */
  private fit(): void {
    const area = this.area()?.nativeElement;
    if (!area) return;
    // Phones let the page scroll; only the desktop table is fitted to the window.
    if (this.phone()) {
      this.emptyHeight.set(null);
      return this.setPageSize(MOBILE_PAGE_SIZE);
    }
    const height = (selector: string): number =>
      area.querySelector(selector)?.getBoundingClientRect().height ?? 0;
    const available = area.clientHeight - height('.p-datatable-thead') - CARD_BORDER;
    this.emptyHeight.set(available > 0 ? Math.floor(available) : null);
    // Ghost rows are shorter than real ones: only a real row tells how many fit.
    const row = height('tr.st-row:not(.skel-in)') || ROW_FALLBACK;
    this.setPageSize(fitPageSize(available, row, MIN_ROWS));
  }

  private setPageSize(size: number): void {
    if (size === this.pageSize()) return;
    this.pageSize.set(size);
    // Stay on the page that holds the first row now on screen.
    this.first.update((first) => Math.floor(first / size) * size);
  }

  /** Filters are a popover: a click anywhere else (not on its select's list either) closes it. */
  protected onDocumentClick(event: Event): void {
    if (!this.filtersOpen()) return;
    const inside = event
      .composedPath()
      .some(
        (node) =>
          node instanceof Element && node.matches('.filters-wrap, .p-select-overlay, .p-overlay'),
      );
    if (!inside) this.filtersOpen.set(false);
  }

  protected load(): void {
    this.loading.set(true);
    forkJoin({
      products: this.api.products(),
      categories: this.api.stockCategories(),
      manufacturers: this.api.manufacturers(),
      sales: this.api.topProducts(),
    }).subscribe({
      next: ({ products, categories, manufacturers, sales }) => {
        this.products.set(products);
        this.categories.set(categories);
        this.manufacturers.set(manufacturers);
        this.sales.set(sales);
        const maker = this.manufacturer();
        if (maker !== 'all' && !manufacturers.some(({ id }) => id === maker)) {
          this.manufacturer.set('all');
        }
        // A filter on a category that is gone would hide everything with no way to see why.
        const category = this.category();
        if (
          category !== 'all' &&
          category !== 'none' &&
          !categories.some(({ id }) => id === category)
        ) {
          this.category.set('all');
        }
        this.error.set('');
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(apiErrorMessage(error));
        this.loading.set(false);
      },
    });
  }

  protected units(value: number): string {
    return formatUnits(value);
  }

  // Search and filters

  protected setQuery(value: string): void {
    this.query.set(value ?? '');
    this.first.set(0);
  }

  protected setCategory(value: CategoryFilter | null): void {
    this.category.set(value ?? 'all');
    this.first.set(0);
  }

  protected setManufacturer(value: ManufacturerFilter | null): void {
    this.manufacturer.set(value || 'all');
    this.first.set(0);
  }

  protected setLevel(value: LevelFilter): void {
    this.level.set(value);
    this.first.set(0);
  }

  protected clearFilters(): void {
    this.query.set('');
    this.category.set('all');
    this.level.set('all');
    this.manufacturer.set('all');
    this.first.set(0);
  }

  protected onPage(event: PaginatorState): void {
    this.first.set(event.first ?? 0);
  }

  // Products

  protected openCreate(): void {
    if (this.editorOpen() || this.categoriesOpen()) return;
    if (this.phone()) {
      this.sheetId.set(null);
      this.sheetKey.update((key) => key + 1);
      this.sheetState.set('expanded');
      return;
    }
    this.editing.set(null);
    this.editorOpen.set(true);
  }

  protected openEdit(row: ProductRow): void {
    this.editing.set(this.products().find((product) => product.id === row.id) ?? null);
    this.editorOpen.set(true);
  }

  /**
   * A click anywhere on a row opens its product: the editor on a desktop, the sheet on a phone.
   * The options button of the row keeps its own click.
   */
  protected onRowClick(row: ProductRow, event?: Event): void {
    if (event?.target instanceof Element && event.target.closest('.c-actions')) return;
    if (!this.phone()) return this.openEdit(row);
    this.sheetId.set(row.id);
    this.sheetKey.update((key) => key + 1);
    this.sheetState.set('peek');
  }

  /** A category made from the product form joins the list, in its place by name. */
  protected onCategoryCreated(category: StockCategory): void {
    this.categories.update((categories) =>
      categories.some(({ id }) => id === category.id)
        ? categories
        : [...categories, category].sort(byName),
    );
  }

  /** A manufacturer made from the product form joins the list, in its place by name. */
  protected onManufacturerCreated(manufacturer: Manufacturer): void {
    this.manufacturers.update((manufacturers) => withManufacturer(manufacturers, manufacturer));
  }

  /** Shows the saved product at once, without waiting for a reload. */
  protected onSaved(saved: Product): void {
    this.products.update((products) =>
      products.some((product) => product.id === saved.id)
        ? products.map((product) => (product.id === saved.id ? saved : product))
        : [...products, saved],
    );
    this.editorOpen.set(false);
    // Phone: an edited product goes back to its summary; a new one just closes the sheet.
    if (this.phone()) {
      if (this.sheetId() === saved.id) this.sheetState.set('peek');
      else this.sheetState.set('closed');
    }
  }

  /** What the options menu of a row offers; set when it opens, for the row it opens on. */
  protected readonly menuItems = signal<MenuItem[]>([]);

  protected openMenu(event: Event, row: ProductRow, menu: Menu): void {
    this.menuItems.set([
      { label: 'Editar', icon: 'pencil', command: () => this.openEdit(row) },
      {
        label: 'Eliminar',
        icon: 'trash',
        styleClass: 'menu-danger',
        command: () => this.remove(row),
      },
    ]);
    menu.toggle(event);
  }

  protected remove(row: ProductRow): void {
    this.confirmation.confirm({
      header: 'Borrar producto',
      message: `¿Borrar «${row.name}» del stock? No se puede deshacer.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Borrar',
      rejectLabel: 'Cancelar',
      rejectButtonProps: { severity: 'secondary', outlined: true },
      accept: () =>
        this.api.deleteProduct(row.id).subscribe({
          next: () => {
            this.products.update((products) => products.filter(({ id }) => id !== row.id));
            if (this.sheetId() === row.id) this.sheetState.set('closed');
            this.error.set('');
            this.notices.done(`Producto «${row.name}» borrado del stock.`);
          },
          error: (error: unknown) => this.error.set(apiErrorMessage(error)),
        }),
    });
  }
}
