import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  extrasNote,
  hasEverything,
  SERVICE_IDS,
  SERVICE_LABELS,
  sectionsSummary,
  type AdminUserDetail,
  type AdminUserSummary,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { formatDateTime, shownLabel } from '../../core/format';
import { AddButton } from '../../core/ui/add-button';
import { DATA_TABLE } from '../../core/ui/data-table/data-table';
import { TableColumns } from '../../core/ui/data-table/table-columns';
import { createTable } from '../../core/ui/data-table/table-model';
import { FilterMenu } from '../../core/ui/filter-menu';
import { Icon } from '../../core/ui/icon';
import { PageHeader } from '../../core/ui/page-header';
import { ROLE_LABELS, shownName } from '../../core/user-name';
import { NewUserDialog } from './new-user-dialog';
import {
  NO_FILTERS,
  STATUS_FILTERS,
  filterUsers,
  indexUsers,
  statusBadges,
  statusFilterOf,
  type UserFilters,
} from './users-logic';

/**
 * «Usuarios» of the administration: every account in a table whose columns are chosen, with a search
 * and filters by role, state and service. New accounts are created in a dialog; each row opens the
 * user's page.
 */
@Component({
  selector: 'app-users-page',
  imports: [
    FormsModule,
    RouterLink,
    Icon,
    PageHeader,
    AddButton,
    DATA_TABLE,
    TableColumns,
    FilterMenu,
    NewUserDialog,
  ],
  host: { class: 'page' },
  styles: `
    .alert {
      margin-bottom: var(--space-3);
    }

    .list-toolbar {
      --search-width: 480px;
    }

    /* The whole row opens the user; the name is a link for the keyboard and a new tab. */
    .name {
      color: inherit;
      font-weight: 500;
    }

    .badges {
      display: inline-flex;
      gap: var(--space-1);
    }
  `,
  template: `
    <app-page-header title="Usuarios" eyebrow="Administración" [hideEyebrowOnMobile]="true">
      <app-add-button label="Nuevo usuario" (pressed)="dialogOpen.set(true)" />
    </app-page-header>

    @if (error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }

    <div class="list-toolbar">
      <label class="search">
        <app-icon name="search" />
        <span class="sr-only">Buscar usuarios</span>
        <input
          class="input"
          type="search"
          autocomplete="off"
          enterkeyhint="search"
          placeholder="Buscar por nombre, usuario, correo…"
          [ngModel]="filters().q"
          (ngModelChange)="patch({ q: $event ?? '' })"
        />
      </label>
      <app-filter-menu [count]="filterCount()" (cleared)="clearFilters()">
        <div class="field">
          <label for="users-role">Rol</label>
          <select
            id="users-role"
            class="select"
            [ngModel]="filters().role ?? ''"
            (ngModelChange)="patch({ role: $event || null })"
          >
            <option value="">Todos</option>
            <option value="admin">{{ roleLabels.admin }}</option>
            <option value="user">{{ roleLabels.user }}</option>
          </select>
        </div>
        <div class="field">
          <label for="users-status">Estado</label>
          <select
            id="users-status"
            class="select"
            [ngModel]="filters().status ?? ''"
            (ngModelChange)="patch({ status: $event || null })"
          >
            <option value="">Todos</option>
            @for (option of statusFilters; track option.id) {
              <option [value]="option.id">{{ option.label }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="users-service">Servicio</label>
          <select
            id="users-service"
            class="select"
            [ngModel]="filters().service ?? ''"
            (ngModelChange)="patch({ service: $event || null })"
          >
            <option value="">Todos</option>
            @for (service of serviceIds; track service) {
              <option [value]="service">{{ serviceLabels[service] }}</option>
            }
          </select>
        </div>
      </app-filter-menu>
      <span class="spacer"></span>
      <span class="shown muted" aria-live="polite">{{ shown() }}</span>
      <app-table-columns [table]="table" />
    </div>

    <app-data-table
      label="Lista de usuarios"
      loadingText="Cargando usuarios…"
      pressable
      [table]="table"
      [rows]="visible()"
      [loading]="loading()"
      (rowPress)="openRow($event)"
    >
      <ng-template [appCell]="table" column="name" let-user>
        <a class="name" [routerLink]="['/admin/usuarios', user.id]">{{ name(user) }}</a>
      </ng-template>
      <ng-template [appCell]="table" column="username" let-user>{{ user.username }}</ng-template>
      <ng-template [appCell]="table" column="email" let-user>{{ user.email ?? '—' }}</ng-template>
      <ng-template [appCell]="table" column="phone" let-user>{{ user.phone ?? '—' }}</ng-template>
      <ng-template [appCell]="table" column="role" let-user>{{
        roleLabels[user.role]
      }}</ng-template>
      <ng-template [appCell]="table" column="services" let-user>
        <span [title]="services(user)">{{ services(user) }}</span>
      </ng-template>
      <ng-template [appCell]="table" column="status" let-user>
        <span class="badges">
          @for (badge of badges(user); track badge.label) {
            <span [class]="'badge ' + badge.tone">{{ badge.label }}</span>
          }
        </span>
      </ng-template>
      <ng-template [appCell]="table" column="login" let-user>
        @if (user.lastLoginAt) {
          {{ when(user.lastLoginAt) }}
        } @else {
          <span class="muted">Nunca</span>
        }
      </ng-template>

      <ng-template [appPhoneRow]="table" let-user>
        <span class="ph">
          <span class="ph-name truncate">{{ name(user) }}</span>
          <span [class]="'badge ' + badges(user)[0]!.tone">{{ badges(user)[0]!.label }}</span>
          <span class="ph-more muted truncate"
            >{{ roleLabels[user.role] }} · {{ services(user) }}</span
          >
        </span>
      </ng-template>

      <ng-template appTableEmpty>
        @if (users().length) {
          <strong>Ningún usuario coincide con la búsqueda.</strong>
          <button type="button" class="btn" (click)="clearFilters()">Quitar filtros</button>
        } @else {
          <strong>Todavía no hay usuarios.</strong>
        }
      </ng-template>
    </app-data-table>

    @if (dialogOpen()) {
      <app-new-user-dialog (created)="onCreated($event)" (closed)="dialogOpen.set(false)" />
    }
  `,
})
export class UsersPage {
  private readonly api = inject(ApiClient);
  /** `?estado=`: opens the table filtered by a state (the admin notice of password requests). */
  readonly estado = input<string>();
  private readonly router = inject(Router);

