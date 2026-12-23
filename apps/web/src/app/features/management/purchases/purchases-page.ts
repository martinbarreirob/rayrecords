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
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { SelectModule } from 'primeng/select';
import type { Subscription } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { formatCents, formatUnits } from '../../../core/format';
import { AddButton } from '../../../core/ui/add-button';
import { BottomSheet } from '../../../core/ui/bottom-sheet';
import { DateField } from '../../../core/ui/date-field';
import { FitViewport } from '../../../core/ui/fit-viewport';
import { Icon } from '../../../core/ui/icon';
import { PageHeader } from '../../../core/ui/page-header';
import { injectIsPhone } from '../../../core/ui/viewport';
import { NoticeService } from '../../../core/ui/notice.service';
import {
  ALL_DATES,
  RANGE_PRESETS,
  isRangeActive,
  orderedRange,
  presetOf,
  presetRange,
  unitsLabel,
  type DateRange,
  type RangePreset,
} from '../tickets/tickets-logic';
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
    DateField,
    FitViewport,
    SelectModule,
    ConfirmDialogModule,
    RouterLink,
    SupplierPicker,
  ],
  providers: [ConfirmationService],
  host: {
    class: 'page',
    '[class.sheet-open]': 'sheetOpen()',
    '(document:keydown.escape)': 'onEscape()',
    '(document:click)': 'onDocumentClick($event)',
  },
  styleUrl: './purchases-page.scss',
  template: `
    <app-page-header title="Compras" eyebrow="Gestión" [hideEyebrowOnMobile]="true">
      <app-add-button label="Nueva compra" (pressed)="openCreate()" />
    </app-page-header>

    @if (error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }

    <div class="toolbar">
      <label class="search">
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
      <button
        type="button"
        class="btn filters-toggle"
        aria-controls="purchases-filters"
        [attr.aria-expanded]="filtersOpen()"
        [attr.aria-label]="filtersLabel()"
        (click)="filtersOpen.set(!filtersOpen())"
      >
        <app-icon name="adjustments-horizontal" />
        <span class="label">Filtros</span>
        @if (filterCount(); as count) {
          <span class="badge accent">{{ count }}</span>
        }
        <app-icon class="caret" [name]="!filtersOpen() ? 'chevron-down' : 'chevron-up'" />
      </button>
      @if (filterCount() || query()) {
        <button type="button" class="btn ghost clear-toolbar" (click)="clearFilters()">
          Quitar filtros
        </button>
      }
      <span class="spacer"></span>
      <span class="shown desk-only muted" aria-live="polite">{{ shownLabel() }}</span>
    </div>

    <section
      id="purchases-filters"
      class="filters"
      aria-label="Filtros de compras"
      [hidden]="!filtersOpen()"
    >
      <div class="field provider">
        <span id="purchases-filter-provider">Proveedor</span>
        <p-select
          [options]="manufacturers()"
          optionLabel="name"
          optionValue="id"
          [ngModel]="manufacturer()"
          (ngModelChange)="setManufacturer($event ?? null)"
          [ngModelOptions]="{ standalone: true }"
          placeholder="Todos los proveedores"
          [showClear]="true"
          [filter]="manufacturers().length > 8"
          filterBy="name"
          filterPlaceholder="Buscar proveedor"
          emptyMessage="Todavía no hay proveedores"
          ariaLabelledBy="purchases-filter-provider"
          appendTo="body"
          styleClass="w-full"
        />
      </div>
      <div class="field presets">
        <span id="purchases-filter-date">Fecha</span>
        <div class="segmented" role="group" aria-labelledby="purchases-filter-date">
          @for (preset of presets; track preset.id) {
            <button
              type="button"
              [attr.aria-pressed]="activePreset() === preset.id"
              (click)="pickPreset(preset.id)"
            >
              {{ preset.label }}
            </button>
          }
        </div>
      </div>
      <div class="field date">
        <label for="purchases-from">Desde</label>
        <app-date-field
          inputId="purchases-from"
          [value]="range().from"
          [max]="today"
          (valueChange)="setRange({ from: $event, to: range().to })"
        />
      </div>
      <div class="field date">
        <label for="purchases-to">Hasta</label>
        <app-date-field
          inputId="purchases-to"
          [value]="range().to"
          [max]="today"
          (valueChange)="setRange({ from: range().from, to: $event })"
        />
      </div>
      @if (filterCount() || query()) {
        <button type="button" class="btn ghost clear-panel" (click)="clearFilters()">
          Quitar filtros
        </button>
      }
    </section>

    <div class="layout" appFitViewport>
      <section class="list" aria-label="Lista de compras" [attr.aria-busy]="loading()">
        @if (loading() && !rows().length) {
          <p class="sr-only" role="status">Cargando compras…</p>
          <ul class="ghosts skel-in" aria-hidden="true">
            @for (width of ghostRows; track $index) {
              <li><span class="skeleton line" [style.width.%]="width"></span></li>
            }
          </ul>
        } @else if (visible().length) {
          <div class="table-scroll sticky-head">
            <table class="table">
              <thead>
                <tr>
                  <th scope="col">N.º</th>
                  <th scope="col">Fecha</th>
                  <th scope="col">Proveedor</th>
                  <th scope="col" class="num c-units">Artículos</th>
                  <th scope="col" class="num">Total con IVA</th>
                </tr>
              </thead>
              <tbody>
                @for (row of visible(); track row.id) {
                  <tr [class.selected]="row.id === selected()?.id" (click)="select(row)">
                    <td>
                      <button
                        type="button"
                        class="row-key"
                        [attr.aria-pressed]="row.id === selected()?.id"
                        [attr.aria-label]="'Ver la compra número ' + row.number"
                        (click)="select(row); $event.stopPropagation()"
                      >
                        #{{ row.number }}
                      </button>
                      @if (row.status === 'open') {
                        <span class="badge warning">Abierta</span>
                      }
                    </td>
                    <td class="c-when">{{ row.when }}</td>
                    <td class="c-provider" [class.muted]="!row.manufacturerName">
                      {{ row.provider }}
                    </td>
                    <td class="num c-units">{{ count(row.units) }}</td>
                    <td class="num c-total">{{ money(row.totalCents) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (capped()) {
            <p class="capped muted">Se muestran las {{ limit }} compras más recientes.</p>
          }
          <p class="summary muted" aria-live="polite">{{ shownLabel() }}</p>
        } @else if (!rows().length && filterCount()) {
          <p class="empty">
            No hay compras con esos filtros.
            <button type="button" class="btn sm" (click)="clearFilters()">Quitar filtros</button>
          </p>
        } @else if (!rows().length) {
          <p class="empty">
            Todavía no hay compras. Registra con «Nueva compra» lo que te entrega un proveedor: sus
            unidades se suman al stock.
          </p>
        } @else {
          <p class="empty">
            Ninguna compra coincide con la búsqueda.
            <button type="button" class="btn sm" (click)="query.set('')">Quitar búsqueda</button>
          </p>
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
                <ng-container
                  *ngTemplateOutlet="openLink; context: { $implicit: purchase, css: 'btn primary' }"
                />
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
                <h2>Compra n.º {{ purchase.number }}</h2>
                @if (purchase.status === 'open') {
                  <span class="badge warning">Abierta</span>
                }
                <span class="muted head-date">{{ purchase.longWhen }}</span>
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

    <!-- The way into a purchase: to go on with it while open, or to look at it once closed. -->
    <ng-template #openLink let-purchase let-css="css">
      <a [class]="css" [routerLink]="['/gestion/compras', purchase.id]">
        <app-icon name="pencil" />
        {{ purchase.status === 'open' ? 'Seguir con la compra' : 'Abrir compra' }}
      </a>
    </ng-template>

    <ng-template #detail let-purchase>
      <dl class="meta">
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
          <div class="meta-notes">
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
      <footer class="detail-foot">
        <span class="muted units">{{ units(purchase.units) }}</span>
        <dl class="totals">
          <div>
            <dt>Base</dt>
            <dd class="num">{{ money(purchase.baseCents) }}</dd>
          </div>
          <div>
            <dt>IVA</dt>
            <dd class="num">{{ money(purchase.vatCents) }}</dd>
          </div>
          <div class="grand">
            <dt>Total</dt>
            <dd class="num">{{ money(purchase.totalCents) }}</dd>
          </div>
        </dl>
      </footer>
    </ng-template>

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
    <p-confirmdialog />
  `,
})
export class PurchasesPage {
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
  protected readonly ghostRows = [92, 84, 96, 78, 88, 82];

