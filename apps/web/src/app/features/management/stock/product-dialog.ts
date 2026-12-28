import { Component, input, output, viewChild } from '@angular/core';
import type { Manufacturer, Product, StockCategory } from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { ProductForm } from './product-form';

/**
 * Creates a product or edits an existing one, in a dialog around the shared `ProductForm`. It
 * notifies with `saved`. With unsaved changes a click outside does not close it. A phone has the
 * bottom sheet instead (`ProductSheet`).
 */
@Component({
  selector: 'app-product-dialog',
  imports: [DialogModule, ProductForm],
  template: `
    <p-dialog
      [header]="product() ? 'Editar producto' : 'Nuevo producto'"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      (onShow)="form()?.focusName()"
      [modal]="true"
      [draggable]="false"
      [dismissableMask]="!form()?.dirty()"
      [closeOnEscape]="!form()?.nestedOpen()"
      [style]="{ width: 'min(640px, 94vw)' }"
      styleClass="product-dialog"
    >
      <app-product-form
        [product]="product()"
        [categories]="categories()"
        [manufacturers]="manufacturers()"
        [vatRates]="vatRates()"
        [resetOn]="open()"
        (saved)="saved.emit($event)"
        (categoryCreated)="categoryCreated.emit($event)"
        (manufacturerCreated)="manufacturerCreated.emit($event)"
      />

      <ng-template #footer>
        <div class="dialog-foot">
          @if (form()?.error(); as message) {
            <p class="alert" role="alert">{{ message }}</p>
          }
          <button type="button" class="btn" (click)="closed.emit()">Cancelar</button>
          <button
            type="submit"
            form="product-form"
            class="btn primary"
            [disabled]="form()?.saving()"
          >
            {{ product() ? 'Guardar' : 'Añadir producto' }}
          </button>
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class ProductDialog {
  readonly open = input(false);
  /** Product to edit; `null` creates a new one. */
  readonly product = input<Product | null>(null);
  readonly categories = input.required<StockCategory[]>();
  readonly manufacturers = input<Manufacturer[]>([]);
  readonly vatRates = input<readonly number[]>([]);

  readonly saved = output<Product>();
  readonly categoryCreated = output<StockCategory>();
  readonly manufacturerCreated = output<Manufacturer>();
  readonly closed = output<void>();

  protected readonly form = viewChild(ProductForm);
}
