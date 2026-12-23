import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { EMPTY, tap } from 'rxjs';
import {
  DEFAULT_VAT_RATE,
  withVat,
  type Manufacturer,
  type Product,
  type StockCategory,
} from '@rayrecords/shared';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { eurosToCents, formatCents, formatUnits } from '../../../core/format';
import { readStored, writeStored } from '../../../core/storage';
import { Icon } from '../../../core/ui/icon';
import { InfoTip } from '../../../core/ui/info-tip';
import { prefersNativePickers } from '../../../core/ui/native-pickers';
import { NumericInput } from '../../../core/ui/numeric-input';
import { NoticeService } from '../../../core/ui/notice.service';
import {
  CategoriesDialog,
  type CategoryOps,
  type CategoryTexts,
} from '../../categories/categories-dialog';
import { CategorySelect, type CategoryOption } from '../../categories/category-select';
import { ManufacturerDialog } from '../manufacturers/manufacturer-dialog';
import { SupplierAvatar } from '../manufacturers/supplier-avatar';
import {
  EMPTY_DRAFT,
  draftOf,
  emptyDraft,
  parseVatRate,
  readDraft,
  toCreate,
  type DraftField,
  type ProductDraft,
  netMarginText,
} from './stock-logic';

const VAT_RATE_KEY = 'rayrecords.stock.vatRate';
const CATEGORY_KEY = 'rayrecords.stock.categoryId';
const MANUFACTURER_KEY = 'rayrecords.stock.manufacturerId';
/** The rates the VAT dropdown always offers; any other one in use, or added, joins them. */
const USUAL_VAT_RATES: readonly number[] = [0, 4, 10, 21];
/** The category dialog only creates here: it has nothing to count or to delete. */
const NO_CATEGORY_TEXTS: CategoryTexts = { count: () => '', deleteEffect: () => '' };
const NO_COUNTS: ReadonlyMap<string, number> = new Map();

/** The VAT rate of the last product saved in this browser, or the default one. */
function lastVatRate(): number {
  const stored = readStored(VAT_RATE_KEY);
  return (stored === null ? null : parseVatRate(stored)) ?? DEFAULT_VAT_RATE;
}

/** The id the last product created was given, if it still names one of `known`. */
function lastPick(key: string, known: readonly string[]): string | null {
  const stored = readStored(key);
  return stored && known.includes(stored) ? stored : null;
}

/**
 * The fields of a product, with their validation and saving. It is shared by the desktop dialog
 * and the phone's bottom sheet, which add their own frame and buttons: the submit button lives
 * outside, tied to this form by its `formId`. It notifies with `saved`; `error`, `saving` and
 * `dirty` are read by the frame for its footer.
 *
 * The category, the manufacturer and the VAT rate are dropdowns that open with an entry to make a
 * new one, in a dialog over the form; `nestedOpen` tells the frame one of them is up. A new product
 * starts with the three of the last one created in this browser, to load a batch faster.
 */
