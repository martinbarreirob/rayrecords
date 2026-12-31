import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import type { Manufacturer, Product, ProductSales, StockCategory } from '@rayrecords/shared';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialog } from '../../../core/ui/confirm-dialog';
import { Select } from 'primeng/select';
import { forkJoin } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { formatCents, formatUnits, shownLabel } from '../../../core/format';
import { AddButton } from '../../../core/ui/add-button';
import { DATA_TABLE } from '../../../core/ui/data-table/data-table';
import { TableColumns } from '../../../core/ui/data-table/table-columns';
import { createTable } from '../../../core/ui/data-table/table-model';
import { PageHeader } from '../../../core/ui/page-header';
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
import { CategoryBadge } from '../../categories/category-badge';
import { UNCATEGORIZED_LOOK } from '../../categories/uncategorized';
import { ProductDialog } from './product-dialog';
import { ProductSheet } from './product-sheet';
import type { SheetState } from '../../../core/ui/bottom-sheet';
import {
  LEVEL_CHOICES,
  STOCK_COLUMNS,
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
import { FilterMenu } from '../../../core/ui/filter-menu';
import { Icon } from '../../../core/ui/icon';
import { RowMenu } from '../../../core/ui/row-menu';
import { closeOffPhone, injectIsPhone } from '../../../core/ui/viewport';
import { byName } from '../../../core/text';
import { NoticeService } from '../../../core/ui/notice.service';
import { withManufacturer } from '../manufacturers/manufacturers-logic';
import { dangerQuestion } from '../../../core/ui/confirmations';
import { prefersNativePickers } from '../../../core/ui/native-pickers';

/**
 * The whole stock in one table, with a search box and a menu of filters. Products are added
 * and edited in a dialog; categories are the user's own and are managed in another one.
 */
@Component({
  selector: 'app-stock-page',
  imports: [
    Icon,
    FormsModule,
    DATA_TABLE,
    TableColumns,
    FilterMenu,
    Select,
    ConfirmDialog,
    RowMenu,
    PageHeader,
    AddButton,
    ProductDialog,
    ProductSheet,
    CategoriesDialog,
    CategoryLabel,
    CategoryBadge,
    CategorySelect,
  ],
  providers: [ConfirmationService],
  host: { class: 'page' },
  styleUrl: './stock-page.scss',
  template: `
    <app-page-header
      title="Stock"
      eyebrow="Gestión"
      [hideEyebrowOnMobile]="true"
      [stretchActions]="true"
    >
      <button type="button" class="btn categories-btn" (click)="categoriesOpen.set(true)">
        <app-icon name="tag" />
        Categorías
      </button>
      <app-add-button
        label="Nuevo producto"
        icon="plus"
        [fillOnMobile]="true"
        (pressed)="openCreate()"
      />
    </app-page-header>

    @if (error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }

    <div class="list-toolbar">
      <label class="search">
        <app-icon name="search" />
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
      <app-filter-menu [count]="filterCount()" (cleared)="clearFilters()">
        @defer (on idle) {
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
                [autofocusFilter]="focusSearch"
                filterBy="name"
                filterPlaceholder="Buscar proveedor"
                ariaLabelledBy="stock-filter-manufacturer"
                appendTo="body"
                styleClass="w-full"
              />
            </div>
          }
          <div class="field wide">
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
        }
      </app-filter-menu>
      <span class="spacer"></span>
      <p class="shown muted" aria-live="polite">
        <span>{{ shownLabel() }}</span>
        @if (visible().length) {
          <span class="totals">
            {{ units(totals().units) }} uds. · <strong>{{ money(totals().valueCents) }}</strong>
          </span>
        }
      </p>
      <app-table-columns [table]="table" />
    </div>

    <app-data-table
      label="Lista de productos"
      loadingText="Cargando el stock…"
      paged
      pressable
      [table]="table"
      [rows]="visible()"
      [loading]="loading()"
      [resetOn]="filters()"
      (rowPress)="openRow($event)"
    >
      <ng-template [appCell]="table" column="name" let-row>
        <button
          type="button"
          class="row-key name"
          [class.muted]="row.inactive"
          [title]="row.notes ?? row.name"
        >
          {{ row.name }}
        </button>
        @if (row.sku) {
          <span class="sku">{{ row.sku }}</span>
        }
      </ng-template>
      <ng-template [appCell]="table" column="cat" let-row>
        <app-category-label
          size="sm"
          [class.muted]="row.category === null"
          [look]="row.category"
          [name]="row.categoryName"
        />
      </ng-template>
      <ng-template [appCell]="table" column="qty" let-row>
        <span class="qty">
          @if (row.inactive) {
            <span class="badge" title="Desactivado: no aparece en Ventas">Inactivo</span>
          }
          @if (row.level === 'none') {
            <span class="muted" title="No lleva stock: se vende sin límite">Sin stock</span>
          } @else {
            @if (row.inactive) {
              <!-- Nobody has to buy more of what is not sold. -->
            } @else if (row.level === 'out') {
              <span class="badge danger">Agotado</span>
            } @else if (row.level === 'low') {
              <span class="badge warning">Bajo</span>
            }
            {{ units(row.quantity) }}
          }
        </span>
      </ng-template>
      <ng-template [appCell]="table" column="sold" let-row>{{ units(row.soldUnits) }}</ng-template>
      <ng-template [appCell]="table" column="cost" let-row>{{ money(row.costCents) }}</ng-template>
      <ng-template [appCell]="table" column="price" let-row>{{ price(row) }}</ng-template>
      <ng-template [appCell]="table" column="margin" let-row>{{
        row.openPrice ? '—' : margin(row)
      }}</ng-template>
      <ng-template [appCell]="table" column="value" let-row>{{
        row.level === 'none' ? '—' : money(row.valueCents)
      }}</ng-template>
      <ng-template [appRowActions]="table" let-row>
        <button
          type="button"
          class="btn ghost icon sm"
          aria-haspopup="menu"
          [attr.aria-label]="'Opciones: ' + row.name"
          (click)="openMenu($event, row)"
        >
          <app-icon name="dots" />
        </button>
      </ng-template>

      <!-- Phone: the row is an icon and two lines (name and price; stock and total). -->
      <ng-template [appPhoneRow]="table" let-row>
        <app-category-badge size="md" [look]="row.category ?? uncategorized" />
        <span class="ph">
          <span class="ph-name truncate">{{ row.name }}</span>
          <span class="ph-figure">{{ price(row) }}</span>
          @if (row.level === 'none') {
            <span class="ph-more muted">{{ row.inactive ? 'Inactivo · ' : '' }}No lleva stock</span>
          } @else {
            <span class="ph-more muted">
              {{ row.inactive ? 'Inactivo · ' : '' }}{{ units(row.quantity) }}
              {{ row.quantity === 1 ? 'unidad' : 'unidades' }}
            </span>
            <span class="ph-more muted">{{ money(row.valueCents) }}</span>
          }
        </span>
      </ng-template>

      <ng-template appTableEmpty>
        @if (rows().length === 0) {
          <strong>Todavía no hay productos.</strong>
          <span>
            Añade el primero con
            <button type="button" class="link" (click)="openCreate()">Nuevo producto</button>.
          </span>
        } @else {
          <strong>Ningún producto coincide.</strong>
          <span>Prueba con otra búsqueda o cambia los filtros.</span>
          <button type="button" class="btn sm" (click)="clearFilters()">Quitar filtros</button>
        }
      </ng-template>
    </app-data-table>

    @if (visible().length) {
      <p class="foot muted" aria-live="polite">
        {{ shownLabel() }} · {{ units(totals().units) }} uds. ·
        <strong>{{ money(totals().valueCents) }}</strong>
      </p>
    }

    @defer (when asking(); prefetch on idle) {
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
          (saleToggled)="toggleSale($event)"
          (removed)="remove($event)"
        />
      }
    }
    @defer (on idle) {
      <app-row-menu #menu />
      <app-confirm-dialog />
    }
  `,
})
export class StockPage {
  protected readonly focusSearch = !prefersNativePickers();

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
  protected readonly shownLabel = computed(() =>
    shownLabel(this.visible().length, this.rows().length, 'producto', 'productos'),
  );
  protected readonly uncategorized = UNCATEGORIZED_LOOK;

  protected readonly table = createTable<ProductRow>({
    id: 'stock',
    sort: { id: 'name', direction: 'asc' },
    resizable: true,
    columns: STOCK_COLUMNS,
  });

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
  /** Some dialog is open, or the sheet: the first time, they are made. */
  protected readonly asking = computed(
    () => this.editorOpen() || this.categoriesOpen() || this.sheetState() !== 'closed',
  );

  protected readonly rows = computed(() =>
    toRows(this.products(), this.categories(), this.manufacturers(), this.sales()),
  );
  protected readonly filters = computed(() => ({
    query: this.query(),
    category: this.category(),
    level: this.level(),
    manufacturer: this.manufacturer(),
  }));
  protected readonly visible = computed(() => filterProducts(this.rows(), this.filters()));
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
    closeOffPhone(this.phone, () => this.sheetState.set('closed'));
    // "Añadir un producto al stock" from the stock search arrives as ?nuevo=1: open the form once.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      // The dashboard and the manufacturers screen link here with a sort or a filter already on.
      const order = params.get('orden');
      if (order === 'vendidos') this.table.sortForVisit({ id: 'sold', direction: 'desc' });
      if (order === 'menos-vendidos') this.table.sortForVisit({ id: 'sold', direction: 'asc' });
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
  }

  protected setCategory(value: CategoryFilter | null): void {
    this.category.set(value ?? 'all');
  }

  protected setManufacturer(value: ManufacturerFilter | null): void {
    this.manufacturer.set(value || 'all');
  }

  protected setLevel(value: LevelFilter): void {
    this.level.set(value);
  }

  protected clearFilters(): void {
    this.query.set('');
    this.category.set('all');
    this.level.set('all');
    this.manufacturer.set('all');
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

  /** A press on a row opens its product: the editor on a desktop, the sheet on a phone. */
  protected openRow(row: ProductRow): void {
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
  private replace(saved: Product): void {
    this.products.update((products) =>
      products.some((product) => product.id === saved.id)
        ? products.map((product) => (product.id === saved.id ? saved : product))
        : [...products, saved],
    );
  }

  protected onSaved(saved: Product): void {
    this.replace(saved);
    this.editorOpen.set(false);
    // Phone: an edited product goes back to its summary; a new one just closes the sheet.
    if (this.phone()) {
      if (this.sheetId() === saved.id) this.sheetState.set('peek');
      else this.sheetState.set('closed');
    }
  }

  /** By its name in the template: the class itself would load with the page, and it is deferred. */
  private readonly menu = viewChild<RowMenu>('menu');

  protected openMenu(event: Event, row: ProductRow): void {
    this.menu()?.toggle(event, [
      { label: 'Editar', icon: 'pencil', command: () => this.openEdit(row) },
      {
        label: row.inactive ? 'Activar' : 'Desactivar',
        icon: row.inactive ? 'eye' : 'eye-off',
        command: () => this.toggleSale(row),
      },
      {
        label: 'Eliminar',
        icon: 'trash',
        styleClass: 'menu-danger',
        command: () => this.remove(row),
      },
    ]);
  }

  /** Takes a product off sale, or puts it back: it stays in the stock either way. */
  protected toggleSale(row: ProductRow): void {
    this.api.updateProduct(row.id, { inactive: !row.inactive }).subscribe({
      next: (saved) => {
        this.replace(saved);
        this.error.set('');
        this.notices.done(
          saved.inactive
            ? `«${saved.name}» desactivado: ya no aparece en Ventas.`
            : `«${saved.name}» activado: vuelve a aparecer en Ventas.`,
        );
      },
      error: (error: unknown) => this.error.set(apiErrorMessage(error)),
    });
  }

  protected remove(row: ProductRow): void {
    this.confirmation.confirm(
      dangerQuestion({
        header: 'Borrar producto',
        message: `¿Borrar «${row.name}» del stock? No se puede deshacer.`,
        acceptLabel: 'Borrar',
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
      }),
    );
  }
}
