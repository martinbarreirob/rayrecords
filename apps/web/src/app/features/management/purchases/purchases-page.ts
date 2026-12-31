import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { DEFAULT_TIME_ZONE, todayIn, type Manufacturer, type Purchase } from '@rayrecords/shared';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialog } from '../../../core/ui/confirm-dialog';
import { Select } from 'primeng/select';
import type { Subscription } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { formatCents, formatUnits } from '../../../core/format';
import { AddButton } from '../../../core/ui/add-button';
import { BottomSheet } from '../../../core/ui/bottom-sheet';
import { DATA_TABLE } from '../../../core/ui/data-table/data-table';
import { TableColumns } from '../../../core/ui/data-table/table-columns';
import { createTable } from '../../../core/ui/data-table/table-model';
import { FilterMenu } from '../../../core/ui/filter-menu';
import { FitViewport } from '../../../core/ui/fit-viewport';
import { Icon } from '../../../core/ui/icon';
import { PageHeader } from '../../../core/ui/page-header';
import { injectDetailSheet, injectIsPhone } from '../../../core/ui/viewport';
import { NoticeService } from '../../../core/ui/notice.service';
import { DateRangeFilter } from '../date-range-filter';
import { ALL_DATES, isRangeActive, unitsLabel, type DateRange } from '../tickets/tickets-logic';
import {
  PURCHASES_LIMIT,
  annulMessage,
  filterPurchases,
  isUntouched,
  lineBaseCents,
  purchasesTotal,
  toPurchaseRows,
  type PurchaseRow,
} from './purchases-logic';
import { withManufacturer } from '../manufacturers/manufacturers-logic';
import { SupplierPicker } from './supplier-picker';
import { dangerQuestion } from '../../../core/ui/confirmations';
import { prefersNativePickers } from '../../../core/ui/native-pickers';

/**
 * What the shop has bought, newest first, with the chosen purchase opened next to the list. A new
 * one starts by picking its manufacturer and is then filled on its own screen; annulling one takes
 * its units back out of the stock. `?proveedor=<id>` shows one manufacturer's purchases and
 * `?nueva=1` opens the manufacturer picker.
 */
