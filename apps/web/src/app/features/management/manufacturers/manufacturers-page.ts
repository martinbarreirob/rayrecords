import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { Manufacturer, Product } from '@rayrecords/shared';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialog } from '../../../core/ui/confirm-dialog';
import { forkJoin } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';
import { AuthStore } from '../../../core/auth/auth.store';
import { IfCan } from '../../../core/auth/if-can';
import { apiErrorMessage } from '../../../core/api/errors';
import { shownLabel } from '../../../core/format';
import { AddButton } from '../../../core/ui/add-button';
import { DATA_TABLE } from '../../../core/ui/data-table/data-table';
import { TableColumns } from '../../../core/ui/data-table/table-columns';
import { createTable } from '../../../core/ui/data-table/table-model';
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
import { dangerQuestion } from '../../../core/ui/confirmations';

/**
 * Who the shop buys from ("proveedores" for the user): a searchable table with how many products
 * each one supplies and a way into its purchases. They are added and edited in a dialog.
 */
@Component({
  selector: 'app-manufacturers-page',
  imports: [
    IfCan,
    NgTemplateOutlet,
    FormsModule,
    RouterLink,
    ConfirmDialog,
    PageHeader,
    AddButton,
    Icon,
    Dropdown,
    DATA_TABLE,
    TableColumns,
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

    <div class="list-toolbar">
      <label class="search">
        <app-icon name="search" />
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
      <app-table-columns [table]="table" />
    </div>

    <app-data-table
      label="Lista de proveedores"
      loadingText="Cargando proveedores…"
      [table]="table"
      [rows]="visible()"
      [loading]="loading()"
    >
      <ng-template [appCell]="table" column="name" let-row>
        <span class="supplier">
          <ng-container *ngTemplateOutlet="supplier; context: { $implicit: row }" />
        </span>
      </ng-template>
      <ng-template [appCell]="table" column="contact" let-row>
        <span class="muted">{{ row.contact ?? '—' }}</span>
      </ng-template>
      <ng-template [appCell]="table" column="phone" let-row>
        @if (row.phone) {
          <a [href]="'tel:' + row.phone">{{ row.phone }}</a>
        } @else {
          <span class="muted">—</span>
        }
      </ng-template>
      <ng-template [appCell]="table" column="email" let-row>
        @if (row.email) {
          <a [href]="'mailto:' + row.email" [title]="row.email">{{ row.email }}</a>
        } @else {
          <span class="muted">—</span>
        }
      </ng-template>
      <ng-template [appCell]="table" column="count" let-row>
        <ng-container *ngTemplateOutlet="count; context: { $implicit: row }" />
      </ng-template>
      <ng-template [appRowActions]="table" let-row>
        <ng-container *ngTemplateOutlet="menu; context: { $implicit: row }" />
      </ng-template>

      <ng-template [appPhoneRow]="table" let-row>
        <ng-container *ngTemplateOutlet="supplier; context: { $implicit: row, call: true }" />
        <ng-container *ngTemplateOutlet="count; context: { $implicit: row }" />
        <ng-container *ngTemplateOutlet="menu; context: { $implicit: row }" />
      </ng-template>

      <ng-template appTableEmpty>
        @if (error()) {
          <p>No se han podido cargar los proveedores.</p>
        } @else if (!rows().length) {
          <p>
            Todavía no hay proveedores. Añade el primero con «Nuevo proveedor» para asignarle
            productos y registrar sus compras.
          </p>
        } @else {
          <p>Ningún proveedor coincide con la búsqueda.</p>
          <button type="button" class="btn sm" (click)="query.set('')">Quitar búsqueda</button>
        }
      </ng-template>
    </app-data-table>

    <ng-template #supplier let-row let-call="call">
      <app-supplier-avatar [name]="row.name" [color]="row.color" [textColor]="row.textColor" />
      <span class="who">
        <span class="name" [title]="row.notes ?? row.name">{{ row.name }}</span>
        @if (row.taxId) {
          <small class="muted">{{ row.taxId }}</small>
        }
        @if (call && row.phone) {
          <a class="call" [href]="'tel:' + row.phone">{{ row.phone }}</a>
        }
      </span>
    </ng-template>

    <ng-template #count let-row>
      @if (row.productCount) {
        <a
          class="count"
          [routerLink]="auth.link('/gestion/stock')"
          [queryParams]="{ proveedor: row.id }"
          [attr.aria-label]="
            (auth.can('management.stock') ? 'Ver en el stock: ' : '') + products(row.productCount)
          "
          >{{ row.productCount }}</a
        >
      } @else {
        <span class="count muted">0</span>
      }
    </ng-template>

    <ng-template #menu let-row>
      <app-dropdown buttonClass="btn ghost icon sm" align="end" [label]="'Opciones: ' + row.name">
        <app-icon trigger name="dots" />
        <div panel class="dd-menu" role="menu" [attr.aria-label]="row.name">
          <a
            *appIfCan="'/gestion/compras'"
            data-pick
            role="menuitem"
            class="dd-opt"
            routerLink="/gestion/compras"
            [queryParams]="{ proveedor: row.id }"
          >
            Ver compras <app-icon name="receipt" />
          </a>
          <button type="button" data-pick role="menuitem" class="dd-opt" (click)="openEdit(row)">
            Editar <app-icon name="pencil" />
          </button>
          <button
            type="button"
            data-pick
            role="menuitem"
            class="dd-opt danger"
            (click)="remove(row)"
          >
            Eliminar <app-icon name="trash" />
          </button>
        </div>
      </app-dropdown>
    </ng-template>

    @defer (when editorOpen(); prefetch on idle) {
      <app-manufacturer-dialog
        [open]="editorOpen()"
        [manufacturer]="editing()"
        (saved)="onSaved($event)"
        (closed)="editorOpen.set(false)"
      />
    }
    @defer (on idle) {
      <app-confirm-dialog />
    }
  `,
})
export class ManufacturersPage {
  private readonly api = inject(ApiClient);
  protected readonly auth = inject(AuthStore);
  private readonly notices = inject(NoticeService);
  private readonly confirmation = inject(ConfirmationService);

  protected readonly products = productsLabel;

  protected readonly table = createTable<ManufacturerRow>({
    id: 'manufacturers',
    sort: { id: 'name', direction: 'asc' },
    resizable: true,
    columns: [
      {
        id: 'name',
        label: 'Nombre',
        width: 354,
        minWidth: 170,
        hideable: false,
        sort: (row) => row.name,
      },
      {
        id: 'contact',
        label: 'Contacto',
        width: 195,
        minWidth: 100,
        sort: (row) => row.contact,
      },
      { id: 'phone', label: 'Teléfono', width: 182, minWidth: 116, sort: (row) => row.phone },
      { id: 'email', label: 'Email', width: 370, minWidth: 96, sort: (row) => row.email },
      {
        id: 'count',
        label: 'Productos',
        numeric: true,
        width: 130,
        minWidth: 106,
        sort: (row) => row.productCount,
      },
    ],
  });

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
    return shownLabel(this.visible().length, this.rows().length, 'proveedor', 'proveedores');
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
    this.confirmation.confirm(
      dangerQuestion({
        header: 'Eliminar proveedor',
        message: `¿Eliminar «${row.name}»?${products} Sus compras se conservan con su nombre. No se puede deshacer.`,
        acceptLabel: 'Eliminar',
        accept: () =>
          this.api.deleteManufacturer(row.id).subscribe({
            next: () => {
              this.manufacturers.update((manufacturers) =>
                manufacturers.filter(({ id }) => id !== row.id),
              );
              // Its products stay in the stock, without a manufacturer.
              this.stock.update((products) =>
                products.map((product) =>
                  product.manufacturerId === row.id
                    ? { ...product, manufacturerId: null }
                    : product,
                ),
              );
              this.error.set('');
              this.notices.done(`Proveedor «${row.name}» eliminado.`);
            },
            error: (error: unknown) => this.error.set(apiErrorMessage(error)),
          }),
      }),
    );
  }
}
