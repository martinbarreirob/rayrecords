import {
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import {
  DEFAULT_TIME_ZONE,
  purchaseTotals,
  todayIn,
  type Manufacturer,
  type Product,
  type Purchase,
  type PurchaseLine,
  type UpdatePurchase,
} from '@rayrecords/shared';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialog } from '../../../core/ui/confirm-dialog';
import { firstValueFrom, type Observable } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { formatCents, formatUnits } from '../../../core/format';
import { readStored, writeStored } from '../../../core/storage';
import { DateField } from '../../../core/ui/date-field';
import { Dropdown } from '../../../core/ui/dropdown';
import { Icon } from '../../../core/ui/icon';
import { NumericInput } from '../../../core/ui/numeric-input';
import { PageHeader } from '../../../core/ui/page-header';
import { prefersNativePickers } from '../../../core/ui/native-pickers';
import { moveSelection } from '../../../core/palette/palette-logic';
import { NoticeService } from '../../../core/ui/notice.service';
import {
  NO_MANUFACTURER,
  movePurchase,
  purchasesLabel,
  withManufacturer,
} from '../manufacturers/manufacturers-logic';
import { SupplierAvatar } from '../manufacturers/supplier-avatar';
import {
  OPTIONAL_COLUMNS,
  PURCHASE_COLUMNS_KEY,
  annulMessage,
  cellText,
  isUntouched,
  lineBaseCents,
  lineRetailCents,
  lineTotalCents,
  newProductName,
  parseColumns,
  pickerProducts,
  productCellText,
  purchaseUnits,
  readCell,
  readProductCell,
  toggleColumn,
  type LineCell,
  type OptionalColumn,
  type ProductCell,
} from './purchases-logic';
import { SupplierPicker } from './supplier-picker';
import { dangerQuestion } from '../../../core/ui/confirmations';

/** One entry of the product search: a product of the stock, or a new one with the text typed. */
type Suggestion = { kind: 'product'; product: Product } | { kind: 'create'; name: string };

/**
 * One purchase, filled product by product. The manufacturer card sits on the left with the day,
 * the delivery note and the totals; the table on the right takes each product as it is typed and
 * saves every change at once, so the units are in the stock while the delivery is still being
 * checked. Closing it fixes its lines; it can be reopened.
 */