  protected readonly roleLabels = ROLE_LABELS;
  protected readonly serviceLabels = SERVICE_LABELS;
  protected readonly serviceIds = SERVICE_IDS;
  protected readonly statusFilters = STATUS_FILTERS;
  protected readonly badges = statusBadges;
  protected readonly when = formatDateTime;
  protected readonly name = shownName;

  protected readonly users = signal<AdminUserSummary[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly filters = signal<UserFilters>(NO_FILTERS);
  protected readonly dialogOpen = signal(false);

  /** With no order chosen the administrators go first (`indexUsers`). */
  protected readonly table = createTable<AdminUserSummary>({
    id: 'users',
    resizable: true,
    columns: [
      {
        id: 'name',
        label: 'Nombre',
        width: 220,
        minWidth: 130,
        hideable: false,
        sort: shownName,
      },
      { id: 'username', label: 'Usuario', width: 140, minWidth: 90, sort: (u) => u.username },
      { id: 'email', label: 'Correo', width: 230, minWidth: 110, sort: (u) => u.email },
      { id: 'phone', label: 'Teléfono', width: 160, minWidth: 110, hidden: true },
      {
        id: 'role',
        label: 'Rol',
        width: 140,
        minWidth: 100,
        sort: (user) => ROLE_LABELS[user.role],
      },
      { id: 'services', label: 'Servicios', width: 220, minWidth: 100 },
      {
        id: 'status',
        label: 'Estado',
        width: 230,
        // «Debe cambiar contraseña» whole.
        minWidth: 204,
        sort: (user) => statusBadges(user)[0]!.label,
      },
      {
        id: 'login',
        label: 'Último acceso',
        width: 180,
        minWidth: 126,
        descFirst: true,
        sort: (user) => user.lastLoginAt,
      },
    ],
  });

  /** Sorted and folded once per list: typing in the search only filters. */
  private readonly indexed = computed(() => indexUsers(this.users()));
  protected readonly visible = computed(() => filterUsers(this.indexed(), this.filters()));
  protected readonly filterCount = computed(() => {
    const { role, status, service } = this.filters();
    return [role, status, service].filter(Boolean).length;
  });
  protected readonly shown = computed(() => {
    if (this.loading() && !this.users().length) return '';
    return shownLabel(this.visible().length, this.users().length, 'usuario', 'usuarios');
  });

  constructor() {
    this.api.adminUsers().subscribe({
      next: (users) => {
        this.users.set(users);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(apiErrorMessage(error, 'No se pudieron cargar los usuarios.'));
        this.loading.set(false);
      },
    });
  }

  /**
   * `?estado=` applies its filter every time the address asks for one: the component stays when only
   * the query changes (the notice's link while the table is already on view).
   */
  private readonly applyAddressFilter = effect(() => {
    const status = statusFilterOf(this.estado());
    if (status) untracked(() => this.patch({ status }));
  });

  protected patch(changes: Partial<UserFilters>): void {
    this.filters.update((filters) => ({ ...filters, ...changes }));
  }

  protected clearFilters(): void {
    this.filters.set(NO_FILTERS);
  }

  /** What the user may use, in words, with the sections of a service they have in part. */
  protected services(user: AdminUserSummary): string {
    if (hasEverything(user.sections)) return `Todos${extrasNote(user.sections)}`;
    return sectionsSummary(user.sections).join(', ') || '—';
  }

  /** The new user shows in the table at once, without reloading it. */
  protected onCreated(user: AdminUserDetail): void {
    this.users.update((users) => [...users.filter(({ id }) => id !== user.id), user]);
  }

  /** A click that ends a text selection is left alone; the link of the name takes its own. */
  protected openRow(user: AdminUserSummary): void {
    if (document.getSelection()?.toString()) return;
    void this.router.navigate(['/admin/usuarios', user.id]);
  }
}
