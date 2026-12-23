import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { Manufacturer, Product } from '@rayrecords/shared';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { forkJoin } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';
import { apiErrorMessage } from '../../../core/api/errors';
import { AddButton } from '../../../core/ui/add-button';
import { Dropdown } from '../../../core/ui/dropdown';
import { Icon } from '../../../core/ui/icon';
import { PageHeader } from '../../../core/ui/page-header';
import { NoticeService } from '../../../core/ui/notice.service';
import { ManufacturerDialog } from './manufacturer-dialog';
import { SupplierAvatar } from './supplier-avatar';
import {
  filterManufacturers,
  productsLabel,
  toManufacturerRows,
  type ManufacturerRow,
  withManufacturer,
} from './manufacturers-logic';

/**
 * Who the shop buys from ("proveedores" for the user): a searchable table with how many products
 * each one supplies and a way into its purchases. They are added and edited in a dialog.
 */
@Component({
  selector: 'app-manufacturers-page',
  imports: [
    FormsModule,
    RouterLink,
    ConfirmDialogModule,
    PageHeader,
    AddButton,
    Icon,
    Dropdown,
    SupplierAvatar,
    ManufacturerDialog,
  ],
  providers: [ConfirmationService],
  host: { class: 'page' },
  styleUrl: './manufacturers-page.scss',
  template: `
    <app-page-header title="Proveedores" eyebrow="Gestión" [hideEyebrowOnMobile]="true">
      <app-add-button label="Nuevo proveedor" (pressed)="openCreate()" />
    </app-page-header>

    @if (error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }

    <div class="toolbar">
      <label class="search">
        <span class="sr-only">Buscar proveedores</span>
        <input
          class="input"
          type="search"
          autocomplete="off"
          enterkeyhint="search"
          placeholder="Buscar por nombre, contacto, teléfono…"
          [ngModel]="query()"
          (ngModelChange)="query.set($event ?? '')"
        />
      </label>
      <span class="spacer"></span>
      <span class="shown muted" aria-live="polite">{{ shownLabel() }}</span>
    </div>

    <section class="list" aria-label="Lista de proveedores" [attr.aria-busy]="loading()">
      @if (loading() && !rows().length) {
        <p class="sr-only" role="status">Cargando proveedores…</p>
        <ul class="ghosts skel-in" aria-hidden="true">
          @for (width of ghostRows; track $index) {
            <li><span class="skeleton line" [style.width.%]="width"></span></li>
          }
        </ul>
      } @else if (visible().length) {
        <div class="table-scroll">
          <table class="table">
            <thead>
              <tr>
                <th scope="col">Nombre</th>
                <th scope="col" class="c-contact">Contacto</th>
                <th scope="col" class="c-phone">Teléfono</th>
                <th scope="col" class="c-email">Email</th>
                <th scope="col" class="num">Productos</th>
                <th scope="col" class="c-actions"><span class="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              @for (row of visible(); track row.id) {
                <tr>
                  <td class="c-name">
                    <span class="name-cell">
                      <app-supplier-avatar
                        size="sm"
                        [name]="row.name"
                        [color]="row.color"
                        [textColor]="row.textColor"
                      />
                      <span class="name-text">
                        <span class="name" [title]="row.notes ?? row.name">{{ row.name }}</span>
                        @if (row.taxId) {
                          <small class="muted">{{ row.taxId }}</small>
                        }
                      </span>
                    </span>
                  </td>
                  <td class="c-contact">{{ row.contact ?? '—' }}</td>
                  <td class="c-phone">
                    @if (row.phone) {
                      <a [href]="'tel:' + row.phone">{{ row.phone }}</a>
                    } @else {
                      —
                    }
                  </td>
                  <td class="c-email">
                    @if (row.email) {
                      <a [href]="'mailto:' + row.email">{{ row.email }}</a>
                    } @else {
                      —
                    }
                  </td>
                  <td class="num c-count">
                    @if (row.productCount) {
                      <a
                        routerLink="/gestion/stock"
                        [queryParams]="{ proveedor: row.id }"
                        [attr.aria-label]="'Ver en el stock: ' + products(row.productCount)"
                      >
                        {{ row.productCount }}
                      </a>
                    } @else {
                      <span class="muted">0</span>
                    }
                  </td>
                  <td class="c-actions">
                    <app-dropdown
                      buttonClass="btn ghost icon"
                      align="end"
                      [label]="'Opciones: ' + row.name"
                    >
                      <app-icon trigger name="dots" />
                      <div panel class="dd-menu" role="menu" [attr.aria-label]="row.name">
                        <a
                          data-pick
                          role="menuitem"
                          class="dd-opt"
                          routerLink="/gestion/compras"
                          [queryParams]="{ proveedor: row.id }"
                        >
                          <app-icon name="receipt" /> Ver compras
                        </a>
                        <button
                          type="button"
                          data-pick
                          role="menuitem"
                          class="dd-opt"
                          (click)="openEdit(row)"
                        >
                          <app-icon name="pencil" /> Editar
                        </button>
                        <button
                          type="button"
                          data-pick
                          role="menuitem"
                          class="dd-opt danger"
                          (click)="remove(row)"
                        >
                          <app-icon name="trash" /> Eliminar
                        </button>
                      </div>
                    </app-dropdown>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else if (!rows().length) {
        <p class="empty">
          Todavía no hay proveedores. Añade el primero con «Nuevo proveedor» para asignarle
          productos y registrar sus compras.
        </p>
      } @else {
        <p class="empty">
          Ningún proveedor coincide con la búsqueda.
          <button type="button" class="btn sm" (click)="query.set('')">Quitar búsqueda</button>
        </p>
      }
    </section>

    <app-manufacturer-dialog
      [open]="editorOpen()"
      [manufacturer]="editing()"
      (saved)="onSaved($event)"
      (closed)="editorOpen.set(false)"
    />
    <p-confirmdialog />
  `,
})
export class ManufacturersPage {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);
  private readonly confirmation = inject(ConfirmationService);

  protected readonly products = productsLabel;
  protected readonly ghostRows = [72, 58, 80, 64, 76, 54];

  private readonly manufacturers = signal<Manufacturer[]>([]);
  private readonly stock = signal<Product[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly query = signal('');

  protected readonly editorOpen = signal(false);
  protected readonly editing = signal<Manufacturer | null>(null);

  protected readonly rows = computed(() => toManufacturerRows(this.manufacturers(), this.stock()));
  protected readonly visible = computed(() => filterManufacturers(this.rows(), this.query()));

  protected readonly shownLabel = computed(() => {
    if (this.loading() && !this.rows().length) return '';
    const total = this.rows().length;
    const shown = this.visible().length;
    const noun = total === 1 ? 'proveedor' : 'proveedores';
    return shown === total ? `${total} ${noun}` : `${shown} de ${total} ${noun}`;
  });

  constructor() {
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    forkJoin({
      manufacturers: this.api.manufacturers(),
      products: this.api.products(),
    }).subscribe({
      next: ({ manufacturers, products }) => {
        this.manufacturers.set(manufacturers);
        this.stock.set(products);
        this.error.set('');
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(apiErrorMessage(error));
        this.loading.set(false);
      },
    });
  }

  protected openCreate(): void {
    if (this.editorOpen()) return;
    this.editing.set(null);
    this.editorOpen.set(true);
  }

  protected openEdit(row: ManufacturerRow): void {
    this.editing.set(this.manufacturers().find(({ id }) => id === row.id) ?? null);
    this.editorOpen.set(true);
  }

  /** Shows the saved manufacturer at once, without waiting for a reload. */
  protected onSaved(saved: Manufacturer): void {
    this.manufacturers.update((manufacturers) => withManufacturer(manufacturers, saved));
    this.error.set('');
    this.editorOpen.set(false);
  }

  protected remove(row: ManufacturerRow): void {
    const products =
      row.productCount === 0
        ? ''
        : row.productCount === 1
          ? ' Su producto se quedará sin proveedor.'
          : ` Sus ${row.productCount} productos se quedarán sin proveedor.`;
    this.confirmation.confirm({
      header: 'Eliminar proveedor',
      message: `¿Eliminar «${row.name}»?${products} Sus compras se conservan con su nombre. No se puede deshacer.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Eliminar',
      rejectLabel: 'Cancelar',
      rejectButtonProps: { severity: 'secondary', outlined: true },
      accept: () =>
        this.api.deleteManufacturer(row.id).subscribe({
          next: () => {
            this.manufacturers.update((manufacturers) =>
              manufacturers.filter(({ id }) => id !== row.id),
            );
            // Its products stay in the stock, without a manufacturer.
            this.stock.update((products) =>
              products.map((product) =>
                product.manufacturerId === row.id ? { ...product, manufacturerId: null } : product,
              ),
            );
            this.error.set('');
            this.notices.done(`Proveedor «${row.name}» eliminado.`);
          },
          error: (error: unknown) => this.error.set(apiErrorMessage(error)),
        }),
    });
  }
}