@Component({
  selector: 'app-purchase-page',
  imports: [
    PageHeader,
    Icon,
    DateField,
    Dropdown,
    NumericInput,
    ConfirmDialog,
    SupplierAvatar,
    SupplierPicker,
  ],
  providers: [ConfirmationService],
  host: { class: 'page' },
  styleUrl: './purchase-page.scss',
  template: `
    <app-page-header
      [title]="purchase() ? 'Compra n.º ' + purchase()!.number : 'Compra'"
      [eyebrow]="stateLabel()"
      crumb="Compras"
      crumbLink="/gestion/compras"
    />

    @if (error(); as message) {
      <p class="alert page-alert" role="alert">{{ message }}</p>
    }

    @if (purchase(); as p) {
      <div class="layout">
        <aside class="card supplier-card" aria-label="Proveedor y datos de la compra">
          <section class="supplier">
            @if (manufacturer(); as m) {
              <app-supplier-avatar [name]="m.name" [color]="m.color" [textColor]="m.textColor" />
              <div class="who">
                <span class="name truncate">{{ m.name }}</span>
                <span class="muted small">{{ purchases(m.purchaseCount) }}</span>
              </div>
            } @else {
              <app-supplier-avatar [name]="null" />
              <div class="who">
                <span class="name muted">{{ p.manufacturerName || noProvider }}</span>
              </div>
            }
            <button
              type="button"
              class="btn icon sm edit-supplier"
              aria-label="Cambiar o editar el proveedor"
              title="Cambiar o editar el proveedor"
              (click)="pickerOpen.set(true)"
            >
              <app-icon name="pencil" />
            </button>
          </section>

          <section class="meta">
            <div class="pair field-rows">
              <div class="field">
                <label for="purchase-date">Fecha de compra</label>
                <app-date-field
                  inputId="purchase-date"
                  [value]="p.date"
                  [max]="today"
                  (valueChange)="setDate($event)"
                />
              </div>
              <label class="field">
                <span>N.º de albarán</span>
                <input
                  #reference
                  class="input"
                  type="text"
                  autocomplete="off"
                  maxlength="60"
                  placeholder="Opcional"
                  [value]="p.reference ?? ''"
                  (change)="setText('reference', reference)"
                  (keydown.enter)="reference.blur()"
                />
              </label>
            </div>
            <label class="field">
              <span>Notas</span>
              <input
                #notes
                class="input"
                type="text"
                autocomplete="off"
                maxlength="500"
                placeholder="Opcional"
                [value]="p.notes ?? ''"
                (change)="setText('notes', notes)"
                (keydown.enter)="notes.blur()"
              />
            </label>
          </section>

          <section class="totals" aria-live="polite">
            <dl class="sum-list">
              <div>
                <dt>Base</dt>
                <dd class="num">{{ money(totals().baseCents) }}</dd>
              </div>
              @for (row of totals().byRate; track row.rate) {
                <div>
                  <dt>
                    IVA {{ row.rate }} %
                    <small>sobre {{ money(row.baseCents) }}</small>
                  </dt>
                  <dd class="num">{{ money(row.vatCents) }}</dd>
                </div>
              }
              <div class="sum">
                <dt>Total</dt>
                <dd class="num">{{ money(totals().totalCents) }}</dd>
              </div>
            </dl>
            @if (units(); as count) {
              <p class="muted small">
                {{ count === 1 ? '1 unidad sumada' : count + ' unidades sumadas' }} al stock
              </p>
            }
            <div class="actions">
              @if (open()) {
                <button type="button" class="btn primary" (click)="setStatus('closed')">
                  <app-icon name="check" />
                  Cerrar compra
                </button>
              } @else {
                <button type="button" class="btn" (click)="setStatus('open')">
                  <app-icon name="lock-open" />
                  Reabrir compra
                </button>
              }
              <button type="button" class="btn danger" (click)="annul()">Anular compra</button>
            </div>
          </section>
        </aside>

        <section class="lines" aria-label="Productos de la compra">
          <div class="lines-bar">
            @if (!open()) {
              <p class="closed-note muted small">
                <app-icon name="lock" />
                Compra cerrada: reábrela para cambiar sus productos.
              </p>
            }
            <app-dropdown
              class="columns-menu"
              buttonClass="btn"
              align="end"
              label="Elegir las columnas de la tabla"
            >
              <app-icon trigger name="adjustments-horizontal" />
              <span trigger>Columnas</span>
              <div panel class="dd-menu" role="group" aria-label="Columnas opcionales">
                @for (column of optionalColumns; track column.id) {
                  <label class="dd-opt column-opt">
                    <input
                      type="checkbox"
                      [checked]="shown(column.id)"
                      (change)="toggleColumn(column.id)"
                    />
                    {{ column.label }}
                  </label>
                }
              </div>
            </app-dropdown>
          </div>
          <div>
            <div class="table-wrap">
              <table class="table grid" [class.many]="columns() > 6">
                <thead>
                  <tr>
                    <th scope="col" class="c-name">Producto</th>
                    <th scope="col" class="num">Cantidad</th>
                    <th scope="col" class="num" title="Precio por unidad, sin IVA">Precio ud.</th>
                    <th scope="col" class="num" title="IVA de la compra">IVA</th>
                    <th scope="col" class="num" title="Precio de venta al público, IVA incluido">
                      PVP
                    </th>
                    @if (shown('saleVat')) {
                      <th scope="col" class="num">IVA venta</th>
                    }
                    @if (shown('base')) {
                      <th scope="col" class="num">Total sin IVA</th>
                    }
                    @if (shown('total')) {
                      <th scope="col" class="num">Total con IVA</th>
                    }
                    @if (shown('retail')) {
                      <th scope="col" class="num">Total PVP</th>
                    }
                    @if (open()) {
                      <th scope="col" class="c-actions"><span class="sr-only">Quitar</span></th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (line of p.lines; track line.productId) {
                    @let product = productOf(line);
                    <tr>
                      <td class="c-name">
                        <span class="name">{{ line.name }}</span>
                        @if (isNew(line)) {
                          <span class="badge accent">Nuevo</span>
                        }
                        @if (line.sku) {
                          <span class="sku muted">{{ line.sku }}</span>
                        }
                      </td>
                      @for (cell of cells; track cell) {
                        <td class="num" [attr.data-label]="shortLabels[cell]">
                          @if (open()) {
                            <input
                              #field
                              class="cell"
                              type="text"
                              autocomplete="off"
                              [id]="cellId(line.productId, cell)"
                              [appNumeric]="cell === 'cost' ? 'decimal' : 'integer'"
                              [attr.inputmode]="cell === 'cost' ? 'decimal' : 'numeric'"
                              [attr.aria-label]="cellLabels[cell] + ' de ' + line.name"
                              [value]="text(line, cell)"
                              (focus)="field.select()"
                              (change)="commit(line, cell, field)"
                              (keydown.enter)="next($event, line, cell)"
                              (keydown.escape)="revert(field, text(line, cell))"
                            />
                          } @else {
                            {{ text(line, cell) }}
                          }
                        </td>
                      }
                      @for (cell of productCells(); track cell) {
                        <td class="num" [attr.data-label]="shortLabels[cell]">
                          @if (!product) {
                            <span class="muted">—</span>
                          } @else if (open()) {
                            <input
                              #field
                              class="cell"
                              type="text"
                              autocomplete="off"
                              [id]="cellId(line.productId, cell)"
                              [appNumeric]="cell === 'price' ? 'decimal' : 'integer'"
                              [attr.inputmode]="cell === 'price' ? 'decimal' : 'numeric'"
                              [attr.aria-label]="cellLabels[cell] + ' de ' + line.name"
                              [value]="productText(product, cell)"
                              (focus)="field.select()"
                              (change)="commitProduct(product, cell, field)"
                              (keydown.enter)="next($event, line, cell)"
                              (keydown.escape)="revert(field, productText(product, cell))"
                            />
                          } @else {
                            {{ productText(product, cell) }}
                          }
                        </td>
                      }
                      @if (shown('base')) {
                        <td class="num total" data-label="Total sin IVA">
                          {{ money(lineBase(line)) }}
                        </td>
                      }
                      @if (shown('total')) {
                        <td class="num total" data-label="Total con IVA">
                          {{ money(lineTotal(line)) }}
                        </td>
                      }
                      @if (shown('retail')) {
                        <td class="num total" data-label="Total PVP">
                          @if (product) {
                            {{ money(lineRetail(line, product)) }}
                          } @else {
                            <span class="muted">—</span>
                          }
                        </td>
                      }
                      @if (open()) {
                        <td class="c-actions">
                          <button
                            type="button"
                            class="btn ghost icon remove"
                            [attr.aria-label]="'Quitar ' + line.name + ' de la compra'"
                            (click)="remove(line)"
                          >
                            <app-icon name="trash" />
                          </button>
                        </td>
                      }
                    </tr>
                  } @empty {
                    <tr class="empty-row">
                      <td [attr.colspan]="columns()" class="muted">
                        Todavía no hay productos en esta compra.
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            @if (open() && draft(); as d) {
              <!-- A product that is not in the stock yet: its name and, if known, its reference. -->
              <form
                class="add new-product"
                aria-label="Producto nuevo"
                (submit)="$event.preventDefault(); createDraft(newName, newSku)"
              >
                <input
                  #newName
                  id="purchase-new-name"
                  class="input new-name"
                  type="text"
                  autocomplete="off"
                  maxlength="120"
                  aria-label="Nombre del producto nuevo"
                  [value]="d.name"
                  (keydown.escape)="cancelDraft()"
                />
                <input
                  #newSku
                  id="purchase-new-sku"
                  class="input new-sku"
                  type="text"
                  autocomplete="off"
                  maxlength="40"
                  placeholder="Referencia (opcional)"
                  aria-label="Referencia del producto nuevo"
                  (keydown.escape)="cancelDraft()"
                />
                <button type="submit" class="btn primary">Crear nuevo</button>
                <button
                  type="button"
                  class="btn ghost icon"
                  aria-label="Cancelar el producto nuevo"
                  title="Cancelar"
                  (click)="cancelDraft()"
                >
                  <app-icon name="x" />
                </button>
              </form>
            } @else if (open()) {
              <div class="add">
                <label class="sr-only" for="purchase-add">Añadir producto</label>
                <input
                  id="purchase-add"
                  class="input add-input"
                  type="text"
                  autocomplete="off"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-controls="purchase-suggestions"
                  [attr.aria-expanded]="suggestionsOpen()"
                  [attr.aria-activedescendant]="
                    suggestionsOpen() ? 'purchase-suggestion-' + active() : null
                  "
                  placeholder="Añadir producto: escribe su nombre o referencia"
                  [value]="query()"
                  (input)="onQuery($event)"
                  (focus)="startSearch()"
                  (blur)="searching.set(false)"
                  (keydown)="onAddKey($event)"
                />
                <!-- Drawn inside the field like its placeholder; a press on it reaches the field. -->
                <app-icon class="add-icon" name="plus" />
                @if (suggestionsOpen()) {
                  <ul id="purchase-suggestions" class="suggestions" role="listbox">
                    @for (item of suggestions(); track $index) {
                      <li
                        role="option"
                        [id]="'purchase-suggestion-' + $index"
                        [attr.aria-selected]="$index === active()"
                        [class.active]="$index === active()"
                        (mousedown)="$event.preventDefault()"
                        (click)="choose(item)"
                      >
                        @if (item.kind === 'product') {
                          <span class="s-name">
                            {{ item.product.name }}
                            @if (item.product.sku) {
                              <small class="muted">{{ item.product.sku }}</small>
                            }
                          </span>
                          <span class="muted small">
                            {{
                              item.product.noStock
                                ? 'No lleva stock'
                                : 'Stock ' + count(item.product.quantity)
                            }}
                          </span>
                        } @else {
                          <app-icon name="plus" />
                          <span class="s-name">Crear el producto «{{ item.name }}»</span>
                        }
                      </li>
                    }
                  </ul>
                }
              </div>
            }
          </div>
          @if (open()) {
            <p class="hint muted small">
              Escribe en las celdas: cada cambio se guarda y corrige el stock al salir de ella.
              Intro baja a la fila siguiente y Esc deshace lo escrito.
            </p>
          }
        </section>
      </div>
    } @else if (loading()) {
      <p class="muted" role="status">Cargando la compra…</p>
    }

    @defer (when pickerOpen(); prefetch on idle) {
      <app-supplier-picker
        [open]="pickerOpen()"
        [manufacturers]="manufacturers()"
        [selectedId]="purchase()?.manufacturerId ?? null"
        (picked)="setManufacturer($event)"
        (manufacturerSaved)="onManufacturerSaved($event)"
        (closed)="pickerOpen.set(false)"
      />
    }
    @defer (on idle) {
      <app-confirm-dialog />
    }
  `,
})
export class PurchasePage {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);
  private readonly router = inject(Router);
  private readonly confirmation = inject(ConfirmationService);
  private readonly injector = inject(Injector);

  /** Route parameter: the purchase shown. */
  readonly id = input.required<string>();

  protected readonly money = formatCents;
  protected readonly count = formatUnits;
  protected readonly purchases = purchasesLabel;
  protected readonly lineBase = lineBaseCents;
  protected readonly lineTotal = lineTotalCents;
  protected readonly lineRetail = lineRetailCents;
  protected readonly text = cellText;
  protected readonly productText = productCellText;
  protected readonly noProvider = NO_MANUFACTURER;
  protected readonly today = todayIn(DEFAULT_TIME_ZONE);
  protected readonly cells: readonly LineCell[] = ['quantity', 'cost', 'vat'];
  protected readonly cellLabels: Record<LineCell | ProductCell, string> = {
    quantity: 'Cantidad',
    cost: 'Precio por unidad sin IVA',
    vat: 'IVA de compra',
    price: 'PVP',
    saleVat: 'IVA de venta',
  };
  /** The same, as short as the heading of its column. */
  protected readonly shortLabels: Record<LineCell | ProductCell, string> = {
    quantity: 'Cantidad',
    cost: 'Precio ud.',
    vat: 'IVA',
    price: 'PVP',
    saleVat: 'IVA venta',
  };
  protected readonly optionalColumns = OPTIONAL_COLUMNS;
  /** The optional columns shown, as this browser remembers them. */
  private readonly extraColumns = signal<OptionalColumn[]>(
    parseColumns(readStored(PURCHASE_COLUMNS_KEY)),
  );
  /** The product's own figures edited from the table: the PVP always, its sale VAT if asked for. */
  protected readonly productCells = computed<ProductCell[]>(() =>
    this.shown('saleVat') ? ['price', 'saleVat'] : ['price'],
  );

  protected readonly purchase = signal<Purchase | null>(null);
  protected readonly manufacturers = signal<Manufacturer[]>([]);
  /** The stock the search offers; `null` until it has been read once. */
  private readonly products = signal<Product[] | null>(null);
  /** Products created from this purchase while it is on screen. */
  private readonly created = signal<ReadonlySet<string>>(new Set());
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly saving = signal(0);
  protected readonly pickerOpen = signal(false);

  protected readonly query = signal('');
  protected readonly searching = signal(false);
  protected readonly active = signal(0);
  /** A new product being named before it is created: the name typed in the search, to finish. */
  protected readonly draft = signal<{ name: string } | null>(null);
  private creating = false;
  /**
   * The VAT rate a product added next is bought at: the one of the last line added or changed.
   * `null` until there is one, and then the server picks it from the last purchase.
   */
  private lastVat: number | null = null;

  protected readonly open = computed(() => this.purchase()?.status === 'open');
  /** Name and reference, the line's cells, the product's, the totals shown and the remove button. */
  protected readonly columns = computed(
    () =>
      1 +
      this.cells.length +
      this.productCells().length +
      this.extraColumns().filter((column) => column !== 'saleVat').length +
      (this.open() ? 1 : 0),
  );
  protected readonly manufacturer = computed(() => {
    const id = this.purchase()?.manufacturerId;
    return id ? this.manufacturers().find((m) => m.id === id) : undefined;
  });
  private readonly lines = computed(() => this.purchase()?.lines ?? []);
  protected readonly totals = computed(() => purchaseTotals(this.lines()));
  protected readonly units = computed(() => purchaseUnits({ lines: this.lines() }));
  protected readonly stateLabel = computed(() => {
    if (!this.purchase()) return '';
    if (!this.open()) return 'Cerrada';
    return this.saving() > 0 ? 'Abierta · guardando…' : 'Abierta · guardada';
  });

  /** The products of the stock that are not on the purchase yet. */
  private readonly available = computed(() => {
    const onPurchase = new Set(this.lines().map((line) => line.productId));
    return (this.products() ?? []).filter(({ id }) => !onPurchase.has(id));
  });
  private readonly manufacturerId = computed(() => this.purchase()?.manufacturerId ?? null);
  /** The stock by id, for the figures of each line's product. */
  private readonly productById = computed(
    () => new Map((this.products() ?? []).map((product) => [product.id, product])),
  );

  protected readonly suggestions = computed<Suggestion[]>(() => {
    const products = this.products();
    // Until the stock is read, a name cannot be told new: nothing is offered yet.
    if (!products) return [];
    const query = this.query();
    const found: Suggestion[] = pickerProducts(this.available(), query, this.manufacturerId()).map(
      (product) => ({ kind: 'product', product }),
    );
    const name = newProductName(products, query);
    return name ? [...found, { kind: 'create', name }] : found;
  });
  protected readonly suggestionsOpen = computed(
    () => this.searching() && this.suggestions().length > 0,
  );

  /** Changes go out one after another, so none overwrites the line another one is changing. */
  private queue: Promise<unknown> = Promise.resolve();
  /**
   * The stock the search offers is read when the search is first used, and again after the lines
   * changed it (units, costs, a product created), so it never shows figures of before.
   */
  private productsStale = true;
  /** Set once the purchase is annulled from here, so leaving does not try to discard it too. */
  private annulled = false;

  constructor() {
    // A purchase started and left untouched is not kept, once the changes on their way are in.
    inject(DestroyRef).onDestroy(() => {
      void this.queue.then(() => {
        const purchase = this.purchase();
        if (!purchase || this.annulled || !isUntouched(purchase)) return;
        this.api.deletePurchase(purchase.id).subscribe({ error: () => undefined });
      });
    });
    effect(() => {
      const id = this.id();
      untracked(() => this.load(id));
    });
    // The table shows each product's PVP, so the stock is read from the start.
    this.refreshProducts();
    this.api.manufacturers().subscribe({
      next: (manufacturers) => this.manufacturers.set(manufacturers),
      error: (error: unknown) => this.error.set(apiErrorMessage(error)),
    });
  }

  private load(id: string): void {
    this.loading.set(true);
    this.api.purchase(id).subscribe({
      next: (purchase) => {
        this.purchase.set(purchase);
        this.lastVat = purchase.lines.at(-1)?.vatRate ?? null;
        this.loading.set(false);
        // An open purchase with nothing on it yet is waiting for its first product.
        if (purchase.status === 'open' && !purchase.lines.length && !prefersNativePickers()) {
          afterNextRender(() => document.getElementById('purchase-add')?.focus(), {
            injector: this.injector,
          });
        }
      },
      error: (error: unknown) => {
        this.loading.set(false);
        this.error.set(apiErrorMessage(error));
      },
    });
  }

  /**
   * Sends a change after the ones already on their way. The purchase on screen becomes the one the
   * server answers with; on an error the message shows and `failed` puts the screen back.
   */
  private send(request: () => Observable<Purchase>, failed?: () => void): Promise<boolean> {
    this.saving.update((n) => n + 1);
    const done = this.queue.then(async () => {
      try {
        this.purchase.set(await firstValueFrom(request()));
        this.error.set('');
        return true;
      } catch (error) {
        this.error.set(apiErrorMessage(error));
        failed?.();
        return false;
      } finally {
        this.saving.update((n) => n - 1);
      }
    });
    this.queue = done;
    return done;
  }

  /** A change to the lines: the stock moved, so the search reads it again next time. */
  private sendLines(request: () => Observable<Purchase>, failed?: () => void): Promise<boolean> {
    this.productsStale = true;
    return this.send(request, failed);
  }

  /** Opens the search, reading the stock first when the lines changed it since the last time. */
  protected startSearch(): void {
    this.searching.set(true);
    if (this.productsStale) this.refreshProducts();
  }

  private refreshProducts(): void {
    this.productsStale = false;
    // After the changes on their way, so the stock read already has them.
    void this.queue.then(() =>
      this.api.products().subscribe({
        next: (products) => this.products.set(products),
        error: (error: unknown) => {
          this.productsStale = true;
          this.error.set(apiErrorMessage(error));
        },
      }),
    );
  }

  private update(change: UpdatePurchase, failed?: () => void): Promise<boolean> {
    const purchase = this.purchase();
    if (!purchase) return Promise.resolve(false);
    return this.send(() => this.api.updatePurchase(purchase.id, change), failed);
  }

  protected setDate(date: string): void {
    const purchase = this.purchase();
    if (!purchase || !date || date === purchase.date) return;
    void this.update({ date });
  }

  protected setText(key: 'reference' | 'notes', field: HTMLInputElement): void {
    const purchase = this.purchase();
    if (!purchase) return;
    const value = field.value.trim();
    if (value === (purchase[key] ?? '')) return;
    void this.update({ [key]: value || null }, () => (field.value = purchase[key] ?? ''));
  }

  protected setStatus(status: 'open' | 'closed'): void {
    void this.update({ status });
  }

  protected setManufacturer(id: string | null): void {
    this.pickerOpen.set(false);
    const purchase = this.purchase();
    if (!purchase || id === purchase.manufacturerId) return;
    void this.update({ manufacturerId: id }).then((saved) => {
      // Only a purchase with something on it counts for its manufacturer.
      if (saved && purchase.lines.length) {
        this.manufacturers.update((list) => movePurchase(list, purchase.manufacturerId, id));
      }
    });
  }

  /** The card reads the manufacturer from this list, so an edit shows at once. */
  protected onManufacturerSaved(manufacturer: Manufacturer): void {
    this.manufacturers.update((list) => withManufacturer(list, manufacturer));
  }

  protected cellId(productId: string, cell: LineCell | ProductCell): string {
    return `purchase-${cell}-${productId}`;
  }

  protected isNew(line: PurchaseLine): boolean {
    return this.created().has(line.productId);
  }

  protected productOf(line: PurchaseLine): Product | undefined {
    return this.productById().get(line.productId);
  }

  protected shown(column: OptionalColumn): boolean {
    return this.extraColumns().includes(column);
  }

  protected toggleColumn(column: OptionalColumn): void {
    const next = toggleColumn(this.extraColumns(), column);
    this.extraColumns.set(next);
    writeStored(PURCHASE_COLUMNS_KEY, JSON.stringify(next));
  }

  /** What was typed in a cell is saved; a wrong value says why and goes back to the old one. */
  protected commit(line: PurchaseLine, cell: LineCell, field: HTMLInputElement): void {
    const result = readCell(line, cell, field.value);
    const restore = () => (field.value = cellText(line, cell));
    if (!result.ok) {
      this.error.set(result.message);
      restore();
      return;
    }
    if (!result.change) {
      restore();
      return;
    }
    const purchase = this.purchase()!;
    const change = result.change;
    void this.sendLines(
      () => this.api.updatePurchaseLine(purchase.id, line.productId, change),
      restore,
    ).then((saved) => {
      if (saved && change.vatRate !== undefined) this.lastVat = change.vatRate;
    });
  }

  /** The PVP or sale VAT typed is saved on the product itself, not on the purchase. */
  protected commitProduct(product: Product, cell: ProductCell, field: HTMLInputElement): void {
    const result = readProductCell(product, cell, field.value);
    const restore = () => (field.value = productCellText(product, cell));
    if (!result.ok) {
      this.error.set(result.message);
      restore();
      return;
    }
    if (!result.change) {
      restore();
      return;
    }
    this.api.updateProduct(product.id, result.change).subscribe({
      next: (saved) => {
        this.error.set('');
        this.products.update((list) =>
          list ? list.map((current) => (current.id === saved.id ? saved : current)) : list,
        );
      },
      error: (error: unknown) => {
        this.error.set(apiErrorMessage(error));
        restore();
      },
    });
  }

  protected revert(field: HTMLInputElement, text: string): void {
    field.value = text;
    field.blur();
  }

  /** Enter leaves the cell (which saves it) for the same one of the next row, or the search. */
  protected next(event: Event, line: PurchaseLine, cell: LineCell | ProductCell): void {
    event.preventDefault();
    const lines = this.purchase()?.lines ?? [];
    const index = lines.findIndex((current) => current.productId === line.productId);
    const below = lines[index + 1];
    const target = below
      ? document.getElementById(this.cellId(below.productId, cell))
      : document.getElementById('purchase-add');
    if (target) target.focus();
    else (event.target as HTMLElement).blur();
  }

  protected remove(line: PurchaseLine): void {
    const purchase = this.purchase();
    if (!purchase) return;
    void this.sendLines(() => this.api.removePurchaseLine(purchase.id, line.productId)).then(
      (removed) => {
        if (removed) this.notices.done(`«${line.name}» quitado de la compra.`);
      },
    );
  }

  protected onQuery(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
    this.active.set(0);
    this.searching.set(true);
  }

  protected onAddKey(event: KeyboardEvent): void {
    const count = this.suggestions().length;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.active.set(moveSelection(this.active(), 1, count));
        this.searching.set(true);
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.active.set(moveSelection(this.active(), -1, count));
        break;
      case 'Enter': {
        event.preventDefault();
        const item = this.suggestions()[this.active()];
        if (item && this.suggestionsOpen()) this.choose(item);
        break;
      }
      case 'Escape':
        if (this.query()) {
          event.preventDefault();
          this.query.set('');
        }
        break;
    }
  }

  /**
   * A product of the stock goes on the purchase at once. A new one is first given its reference:
   * the cursor moves to it, with the name typed still editable beside it.
   */
  protected choose(item: Suggestion): void {
    if (!this.purchase()) return;
    this.query.set('');
    this.active.set(0);
    if (item.kind === 'product') {
      void this.addProduct(item.product);
      return;
    }
    this.searching.set(false);
    this.draft.set({ name: item.name });
    afterNextRender(() => document.getElementById('purchase-new-sku')?.focus(), {
      injector: this.injector,
    });
  }

  /** Back to the search, with the name that was being created in it. */
  protected cancelDraft(): void {
    const draft = this.draft();
    if (!draft) return;
    this.draft.set(null);
    this.query.set(draft.name);
    afterNextRender(() => document.getElementById('purchase-add')?.focus(), {
      injector: this.injector,
    });
  }

  /** Creates the new product, bought from this manufacturer, and puts it on the purchase. */
  protected async createDraft(name: HTMLInputElement, sku: HTMLInputElement): Promise<void> {
    const purchase = this.purchase();
    if (!purchase || this.creating) return;
    const productName = name.value.trim();
    if (!productName) {
      this.error.set('Escribe el nombre del producto nuevo.');
      name.focus();
      return;
    }
    const reference = sku.value.trim();
    this.creating = true;
    let product: Product;
    try {
      product = await firstValueFrom(
        this.api.createProduct({
          name: productName,
          ...(reference && { sku: reference }),
          manufacturerId: purchase.manufacturerId,
        }),
      );
    } catch (error) {
      this.error.set(apiErrorMessage(error));
      return;
    } finally {
      this.creating = false;
    }
    this.draft.set(null);
    this.created.update((ids) => new Set([...ids, product.id]));
    this.products.update((list) => (list ? [...list, product] : list));
    await this.addProduct(product, `Producto «${product.name}» creado y añadido a la compra.`);
  }

  /**
   * Puts a product on the purchase, one unit at the cost the stock has for it and the VAT rate of
   * the last line, and leaves the cursor on its quantity.
   */
  private async addProduct(
    product: Product,
    done = `«${product.name}» añadido a la compra.`,
  ): Promise<void> {
    const purchase = this.purchase();
    if (!purchase) return;
    const vatRate = this.lastVat;
    const added = await this.sendLines(() =>
      this.api.addPurchaseLine(purchase.id, {
        productId: product.id,
        quantity: 1,
        unitCostCents: product.costCents,
        ...(vatRate !== null && { vatRate }),
      }),
    );
    if (!added) return;
    this.notices.done(done);
    const line = this.purchase()?.lines.find((current) => current.productId === product.id);
    if (line) this.lastVat = line.vatRate;
    if (prefersNativePickers()) return;
    afterNextRender(() => document.getElementById(this.cellId(product.id, 'quantity'))?.focus(), {
      injector: this.injector,
    });
  }

  protected annul(): void {
    const purchase = this.purchase();
    if (!purchase) return;
    this.confirmation.confirm(
      dangerQuestion({
        header: 'Anular compra',
        message: annulMessage(purchase),
        acceptLabel: 'Anular',
        accept: () =>
          this.api.deletePurchase(purchase.id).subscribe({
            next: () => {
              this.annulled = true;
              this.notices.done('Compra anulada.');
              void this.router.navigate(['/gestion/compras']);
            },
            error: (error: unknown) => this.error.set(apiErrorMessage(error)),
          }),
      }),
    );
  }
}