@Component({
  selector: 'app-purchases-page',
  imports: [
    Icon,
    BottomSheet,
    NgTemplateOutlet,
    FormsModule,
    AddButton,
    PageHeader,
    DateRangeFilter,
    FilterMenu,
    FitViewport,
    Select,
    ConfirmDialog,
    RouterLink,
    SupplierPicker,
    DATA_TABLE,
    TableColumns,
  ],
  providers: [ConfirmationService],
  host: {
    class: 'page',
    '(document:keydown.escape)': 'onEscape()',
  },
  styleUrl: './purchases-page.scss',
  template: `
    <app-page-header title="Compras" eyebrow="Gestión" [hideEyebrowOnMobile]="true">
      <app-add-button label="Nueva compra" (pressed)="openCreate()" />
    </app-page-header>

    @if (error(); as message) {
      <p class="alert page-alert" role="alert">{{ message }}</p>
    }

    <div class="list-toolbar">
      <label class="search">
        <app-icon name="search" />
        <span class="sr-only">Buscar compras</span>
        <input
          class="input"
          type="search"
          autocomplete="off"
          enterkeyhint="search"
          placeholder="Buscar por número, proveedor, albarán o producto…"
          [ngModel]="query()"
          (ngModelChange)="query.set($event ?? '')"
        />
      </label>
      <app-filter-menu [count]="filterCount()" (cleared)="clearFilters()">
        @defer (on idle) {
          <div class="field wide">
            <span id="purchases-filter-provider">Proveedor</span>
            <p-select
              [options]="manufacturers()"
              optionLabel="name"
              optionValue="id"
              [ngModel]="manufacturer()"
              (ngModelChange)="manufacturer.set($event ?? null)"
              [ngModelOptions]="{ standalone: true }"
              placeholder="Todos los proveedores"
              [showClear]="true"
              [filter]="manufacturers().length > 8"
              [autofocusFilter]="focusSearch"
              filterBy="name"
              filterPlaceholder="Buscar proveedor"
              emptyMessage="Todavía no hay proveedores"
              ariaLabelledBy="purchases-filter-provider"
              appendTo="body"
              styleClass="w-full"
            />
          </div>
          <app-date-range-filter [(range)]="range" />
        }
      </app-filter-menu>
      <span class="spacer"></span>
      <span class="shown muted" aria-live="polite">{{ shownLabel() }}</span>
      <app-table-columns [table]="table" />
    </div>

    <div class="layout" appFitViewport>
      <section class="list" aria-label="Lista de compras">
        <app-data-table
          label="Compras"
          loadingText="Cargando compras…"
          pressable
          [table]="table"
          [rows]="visible()"
          [loading]="loading()"
          [selected]="selected()?.id ?? null"
          (rowPress)="select($event)"
        >
          <ng-template [appCell]="table" column="number" let-row>
            <span class="number">
              <button
                type="button"
                class="row-key"
                [attr.aria-pressed]="row.id === selected()?.id"
                [attr.aria-label]="'Ver la compra número ' + row.number"
              >
                #{{ row.number }}
              </button>
              @if (row.status === 'open') {
                <span class="badge warning">Abierta</span>
              }
            </span>
          </ng-template>
          <ng-template [appCell]="table" column="when" let-row>
            <span class="muted num">{{ row.when }}</span>
          </ng-template>
          <ng-template [appCell]="table" column="provider" let-row>
            <span [class.muted]="!row.manufacturerName" [title]="row.provider">
              {{ row.provider }}
            </span>
          </ng-template>
          <ng-template [appCell]="table" column="reference" let-row>
            <span [title]="row.reference ?? ''">{{ row.reference || '—' }}</span>
          </ng-template>
          <ng-template [appCell]="table" column="units" let-row>{{ count(row.units) }}</ng-template>
          <ng-template [appCell]="table" column="base" let-row>
            {{ money(row.baseCents) }}
          </ng-template>
          <ng-template [appCell]="table" column="vat" let-row>{{
            money(row.vatCents)
          }}</ng-template>
          <ng-template [appCell]="table" column="total" let-row>
            <span class="amount">{{ money(row.totalCents) }}</span>
          </ng-template>

          <ng-template [appPhoneRow]="table" let-row>
            <span class="ph">
              <span class="ph-name">
                #{{ row.number }}
                @if (row.status === 'open') {
                  <span class="badge warning">Abierta</span>
                }
              </span>
              <span class="amount">{{ money(row.totalCents) }}</span>
              <span class="ph-more truncate" [class.muted]="!row.manufacturerName">
                {{ row.provider }}
              </span>
              <span class="ph-more muted">{{ row.when }}</span>
            </span>
          </ng-template>

          <ng-template appTableEmpty>
            @if (rows().length) {
              <p>Ninguna compra coincide con la búsqueda.</p>
              <button type="button" class="btn sm" (click)="query.set('')">Quitar búsqueda</button>
            } @else if (filterCount()) {
              <p>No hay compras con esos filtros.</p>
              <button type="button" class="btn sm" (click)="clearFilters()">Quitar filtros</button>
            } @else {
              <p>
                Todavía no hay compras. Registra con «Nueva compra» lo que te entrega un proveedor:
                sus unidades se suman al stock.
              </p>
            }
          </ng-template>
        </app-data-table>
        @if (visible().length) {
          @if (capped()) {
            <p class="note muted">Se muestran las {{ limit }} compras más recientes.</p>
          }
          <p class="note phone-only muted" aria-live="polite">{{ shownLabel() }}</p>
        }
      </section>

      @if (phone()) {
        <!-- Phone: the purchase is a bottom sheet; it closes with a tap outside or by dragging it down. -->
        @let purchase = selected();
        <app-bottom-sheet
          [state]="sheetOpen() ? 'expanded' : 'closed'"
          (stateChange)="sheetOpen.set($event !== 'closed')"
          [collapsible]="false"
          [label]="purchase ? 'Compra n.º ' + purchase.number : 'Compra'"
        >
          <span sheetHeader class="sheet-title">
            @if (purchase) {
              <span class="sheet-name">Compra n.º {{ purchase.number }}</span>
              <span class="muted">{{ purchase.when }}</span>
            }
          </span>
          @if (purchase) {
            <div class="detail-sheet">
              <ng-container *ngTemplateOutlet="detail; context: { $implicit: purchase }" />
              <div class="sheet-actions">
                <a class="btn primary" [routerLink]="['/gestion/compras', purchase.id]">
                  <app-icon name="pencil" />
                  {{ purchase.status === 'open' ? 'Seguir con la compra' : 'Abrir compra' }}
                </a>
                <button type="button" class="btn danger annul" (click)="annul(purchase)">
                  <app-icon name="trash" />
                  Anular compra
                </button>
              </div>
            </div>
          }
        </app-bottom-sheet>
      } @else {
        <aside class="detail" aria-live="polite" aria-label="Compra seleccionada">
          @if (selected(); as purchase) {
            <!-- The buttons always share the top row with the number: the title gives way. -->
            <header class="detail-head">
              <span class="head-title">
                <h2>
                  Compra n.º {{ purchase.number }}
                  @if (purchase.status === 'open') {
                    <span class="badge warning">Abierta</span>
                  }
                </h2>
                <span class="muted">{{ purchase.longWhen }}</span>
              </span>
              <span class="head-actions">
                <a
                  class="btn sm open-link"
                  [routerLink]="['/gestion/compras', purchase.id]"
                  [attr.title]="
                    purchase.status === 'open' ? 'Seguir con la compra' : 'Editar la compra'
                  "
                >
                  <app-icon name="pencil" />
                  Editar
                </a>
                <button
                  type="button"
                  class="btn sm icon danger annul"
                  aria-label="Anular compra"
                  title="Anular compra"
                  (click)="annul(purchase)"
                >
                  <app-icon name="trash" />
                </button>
              </span>
            </header>
            <ng-container *ngTemplateOutlet="detail; context: { $implicit: purchase }" />
          } @else if (!loading()) {
            <p class="detail-empty muted">Elige una compra de la lista para ver su detalle.</p>
          }
        </aside>
      }
    </div>

    <ng-template #detail let-purchase>
      <div class="detail-body">
        <dl class="facts">
          <div>
            <dt>Proveedor</dt>
            <dd [class.muted]="!purchase.manufacturerName">{{ purchase.provider }}</dd>
          </div>
          @if (purchase.reference) {
            <div>
              <dt>Albarán / factura n.º</dt>
              <dd>{{ purchase.reference }}</dd>
            </div>
          }
          @if (purchase.notes) {
            <div class="wide">
              <dt>Notas</dt>
              <dd>{{ purchase.notes }}</dd>
            </div>
          }
        </dl>
        <ul class="lines">
          @for (line of purchase.lines; track line.productId) {
            <li>
              <span class="line-qty num">{{ line.quantity }} ×</span>
              <span class="line-name">
                {{ line.name }}
                <small class="muted num">
                  @if (line.sku) {
                    {{ line.sku }} ·
                  }
                  {{ money(line.unitCostCents) }} / ud. · IVA {{ line.vatRate }} %
                </small>
              </span>
              <span class="line-total num">{{ money(lineBase(line)) }}</span>
            </li>
          }
        </ul>
      </div>
      <footer class="detail-foot">
        <dl class="sums num">
          <div>
            <dt>Base</dt>
            <dd>{{ money(purchase.baseCents) }}</dd>
          </div>
          <div>
            <dt>IVA</dt>
            <dd>{{ money(purchase.vatCents) }}</dd>
          </div>
        </dl>
        <div class="foot-total">
          <span class="muted num">{{ units(purchase.units) }}</span>
          <span class="total">
            Total <strong class="num">{{ money(purchase.totalCents) }}</strong>
          </span>
        </div>
      </footer>
    </ng-template>

    @defer (when pickerOpen(); prefetch on idle) {
      <app-supplier-picker
        header="Nueva compra: ¿a qué proveedor?"
        confirmLabel="Empezar la compra"
        [open]="pickerOpen()"
        [manufacturers]="manufacturers()"
        [selectedId]="manufacturer()"
        (picked)="start($event)"
        (manufacturerSaved)="onManufacturerSaved($event)"
        (closed)="pickerOpen.set(false)"
      />
    }
    @defer (on idle) {
      <app-confirm-dialog />
    }
  `,
})
export class PurchasesPage {
  protected readonly focusSearch = !prefersNativePickers();

  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);
  private readonly router = inject(Router);
  private readonly confirmation = inject(ConfirmationService);

  /** Query parameter: the manufacturer whose purchases to show. */
  readonly proveedor = input<string>();
  /** Query parameter: present to open the manufacturer picker of a new purchase. */
  readonly nueva = input<string>();

  protected readonly money = formatCents;
  protected readonly count = formatUnits;
  protected readonly units = unitsLabel;
  protected readonly lineBase = lineBaseCents;
  protected readonly limit = PURCHASES_LIMIT;

  protected readonly table = createTable<PurchaseRow>({
    id: 'purchases',
    sort: { id: 'when', direction: 'desc' },
    resizable: true,
    columns: [
      {
        id: 'number',
        label: 'N.º',
        width: 100,
        minWidth: 76,
        hideable: false,
        descFirst: true,
        sort: (row) => row.number,
      },
      {
        id: 'when',
        label: 'Fecha',
        width: 157,
        minWidth: 94,
        descFirst: true,
        // The ones of the same day go by their number.
        sort: (row) => `${row.date} ${row.number}`,
      },
      {
        id: 'provider',
        label: 'Proveedor',
        width: 247,
        minWidth: 120,
        sort: (row) => row.manufacturerName,
      },
      {
        id: 'reference',
        label: 'Albarán',
        width: 130,
        minWidth: 90,
        hidden: true,
        sort: (row) => row.reference,
      },
      {
        id: 'units',
        label: 'Artículos',
        numeric: true,
        width: 105,
        minWidth: 88,
        sort: (row) => row.units,
      },
      {
        id: 'base',
        label: 'Base',
        numeric: true,
        width: 115,
        minWidth: 88,
        hidden: true,
        sort: (row) => row.baseCents,
      },
      {
        id: 'vat',
        label: 'IVA',
        numeric: true,
        width: 105,
        minWidth: 84,
        hidden: true,
        sort: (row) => row.vatCents,
      },
      {
        id: 'total',
        label: 'Total con IVA',
        numeric: true,
        width: 139,
        minWidth: 116,
        sort: (row) => row.totalCents,
      },
    ],
  });

  private readonly purchases = signal<Purchase[]>([]);
  protected readonly manufacturers = signal<Manufacturer[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly query = signal('');
  private readonly today = todayIn(DEFAULT_TIME_ZONE);
  protected readonly range = signal<DateRange>(ALL_DATES);
  /** The manufacturer filter: it starts from the address and follows it when it changes. */
  protected readonly manufacturer = linkedSignal<string | null>(() => this.proveedor() || null);
  protected readonly filterCount = computed(
    () => Number(isRangeActive(this.range())) + Number(this.manufacturer() !== null),
  );
  protected readonly pickerOpen = signal(false);
  /** A new purchase is being created: a second pick waits for it. */
  private starting = false;
  private request: Subscription | undefined;
  /** Purchase picked by hand (or just recorded); until then the first one listed is shown. */
  private readonly pickedId = signal<string | null>(null);

  /** One started and left untouched is being discarded: it is not listed. */
  protected readonly rows = computed(() =>
    toPurchaseRows(this.purchases().filter((purchase) => !isUntouched(purchase))),
  );
  protected readonly visible = computed(() => filterPurchases(this.rows(), this.query()));
  protected readonly capped = computed(() => this.purchases().length >= PURCHASES_LIMIT);

  protected readonly selected = computed<PurchaseRow | undefined>(() => {
    const visible = this.visible();
    return visible.find((row) => row.id === this.pickedId()) ?? this.table.first(visible);
  });

  protected readonly shownLabel = computed(() => {
    if (this.loading() && !this.rows().length) return '';
    const visible = this.visible();
    const noun = visible.length === 1 ? 'compra' : 'compras';
    return `${visible.length} ${noun} · ${formatCents(purchasesTotal(visible))}`;
  });

  /** Follows the window, so the sheet is dropped when it grows past a phone. */
  protected readonly phone = injectIsPhone();
  /** Phone only: the chosen purchase rises from the bottom edge as a sheet. */
  protected readonly sheetOpen = injectDetailSheet(this.phone, this.pickedId, this.visible);

  constructor() {
    this.loadManufacturers();
    // The server filters by date and manufacturer: any change of either asks again.
    effect(() => {
      const range = this.range();
      const manufacturer = this.manufacturer();
      untracked(() => this.load(range, manufacturer));
    });
    // "Nueva compra" from elsewhere arrives as ?nueva=1: open the picker once and clean the address.
    effect(() => {
      if (this.nueva() === undefined) return;
      untracked(() => {
        this.openCreate();
        void this.router.navigate([], {
          queryParams: { nueva: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      });
    });
  }

  private loadManufacturers(): void {
    this.api.manufacturers().subscribe({
      next: (manufacturers) => this.manufacturers.set(manufacturers),
      error: (error: unknown) => this.error.set(apiErrorMessage(error)),
    });
  }

  /** The newest-200 cap applies inside the chosen days and manufacturer. */
  private load({ from, to }: DateRange, manufacturer: string | null): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.request = this.api
      .purchases({
        limit: PURCHASES_LIMIT,
        ...(from && { from }),
        ...(to && { to }),
        ...(manufacturer && { manufacturer }),
      })
      .subscribe({
        next: (purchases) => {
          this.purchases.set(purchases);
          this.error.set('');
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.error.set(apiErrorMessage(error));
          this.loading.set(false);
        },
      });
  }

  /** Escape closes the sheet of a phone. */
  protected onEscape(): void {
    if (!this.pickerOpen()) this.sheetOpen.set(false);
  }

  protected clearFilters(): void {
    this.query.set('');
    this.manufacturer.set(null);
    this.range.set(ALL_DATES);
  }

  protected select(row: PurchaseRow): void {
    this.pickedId.set(row.id);
    if (this.phone()) this.sheetOpen.set(true);
  }

  protected openCreate(): void {
    if (this.pickerOpen()) return;
    this.sheetOpen.set(false);
    this.pickerOpen.set(true);
  }

  /** The purchase is created open, dated today, and filled on its own screen. */
  protected start(manufacturerId: string | null): void {
    if (this.starting) return;
    this.starting = true;
    this.api.createPurchase({ manufacturerId, date: this.today }).subscribe({
      next: (purchase) => {
        this.starting = false;
        this.pickerOpen.set(false);
        void this.router.navigate(['/gestion/compras', purchase.id]);
      },
      error: (error: unknown) => {
        this.starting = false;
        this.pickerOpen.set(false);
        this.error.set(apiErrorMessage(error));
      },
    });
  }

  protected onManufacturerSaved(manufacturer: Manufacturer): void {
    this.manufacturers.update((manufacturers) => withManufacturer(manufacturers, manufacturer));
  }

  protected annul(purchase: PurchaseRow): void {
    this.confirmation.confirm(
      dangerQuestion({
        header: 'Anular compra',
        message: annulMessage(purchase),
        acceptLabel: 'Anular',
        accept: () =>
          this.api.deletePurchase(purchase.id).subscribe({
            next: () => {
              this.purchases.update((purchases) =>
                purchases.filter(({ id }) => id !== purchase.id),
              );
              if (this.pickedId() === purchase.id) this.pickedId.set(null);
              this.sheetOpen.set(false);
              this.error.set('');
              this.notices.done('Compra anulada.');
            },
            // Units already sold cannot leave the stock: the server says so.
            error: (error: unknown) => {
              this.sheetOpen.set(false);
              this.error.set(apiErrorMessage(error));
            },
          }),
      }),
    );
  }
}