@Component({
  selector: 'app-product-form',
  imports: [
    FormsModule,
    DialogModule,
    SelectModule,
    CategorySelect,
    CategoriesDialog,
    ManufacturerDialog,
    SupplierAvatar,
    NgTemplateOutlet,
    Icon,
    InfoTip,
    NumericInput,
  ],
  styles: `
    /* Six tracks: a field takes two (a third of the row), "two" four and "half" three. */
    .grid {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: var(--space-3) var(--space-4);
    }

    .grid > * {
      grid-column: span 2;
    }

    .grid > .two {
      grid-column: span 4;
    }

    .grid > .half {
      grid-column: span 3;
    }

    .grid > .wide {
      grid-column: 1 / -1;
    }

    .input[aria-invalid='true'] {
      border-color: var(--danger);
    }

    .help {
      color: var(--muted);
      font-size: var(--text-xs);
    }

    /* How it is sold: two boxes to tick, each with what it changes under its name. */
    .modes {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-2) var(--space-4);
    }

    .mode {
      display: flex;
      align-items: flex-start;
      gap: var(--space-2);
      cursor: pointer;

      input {
        flex: none;
        width: 16px;
        height: 16px;
        margin: 2px 0 0;
        accent-color: var(--accent);
      }
    }

    .mode-text {
      display: grid;
      gap: 2px;
    }

    .input:disabled {
      background: var(--surface-2);
      cursor: not-allowed;
    }

    /* No wider than its text: hovering it shows the info tip, hovering the field does not. */
    .label-row {
      display: flex;
      align-self: flex-start;
      align-items: center;
      gap: var(--space-1);
      color: var(--muted);
    }

    .vat-form {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }

    .vat-form .alert {
      margin: 0;
    }

    .vat-actions {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-2);
    }

    /* A figure the form works out: it reads as a field but cannot be typed in. */
    .supplier {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
    }

    .supplier .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .calculated {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      background: var(--surface-2);
      color: var(--muted);
    }

    :host ::ng-deep .p-select {
      width: 100%;
    }

    @media (width <= 767px) {
      .grid {
        grid-template-columns: 1fr;
      }

      .grid > *,
      .grid > .two,
      .grid > .half,
      .grid > .wide {
        grid-column: auto;
      }

      .modes {
        grid-template-columns: 1fr;
        gap: var(--space-3);
      }

      .mode {
        min-height: var(--touch-target);
      }

      .grid .input,
      .vat-form .input,
      .vat-actions .btn,
      :host ::ng-deep .p-select {
        min-height: var(--touch-target);
      }

      .grid .input,
      .grid .textarea {
        font-size: max(16px, var(--text-base));
      }
    }
  `,
  template: `
    <form [id]="formId()" class="grid" novalidate (submit)="save($event)">
      <label class="field two">
        <span class="label-row">
          Nombre
          <app-info-tip
            class="start"
            label="Nombre"
            text="Cómo se llama el producto. Es lo que sale en ventas y en el ticket."
          />
        </span>
        <input
          [id]="fieldId('name')"
          class="input"
          type="text"
          name="name"
          autocomplete="off"
          required
          maxlength="120"
          [attr.aria-invalid]="invalid() === 'name' ? 'true' : null"
          [ngModel]="draft().name"
          (ngModelChange)="patch('name', $event)"
        />
      </label>

      <label class="field">
        <span class="label-row">
          Referencia
          <app-info-tip
            class="end"
            label="Referencia"
            text="Tu código para el producto o su código de barras. Opcional; se imprime en el ticket y sirve para buscarlo."
          />
        </span>
        <input
          class="input"
          type="text"
          name="sku"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          maxlength="40"
          placeholder="Opcional"
          [ngModel]="draft().sku"
          (ngModelChange)="patch('sku', $event)"
        />
      </label>

      <div class="field half">
        <span class="label-row">
          <span [id]="fieldId('category')">Categoría</span>
          <app-info-tip
            class="start"
            label="Categoría"
            text="Agrupa los productos para filtrarlos en stock y en ventas. Puedes crear una nueva desde la propia lista. Un producto nuevo empieza con la del último que creaste."
          />
        </span>
        <app-category-select
          [options]="categoryOptions()"
          [value]="draft().categoryId"
          [showClear]="true"
          createLabel="Crear categoría"
          (valueChange)="patch('categoryId', $event)"
          (create)="categoryOpen.set(true)"
          [ariaLabelledBy]="fieldId('category')"
        />
      </div>

      <div class="field half">
        <span class="label-row">
          <span [id]="fieldId('manufacturer')">Proveedor</span>
          <app-info-tip
            class="start"
            label="Proveedor"
            text="A quién le compras este producto. Sirve para registrar compras y ver las ventas por proveedor. Puedes añadir uno nuevo desde la propia lista. Un producto nuevo empieza con el del último que creaste."
          />
        </span>
        <p-select
          #manufacturerSelect
          [options]="manufacturerOptions()"
          optionLabel="name"
          optionValue="id"
          [ngModel]="draft().manufacturerId"
          (ngModelChange)="patch('manufacturerId', $event ?? null)"
          [ngModelOptions]="{ standalone: true }"
          placeholder="Sin proveedor"
          [showClear]="true"
          [filter]="manufacturerOptions().length > 8"
          filterBy="name"
          filterPlaceholder="Buscar proveedor"
          emptyMessage="Todavía no hay proveedores"
          [ariaLabelledBy]="fieldId('manufacturer')"
          appendTo="body"
          styleClass="w-full"
        >
          <ng-template #header>
            <button
              type="button"
              class="select-create"
              (click)="manufacturerSelect.hide(); manufacturerOpen.set(true)"
            >
              <app-icon name="plus" />
              Nuevo proveedor
            </button>
          </ng-template>
          <ng-template #selectedItem let-option>
            <ng-container *ngTemplateOutlet="supplier; context: { $implicit: option }" />
          </ng-template>
          <ng-template #item let-option>
            <ng-container *ngTemplateOutlet="supplier; context: { $implicit: option }" />
          </ng-template>
        </p-select>
        <!-- Its initials on a small square, so the field keeps its height, and its name. -->
        <ng-template #supplier let-option>
          <span class="supplier">
            <app-supplier-avatar
              size="xs"
              [name]="option.name"
              [color]="option.color"
              [textColor]="option.textColor"
            />
            <span class="name">{{ option.name }}</span>
          </span>
        </ng-template>
      </div>

      <div class="modes wide" role="group" aria-label="Cómo se vende">
        <label class="mode">
          <input
            [id]="fieldId('noStock')"
            type="checkbox"
            [checked]="draft().noStock"
            (change)="patch('noStock', $any($event.target).checked)"
          />
          <span class="mode-text">
            <span>No lleva stock</span>
            <small class="help">
              Se vende sin límite: no se cuenta, no se agota y no suma en el valor del stock.
              @if (forgottenUnits(); as units) {
                Al guardar se olvidan las {{ units }} que hay.
              }
            </small>
          </span>
        </label>
        <label class="mode">
          <input
            [id]="fieldId('openPrice')"
            type="checkbox"
            [checked]="draft().openPrice"
            (change)="patch('openPrice', $any($event.target).checked)"
          />
          <span class="mode-text">
            <span>Preguntar el precio al vender</span>
            <small class="help">El precio se escribe al añadirlo al carrito.</small>
          </span>
        </label>
      </div>

      <label class="field">
        <span class="label-row">
          Cantidad
          <app-info-tip
            class="start"
            label="Cantidad"
            text="Unidades que hay ahora en la tienda. Cada venta las descuenta y cada compra registrada las suma."
          />
        </span>
        <input
          [id]="fieldId('quantity')"
          class="input num"
          type="text"
          name="quantity"
          inputmode="numeric"
          appNumeric="integer"
          autocomplete="off"
          [placeholder]="draft().noStock ? '—' : '0'"
          [disabled]="draft().noStock"
          [attr.aria-invalid]="invalid() === 'quantity' ? 'true' : null"
          [ngModel]="draft().noStock ? '' : draft().quantity"
          (ngModelChange)="patch('quantity', $event)"
        />
      </label>

      <label class="field">
        <span class="label-row">
          Mínimo
          <app-info-tip
            label="Mínimo"
            text="Con esa cantidad o menos, el producto se marca como «stock bajo» para que lo repongas. Con 0 no avisa."
          />
        </span>
        <input
          [id]="fieldId('minQuantity')"
          class="input num"
          type="text"
          name="minQuantity"
          inputmode="numeric"
          appNumeric="integer"
          autocomplete="off"
          [placeholder]="draft().noStock ? '—' : '0'"
          [disabled]="draft().noStock"
          [attr.aria-invalid]="invalid() === 'minQuantity' ? 'true' : null"
          [ngModel]="draft().noStock ? '' : draft().minQuantity"
          (ngModelChange)="patch('minQuantity', $event)"
        />
      </label>

      <div class="field">
        <span class="label-row">
          <span [id]="fieldId('vat-label')">IVA</span>
          <app-info-tip
            class="end"
            label="IVA"
            text="El tipo de IVA del producto: 21 % el general en España, 10 % y 4 % los reducidos. Si necesitas otro (23 % en Portugal), añádelo desde la propia lista. Va incluido en el PVP y se desglosa en el ticket. El último que uses queda como valor por defecto."
          />
        </span>
        <p-select
          #vatSelect
          [options]="vatOptions()"
          optionLabel="label"
          optionValue="value"
          [ngModel]="draft().vatRate"
          (ngModelChange)="patch('vatRate', $event ?? '')"
          [ngModelOptions]="{ standalone: true }"
          [inputId]="fieldId('vatRate')"
          [ariaLabelledBy]="fieldId('vat-label')"
          appendTo="body"
          styleClass="w-full"
        >
          <ng-template #header>
            <button type="button" class="select-create" (click)="vatSelect.hide(); openVat()">
              <app-icon name="plus" />
              Añadir tipo de IVA
            </button>
          </ng-template>
        </p-select>
      </div>

      <label class="field">
        <span class="label-row">
          Precio unidad (€)
          <app-info-tip
            class="start"
            label="Precio unidad"
            text="Lo que te cuesta una unidad al comprársela al proveedor, sin IVA. Con él se calcula el beneficio."
          />
        </span>
        <input
          [id]="fieldId('cost')"
          class="input num"
          type="text"
          name="cost"
          inputmode="decimal"
          appNumeric="decimal"
          autocomplete="off"
          placeholder="0,00"
          [attr.aria-describedby]="fieldId('margin')"
          [attr.aria-invalid]="invalid() === 'cost' ? 'true' : null"
          [ngModel]="draft().cost"
          (ngModelChange)="patch('cost', $event)"
        />
      </label>

      <div class="field">
        <span class="label-row">
          <span [id]="fieldId('cost-vat-label')">Precio ud. con IVA</span>
          <app-info-tip
            label="Precio por unidad con IVA"
            text="El precio de compra más su IVA: lo que pagas de verdad por cada unidad. Se calcula solo."
          />
        </span>
        <output
          class="input num calculated"
          [attr.aria-labelledby]="fieldId('cost-vat-label')"
          [attr.for]="fieldId('cost')"
        >
          {{ costWithVat() }}
        </output>
      </div>

      <label class="field">
        <span class="label-row">
          {{ draft().openPrice ? 'PVP orientativo (€)' : 'PVP (€)' }}
          <app-info-tip
            class="end"
            label="PVP"
            [text]="
              draft().openPrice
                ? 'El precio que se propone al venderlo, con el IVA incluido. Se puede cambiar en cada venta o dejarlo vacío.'
                : 'Precio de venta al público: lo que paga el cliente por una unidad, con el IVA incluido.'
            "
          />
        </span>
        <input
          [id]="fieldId('price')"
          class="input num"
          type="text"
          name="price"
          inputmode="decimal"
          appNumeric="decimal"
          autocomplete="off"
          placeholder="0,00"
          [attr.aria-invalid]="invalid() === 'price' ? 'true' : null"
          [ngModel]="draft().price"
          (ngModelChange)="patch('price', $event)"
        />
      </label>

      <small [id]="fieldId('margin')" class="help wide margin" aria-live="polite">
        {{ marginHelp() }}
      </small>

      <label class="field wide">
        <span class="label-row">
          Notas
          <app-info-tip
            class="start"
            label="Notas"
            text="Cualquier apunte para ti: tallas, dónde está guardado, a quién preguntar. No se imprime."
          />
        </span>
        <textarea
          class="textarea"
          name="notes"
          rows="2"
          maxlength="500"
          [ngModel]="draft().notes"
          (ngModelChange)="patch('notes', $event)"
        ></textarea>
      </label>
    </form>

    <app-categories-dialog
      [open]="categoryOpen()"
      [createOnly]="true"
      appendTo="body"
      [categories]="[]"
      [counts]="noCounts"
      [ops]="categoryOps"
      [texts]="noCategoryTexts"
      (closed)="categoryOpen.set(false)"
    />
    <app-manufacturer-dialog
      [open]="manufacturerOpen()"
      [manufacturer]="null"
      appendTo="body"
      (saved)="onManufacturerCreated($event)"
      (closed)="manufacturerOpen.set(false)"
    />
    <p-dialog
      header="Nuevo tipo de IVA"
      [visible]="vatOpen()"
      (visibleChange)="$event || vatOpen.set(false)"
      (onShow)="focusNewVat()"
      [modal]="true"
      [draggable]="false"
      [dismissableMask]="true"
      [style]="{ width: 'min(340px, 94vw)' }"
      appendTo="body"
    >
      <form class="vat-form" novalidate (submit)="addVat($event)">
        <label class="field">
          <span>Porcentaje (%)</span>
          <input
            [id]="fieldId('new-vat')"
            class="input num"
            type="text"
            inputmode="numeric"
            appNumeric="integer"
            autocomplete="off"
            maxlength="3"
            placeholder="23"
            [attr.aria-invalid]="newVatInvalid() ? 'true' : null"
            [ngModel]="newVat()"
            (ngModelChange)="newVat.set($event ?? '')"
            [ngModelOptions]="{ standalone: true }"
          />
        </label>
        @if (newVatInvalid()) {
          <p class="alert" role="alert">El IVA debe ser un número entero de 0 a 100</p>
        }
        <div class="vat-actions">
          <button type="button" class="btn" (click)="vatOpen.set(false)">Cancelar</button>
          <button type="submit" class="btn primary" [disabled]="!newVat().trim()">Añadir</button>
        </div>
      </form>
    </p-dialog>
  `,
})
export class ProductForm {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);

  /** Product to edit; `null` creates a new one. */
  readonly product = input<Product | null>(null);
  readonly categories = input.required<StockCategory[]>();
  /** Who the product can be bought from. */
  readonly manufacturers = input<Manufacturer[]>([]);
  /** VAT rates already in use in the stock, offered next to the usual ones. */
  readonly vatRates = input<readonly number[]>([]);
  /** The id of the form element, for a submit button outside of it. */
  readonly formId = input('product-form');
  /** Prefix of the field ids, so two forms on one page never share one. */
  readonly idPrefix = input('product');
  /** Whenever this changes the draft starts over from the product (a dialog opening, a sheet). */
  readonly resetOn = input<unknown>(null);

  readonly saved = output<Product>();
  /** A category was created from the form: the host adds it to its own list. */
  readonly categoryCreated = output<StockCategory>();

  /** A manufacturer was created from the form: the host adds it to its own list. */
  readonly manufacturerCreated = output<Manufacturer>();

  protected readonly noCounts = NO_COUNTS;
  protected readonly noCategoryTexts = NO_CATEGORY_TEXTS;

  /** Categories and manufacturers made here that the host has not handed back yet. */
  private readonly created = signal<StockCategory[]>([]);
  private readonly createdManufacturers = signal<Manufacturer[]>([]);
  /** VAT rates added from the dropdown while this form is up. */
  private readonly addedVatRates = signal<number[]>([]);

  // The dialogs that create an option without leaving the form.
  protected readonly categoryOpen = signal(false);
  protected readonly manufacturerOpen = signal(false);
  protected readonly vatOpen = signal(false);
  protected readonly newVat = signal('');
  protected readonly newVatInvalid = signal(false);
  /** One of those dialogs is open: the frame must not take Escape for itself. */
  readonly nestedOpen = computed(
    () => this.categoryOpen() || this.manufacturerOpen() || this.vatOpen(),
  );

  /** The category dialog saves through here: the new category is picked and the dialog closes. */
  protected readonly categoryOps: CategoryOps = {
    create: (input) =>
      this.api.createStockCategory(input).pipe(
        tap((category) => {
          this.created.update((created) => [...created, category]);
          this.categoryCreated.emit(category);
          this.patch('categoryId', category.id);
          this.categoryOpen.set(false);
        }),
      ),
    update: () => EMPTY,
    remove: () => EMPTY,
  };

  protected readonly categoryOptions = computed<CategoryOption[]>(() =>
    [
      ...this.categories(),
      ...this.created().filter(({ id }) => !this.categories().some((known) => known.id === id)),
    ].map((category) => ({
      value: category.id,
      label: category.name,
      look: category,
    })),
  );

  protected readonly manufacturerOptions = computed(() => [
    ...this.manufacturers(),
    ...this.createdManufacturers().filter(
      ({ id }) => !this.manufacturers().some((known) => known.id === id),
    ),
  ]);

  protected readonly draft = signal<ProductDraft>(EMPTY_DRAFT);
  /** The usual rates, the ones in use, the ones added here and the one of this product. */
  protected readonly vatOptions = computed(() => {
    const current = parseVatRate(this.draft().vatRate);
    const rates = new Set([
      ...USUAL_VAT_RATES,
      ...this.vatRates(),
      ...this.addedVatRates(),
      ...(current === null ? [] : [current]),
    ]);
    return [...rates]
      .sort((a, b) => a - b)
      .map((rate) => ({ value: String(rate), label: `${rate} %` }));
  });
  /** The purchase price with its VAT, worked out as it is typed; a dash while it cannot be. */
  protected readonly costWithVat = computed(() => {
    const { cost, vatRate: typedRate } = this.draft();
    const vatRate = parseVatRate(typedRate);
    const costCents = cost.trim() === '' ? 0 : eurosToCents(cost);
    return costCents === null || costCents < 0 || vatRate === null
      ? '—'
      : formatCents(withVat(costCents, vatRate));
  });
  /** What a unit leaves, worked out as the price and the cost are typed. */
  protected readonly marginHelp = computed(() => {
    const { price, cost, vatRate: typedRate, openPrice } = this.draft();
    if (openPrice) return 'El margen depende del precio que se escriba en cada venta.';
    const vatRate = parseVatRate(typedRate);
    const priceCents = price.trim() === '' ? 0 : eurosToCents(price);
    const costCents = cost.trim() === '' ? 0 : eurosToCents(cost);
    if (priceCents === null || costCents === null || vatRate === null)
      return 'Escribe importes e IVA válidos para ver el margen.';
    if (costCents === 0)
      return 'Sin precio de compra: el beneficio de este producto se cuenta como todo el PVP.';
    return `Margen por unidad, sin IVA: ${netMarginText(priceCents, costCents, vatRate)}`;
  });
  /** The units a product has now that ticking «No lleva stock» would drop: «12 unidades», or ''. */
  protected readonly forgottenUnits = computed(() => {
    const units = this.product()?.quantity ?? 0;
    if (!this.draft().noStock || !units) return '';
    return `${formatUnits(units)} ${units === 1 ? 'unidad' : 'unidades'}`;
  });
  readonly error = signal('');
  protected readonly invalid = signal<DraftField | null>(null);
  readonly saving = signal(false);
  /** Draft as it was when it started: with unsaved changes the frame does not close on a click outside. */
  private readonly initial = signal(JSON.stringify(EMPTY_DRAFT));
  readonly dirty = computed(() => JSON.stringify(this.draft()) !== this.initial());

  constructor() {
    effect(() => {
      this.resetOn();
      const product = this.product();
      const draft = product ? draftOf(product) : untracked(() => this.newDraft());
      this.initial.set(JSON.stringify(draft));
      this.draft.set(draft);
      this.error.set('');
      this.invalid.set(null);
      this.categoryOpen.set(false);
      this.manufacturerOpen.set(false);
      this.vatOpen.set(false);
    });
    // The lists may arrive after a new product's form opened (?nuevo=1 on arrival): while it is
    // untouched, it takes the last category and manufacturer once they can be checked.
    effect(() => {
      this.categoryOptions();
      this.manufacturerOptions();
      untracked(() => {
        if (this.product() || JSON.stringify(this.draft()) !== this.initial()) return;
        const draft = this.newDraft();
        this.initial.set(JSON.stringify(draft));
        this.draft.set(draft);
      });
    });
  }

  /** A new product: the VAT rate, category and manufacturer of the last one, if they still exist. */
  private newDraft(): ProductDraft {
    return emptyDraft({
      vatRate: lastVatRate(),
      categoryId: lastPick(
        CATEGORY_KEY,
        this.categoryOptions().map(({ value }) => value),
      ),
      manufacturerId: lastPick(
        MANUFACTURER_KEY,
        this.manufacturerOptions().map(({ id }) => id),
      ),
    });
  }

  /** A manufacturer created from here is chosen at once. */
  protected onManufacturerCreated(manufacturer: Manufacturer): void {
    this.manufacturerOpen.set(false);
    this.createdManufacturers.update((created) => [...created, manufacturer]);
    this.manufacturerCreated.emit(manufacturer);
    this.patch('manufacturerId', manufacturer.id);
  }

  protected openVat(): void {
    this.newVat.set('');
    this.newVatInvalid.set(false);
    this.vatOpen.set(true);
  }

  protected focusNewVat(): void {
    document.getElementById(this.fieldId('new-vat'))?.focus();
  }

  /** The typed rate joins the dropdown and is picked; Enter here never saves the product. */
  protected addVat(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    const rate = parseVatRate(this.newVat());
    if (rate === null) {
      this.newVatInvalid.set(true);
      this.focusNewVat();
      return;
    }
    this.addedVatRates.update((rates) => [...rates, rate]);
    this.patch('vatRate', String(rate));
    this.vatOpen.set(false);
  }

  protected fieldId(name: string): string {
    return `${this.idPrefix()}-${name}`;
  }

  /** Focus goes to the name, except on touch: the keyboard would cover the form. */
  focusName(): void {
    if (!prefersNativePickers()) this.focus('name');
  }

  private focus(field: DraftField): void {
    document.getElementById(this.fieldId(field))?.focus();
  }

  protected patch<K extends keyof ProductDraft>(key: K, value: ProductDraft[K]): void {
    this.draft.update((draft) => ({ ...draft, [key]: value }));
  }

  protected save(event: Event): void {
    event.preventDefault();
    if (this.saving()) return;
    const result = readDraft(this.draft());
    if (!result.ok) {
      this.error.set(result.message);
      this.invalid.set(result.field);
      this.focus(result.field);
      return;
    }
    this.error.set('');
    this.invalid.set(null);
    this.saving.set(true);
    const product = this.product();
    const request = product
      ? this.api.updateProduct(product.id, result.values)
      : this.api.createProduct(toCreate(result.values));
    request.subscribe({
      next: (saved) => {
        this.saving.set(false);
        // Only a new product sets the defaults: editing an old one must not change them.
        if (!product) {
          writeStored(VAT_RATE_KEY, String(saved.vatRate));
          writeStored(CATEGORY_KEY, saved.categoryId ?? '');
          writeStored(MANUFACTURER_KEY, saved.manufacturerId ?? '');
        }
        this.notices.done(
          product
            ? `Producto «${saved.name}» guardado.`
            : `Producto «${saved.name}» añadido al stock.`,
        );
        this.saved.emit(saved);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(error));
      },
    });
  }
}
