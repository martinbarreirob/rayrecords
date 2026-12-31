import {
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { MAX_UNITS, type Manufacturer, type Product, type StockCategory } from '@rayrecords/shared';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { formatCents, formatUnits } from '../../../core/format';
import { Icon } from '../../../core/ui/icon';
import { LossQuestion } from '../../../core/ui/loss-question';
import { BottomSheet, type SheetState } from '../../../core/ui/bottom-sheet';
import { NoticeService } from '../../../core/ui/notice.service';
import { CategoryBadge } from '../../categories/category-badge';
import { UNCATEGORIZED_LOOK } from '../../categories/uncategorized';
import { ProductForm } from './product-form';
import { marginText, priceText, restockedMessage, type ProductRow } from './stock-logic';

/** The quick steps to either side of the amount; anything else is typed (a minus takes units out). */
const ADD_STEPS = [1, 5, 10] as const;
const TAKE_STEPS = [-10, -5, -1] as const;

/**
 * The phone's way to see and edit a product: a bottom sheet over the stock list. Peeking it shows
 * the product (its figures and the actions "Ajustar stock", "Editar", "Desactivar" and "Eliminar"; the stock
 * level tag sits under the name and the cross at its right); "Ajustar stock" swaps that for the current stock over
 * a plain field with −10/−5/−1 on its left and +1/+5/+10 on its right (typed, a minus takes units
 * out); expanded it is the shared `ProductForm`. With no `row` it creates a new product, directly expanded.
 */
@Component({
  selector: 'app-product-sheet',
  imports: [BottomSheet, ProductForm, CategoryBadge, Icon, LossQuestion],
  styles: `
    @use '../../../core/ui/surface';

    .title {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      margin-bottom: var(--space-3);
    }

    .level {
      flex: none;
    }

    .sub {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }

    .heading {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      min-width: 0;
    }

    .name {
      font-size: var(--text-xl);
      line-height: 26px;
    }

    :is(.sub, .meta) {
      font-size: var(--text-sm);
      line-height: 20px;
    }

    /* An amount and its share: too long for half the sheet. */
    .margin {
      grid-column: 1 / -1;
    }

    .meta {
      margin-top: var(--space-3);
    }

    .actions {
      margin-top: var(--space-4);
    }

    .restock {
      display: grid;
      gap: var(--space-3);

      .alert {
        margin: 0;
      }
    }

    .restock-now {
      @include surface.inset(var(--space-3) var(--space-4));

      display: flex;
      align-items: baseline;
      justify-content: space-between;
    }

    .restock-qty {
      font-size: var(--text-xl);
      font-weight: 600;

      small {
        margin-left: var(--space-1);
        font-weight: 400;
      }
    }

    .small,
    .restock-qty small {
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .restock-pick {
      display: flex;
      gap: var(--space-2);

      .segmented,
      .segmented > button {
        flex: 1 1 0;
        min-width: 0;
      }

      /* The buttons inside are 44 px tall. */
      .segmented,
      .input {
        min-height: var(--form-row);
      }

      .segmented > button {
        padding-inline: 0;
        font-variant-numeric: tabular-nums;
      }

      .input {
        flex: none;
        width: 72px;
        text-align: center;
      }
    }

    .restock-after {
      text-align: center;

      &.negative {
        color: var(--danger);
      }
    }

    .restock-actions {
      display: flex;
      gap: var(--space-2);
    }

    .sheet-bar + .alert {
      flex: none;
      margin: 0 var(--space-4) var(--space-2);
    }

    .scroll {
      flex: 1 1 auto;
      min-height: 0;
      padding: var(--space-3) var(--space-4) var(--foot-gap);
      overflow: hidden auto;
      overscroll-behavior: contain;
    }

    .restock-actions .btn {
      flex: 1 1 0;
    }
  `,
  template: `
    <app-bottom-sheet
      [(state)]="state"
      [label]="row() ? 'Producto: ' + row()!.name : 'Nuevo producto'"
      [collapsible]="!!row()"
      [guarded]="editing() && !!form()?.dirty()"
      (refused)="asking.set(true)"
      bare
    >
      @if (row(); as product) {
        <div sheetPeek>
          <div class="title">
            <app-category-badge size="xl" [look]="product.category ?? uncategorized" />
            <div class="heading">
              <h2 class="name truncate">{{ product.name }}</h2>
              <div class="sub muted">
                <span class="truncate">
                  {{ product.categoryName }}
                  @if (product.sku) {
                    · Ref. {{ product.sku }}
                  }
                </span>
                @if (product.inactive) {
                  <span class="badge level">Inactivo</span>
                } @else if (product.level === 'out') {
                  <span class="badge danger level">Agotado</span>
                } @else if (product.level === 'low') {
                  <span class="badge warning level">Bajo</span>
                }
              </div>
            </div>
            <button
              type="button"
              class="btn icon"
              aria-label="Cerrar"
              (click)="state.set('closed')"
            >
              <app-icon name="x" />
            </button>
          </div>
          @if (restocking()) {
            <form class="restock" (submit)="$event.preventDefault(); restock(product)">
              <div class="restock-now">
                <span class="small">En stock</span>
                <span class="restock-qty num">
                  {{ units(product.quantity) }}<small>uds.</small>
                </span>
              </div>
              <span class="small" id="restock-title">Unidades que salen o entran</span>
              <div class="restock-pick" role="group" aria-labelledby="restock-title">
                <div class="segmented">
                  @for (step of takeSteps; track step) {
                    <button
                      type="button"
                      [attr.aria-label]="'Quitar ' + -step"
                      (click)="nudge(step)"
                    >
                      −{{ -step }}
                    </button>
                  }
                </div>
                <input
                  class="input num"
                  type="text"
                  autocomplete="off"
                  placeholder="0"
                  aria-label="Unidades a añadir (con signo menos, a quitar)"
                  [value]="amount()"
                  (input)="amount.set($any($event.target).value)"
                />
                <div class="segmented">
                  @for (step of addSteps; track step) {
                    <button
                      type="button"
                      [attr.aria-label]="'Añadir ' + step"
                      (click)="nudge(step)"
                    >
                      +{{ step }}
                    </button>
                  }
                </div>
              </div>
              @if (amountValue(); as change) {
                <p class="small num restock-after" [class.negative]="outOfRange()">
                  Quedarán {{ units(product.quantity) }} {{ change < 0 ? '−' : '+' }}
                  {{ units(change < 0 ? -change : change) }} =
                  <strong>{{ units(remaining()) }} uds.</strong>
                </p>
              }
              @if (addError(); as message) {
                <p class="alert" role="alert">{{ message }}</p>
              }
              <div class="restock-actions">
                <button type="button" class="btn" (click)="closeRestock()">Cancelar</button>
                <button
                  type="submit"
                  class="btn primary"
                  [disabled]="!amountValue() || outOfRange() || adding()"
                >
                  {{ adding() ? 'Guardando…' : 'Guardar' }}
                </button>
              </div>
            </form>
          } @else {
            <dl class="stat-strip grid">
              <div>
                <dt>Stock</dt>
                <dd>{{ product.level === 'none' ? 'No lleva' : units(product.quantity) }}</dd>
              </div>
              <div>
                <dt>Precio unidad</dt>
                <dd>{{ price(product) }}</dd>
              </div>
              <div>
                <dt>Coste unidad</dt>
                <dd>{{ money(product.costCents) }}</dd>
              </div>
              <div>
                <dt>Valor total</dt>
                <dd>{{ product.level === 'none' ? '—' : money(product.valueCents) }}</dd>
              </div>
              <div class="margin">
                <dt>Margen</dt>
                <dd>{{ product.openPrice ? '—' : margin(product) }}</dd>
              </div>
            </dl>
            @if (meta(product); as text) {
              <p class="meta muted">{{ text }}</p>
            }
            <div class="dd-menu actions">
              @if (product.level !== 'none') {
                <button type="button" class="dd-opt" (click)="openRestock()">
                  <app-icon name="plus" />
                  Ajustar stock
                </button>
              }
              <button type="button" class="dd-opt" (click)="state.set('expanded')">
                <app-icon name="pencil" />
                Editar producto
              </button>
              <button type="button" class="dd-opt" (click)="saleToggled.emit(product)">
                <app-icon [name]="product.inactive ? 'eye' : 'eye-off'" />
                {{ product.inactive ? 'Activar' : 'Desactivar' }}
              </button>
              <button type="button" class="dd-opt danger" (click)="removed.emit(product)">
                <app-icon name="trash" />
                Eliminar
              </button>
            </div>
          }
        </div>
      }

      <header class="sheet-bar" [attr.inert]="asking() ? '' : null">
        <button
          type="button"
          class="btn icon"
          [attr.aria-label]="row() ? 'Volver' : 'Cerrar'"
          (click)="leave()"
        >
          <app-icon [name]="row() ? 'chevron-left' : 'x'" />
        </button>
        <h2>{{ row() ? 'Editar producto' : 'Nuevo producto' }}</h2>
        <button
          type="submit"
          form="sheet-product-form"
          class="btn primary icon"
          [attr.aria-label]="row() ? 'Guardar' : 'Añadir producto'"
          [disabled]="form()?.saving() || !form()?.dirty()"
        >
          <app-icon name="check" />
        </button>
      </header>
      @if (form()?.error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }
      <div class="scroll" [attr.inert]="asking() ? '' : null">
        <app-product-form
          formId="sheet-product-form"
          idPrefix="sheet-product"
          [product]="row()"
          [categories]="categories()"
          [manufacturers]="manufacturers()"
          [vatRates]="vatRates()"
          [resetOn]="formKey()"
          (saved)="saved.emit($event)"
          (categoryCreated)="categoryCreated.emit($event)"
          (manufacturerCreated)="manufacturerCreated.emit($event)"
        />
      </div>
      @if (asking()) {
        <app-loss-question (discarded)="cancel()" (stayed)="asking.set(false)" />
      }
    </app-bottom-sheet>
  `,
})
export class ProductSheet {
  readonly state = model<SheetState>('closed');
  /** The product on show; `null` is a new one. */
  readonly row = input<ProductRow | null>(null);
  readonly categories = input.required<StockCategory[]>();
  readonly manufacturers = input<Manufacturer[]>([]);
  readonly vatRates = input<readonly number[]>([]);
  /** Changes every time the sheet is opened for something, so the form starts from the product. */
  readonly resetOn = input<unknown>(null);

  readonly saved = output<Product>();
  readonly categoryCreated = output<StockCategory>();
  readonly manufacturerCreated = output<Manufacturer>();
  /** Desactivar, or Activar, was pressed: the page saves it. */
  readonly saleToggled = output<ProductRow>();
  /** Eliminar was pressed: the page asks to confirm and deletes. */
  readonly removed = output<ProductRow>();

  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);
  protected readonly form = viewChild(ProductForm);
  protected readonly money = formatCents;
  protected readonly price = priceText;
  protected margin = (product: Pick<Product, 'priceCents' | 'costCents'>): string =>
    marginText(product.priceCents, product.costCents);
  protected readonly addSteps = ADD_STEPS;
  protected readonly takeSteps = TAKE_STEPS;
  protected readonly uncategorized = UNCATEGORIZED_LOOK;

  protected readonly editing = computed(() => this.state() === 'expanded');
  /** Something written would be lost. */
  protected readonly asking = signal(false);

  /** How many times an edit was given up. */
  private readonly given = signal(0);
  /** The form starts over each time the sheet opens for something, and when an edit is given up. */
  protected readonly formKey = computed(() => [this.resetOn(), this.given()]);

  // "Añadir stock": the view that replaces the summary, and the units as the user typed them.
  protected readonly restocking = signal(false);
  protected readonly amount = signal('');
  protected readonly adding = signal(false);
  protected readonly addError = signal('');

  constructor() {
    // Each product starts on its summary, with an empty box.
    effect(() => {
      this.row()?.id;
      this.resetOn();
      untracked(() => this.closeRestock());
    });
  }

  /** The units typed (negative to take out), or 0 when it is empty or not a whole number. */
  protected readonly amountValue = computed(() => {
    const text = this.amount().trim().replace('−', '-');
    return /^[+-]?\d{1,7}$/.test(text) ? Number(text) : 0;
  });

  /** What would be in stock after the change. */
  protected readonly remaining = computed(() => (this.row()?.quantity ?? 0) + this.amountValue());

  /** The change would leave less than nothing or more than a product can hold. */
  protected readonly outOfRange = computed(() => {
    const after = this.remaining();
    return after < 0 || after > MAX_UNITS;
  });

  /** A step button moves the typed amount; back at 0 the box is empty. */
  protected nudge(step: number): void {
    const next = this.amountValue() + step;
    this.amount.set(next === 0 ? '' : String(next));
  }

  protected openRestock(): void {
    this.restocking.set(true);
  }

  protected closeRestock(): void {
    this.restocking.set(false);
    this.amount.set('');
    this.addError.set('');
  }

  /** Adds (or takes out) the units: the new quantity is the stock plus them. */
  protected restock(product: ProductRow): void {
    const change = this.amountValue();
    if (!change || this.outOfRange() || this.adding()) return;
    this.adding.set(true);
    this.addError.set('');
    this.api.updateProduct(product.id, { quantity: this.remaining() }).subscribe({
      next: (saved) => {
        this.adding.set(false);
        this.closeRestock();
        this.notices.done(restockedMessage(saved, change));
        this.saved.emit(saved);
      },
      error: (error: unknown) => {
        this.adding.set(false);
        this.addError.set(apiErrorMessage(error));
      },
    });
  }

  protected units(value: number): string {
    return formatUnits(value);
  }

  /** The minimum and the notes, the two small facts that do not get a figure of their own. */
  protected meta(product: ProductRow): string {
    const parts: string[] = [];
    if (product.minQuantity > 0) parts.push(`Mínimo ${formatUnits(product.minQuantity)} uds.`);
    if (product.notes) parts.push(product.notes);
    return parts.join(' · ');
  }

  protected leave(): void {
    if (this.form()?.dirty()) this.asking.set(true);
    else this.cancel();
  }

  /**
   * Back to the summary when there is one; otherwise (a new product) the sheet closes. The next edit
   * does not start with what was given up here.
   */
  protected cancel(): void {
    this.asking.set(false);
    this.given.update((times) => times + 1);
    this.state.set(this.row() ? 'peek' : 'closed');
  }
}