  private readonly purchases = signal<Purchase[]>([]);
  protected readonly manufacturers = signal<Manufacturer[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly query = signal('');
  protected readonly presets = RANGE_PRESETS;
  protected readonly today = todayIn(DEFAULT_TIME_ZONE);
  protected readonly range = signal<DateRange>(ALL_DATES);
  /** The manufacturer filter: it starts from the address and follows it when it changes. */
  protected readonly manufacturer = linkedSignal<string | null>(() => this.proveedor() || null);
  protected readonly activePreset = computed(() => presetOf(this.range(), this.today));
  protected readonly filterCount = computed(
    () => Number(isRangeActive(this.range())) + Number(this.manufacturer() !== null),
  );
  protected readonly filtersLabel = computed(() => {
    const count = this.filterCount();
    if (count === 0) return 'Filtros';
    return count === 1 ? 'Filtros (1 activo)' : `Filtros (${count} activos)`;
  });
  protected readonly filtersOpen = signal(false);
  protected readonly pickerOpen = signal(false);
  /** A new purchase is being created: a second pick waits for it. */
  private starting = false;
  private request: Subscription | undefined;
  /** Purchase picked by hand (or just recorded); until then the newest one is shown. */
  private readonly pickedId = signal<string | null>(null);

  /** One started and left untouched is being discarded: it is not listed. */
  protected readonly rows = computed(() =>
    toPurchaseRows(this.purchases().filter((purchase) => !isUntouched(purchase))),
  );
  protected readonly visible = computed(() => filterPurchases(this.rows(), this.query()));
  protected readonly capped = computed(() => this.purchases().length >= PURCHASES_LIMIT);

  protected readonly selected = computed<PurchaseRow | undefined>(() => {
    const visible = this.visible();
    return visible.find((row) => row.id === this.pickedId()) ?? visible[0];
  });

  protected readonly shownLabel = computed(() => {
    if (this.loading() && !this.rows().length) return '';
    const visible = this.visible();
    const noun = visible.length === 1 ? 'compra' : 'compras';
    return `${visible.length} ${noun} · ${formatCents(purchasesTotal(visible))}`;
  });

  /** Phone only: the chosen purchase rises from the bottom edge as a sheet. */
  protected readonly sheetOpen = signal(false);
  /** Follows the window, so the sheet is dropped when it grows past a phone. */
  protected readonly phone = injectIsPhone();

  constructor() {
    this.loadManufacturers();
    // The server filters by date and manufacturer: any change of either asks again.
    effect(() => {
      const range = this.range();
      const manufacturer = this.manufacturer();
      untracked(() => this.load(range, manufacturer));
    });
    // Leaving the phone layout drops the sheet.
    effect(() => {
      if (!this.phone()) untracked(() => this.sheetOpen.set(false));
    });
    // The sheet shows the purchase that was picked: if that one leaves the list, it closes.
    effect(() => {
      const picked = this.pickedId();
      if (!picked || !this.sheetOpen()) return;
      if (!this.visible().some((row) => row.id === picked))
        untracked(() => this.sheetOpen.set(false));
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
  private load(range: DateRange = this.range(), manufacturer = this.manufacturer()): void {
    const { from, to } = range;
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

  /** On a phone the panel folds with Escape or a tap outside it (its overlays live outside the host). */
  protected onEscape(): void {
    if (this.pickerOpen()) return;
    if (this.sheetOpen()) this.sheetOpen.set(false);
    else if (this.phone()) this.filtersOpen.set(false);
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (!this.filtersOpen() || !this.phone()) return;
    const target = event.target as Element | null;
    if (!target?.isConnected) return;
    if (
      target.closest(
        '.toolbar, .filters, .rr-date-panel, .p-datepicker, .p-select-overlay, .p-overlay',
      )
    )
      return;
    this.filtersOpen.set(false);
  }

  protected setRange(range: DateRange): void {
    const next = orderedRange(range);
    const current = this.range();
    if (next.from === current.from && next.to === current.to) return;
    this.range.set(next);
  }

  protected pickPreset(preset: RangePreset): void {
    this.setRange(presetRange(preset, this.today));
  }

  protected setManufacturer(id: string | null): void {
    this.manufacturer.set(id);
  }

  protected clearFilters(): void {
    this.query.set('');
    this.manufacturer.set(null);
    this.setRange(ALL_DATES);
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
    this.confirmation.confirm({
      header: 'Anular compra',
      message: annulMessage(purchase),
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Anular',
      rejectLabel: 'Cancelar',
      rejectButtonProps: { severity: 'secondary', outlined: true },
      accept: () =>
        this.api.deletePurchase(purchase.id).subscribe({
          next: () => {
            this.purchases.update((purchases) => purchases.filter(({ id }) => id !== purchase.id));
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
    });
  }
}
