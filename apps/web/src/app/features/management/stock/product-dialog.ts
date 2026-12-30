import { Component, input, output, viewChild } from '@angular/core';
import { CardModal } from '../../../core/ui/card-modal';
import type { Manufacturer, Product, StockCategory } from '@rayrecords/shared';
import { ProductForm } from './product-form';

/**
 * Creates a product or edits an existing one, in a dialog around the shared `ProductForm`. It
 * notifies with `saved`. With unsaved changes a click outside does not close it. A phone has the
 * bottom sheet instead (`ProductSheet`).
 */
@Component({
  selector: 'app-product-dialog',
  imports: [CardModal, ProductForm],
  template: `
    <app-card-modal
      [heading]="product() ? 'Editar producto' : 'Nuevo producto'"
      [open]="open()"
      [guarded]="!!form()?.dirty()"
      (shown)="form()?.focusName()"
      [error]="form()?.error() || ''"
      [saveLabel]="product() ? 'Guardar' : 'Añadir producto'"
      saveForm="product-form"
      [saveDisabled]="!!form()?.saving()"
      (closed)="closed.emit()"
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
    </app-card-modal>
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
