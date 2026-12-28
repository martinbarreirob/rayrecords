import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AUDIT_ACTIONS,
  AUDIT_ACTION_LABELS,
  type AdminUserSummary,
  type AuditEvent,
} from '@rayrecords/shared';
import type { Subscription } from 'rxjs';
import { ApiClient, type AuditFilters } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { DateField } from '../../core/ui/date-field';
import { FilterMenu } from '../../core/ui/filter-menu';
import { PageHeader } from '../../core/ui/page-header';
import { shownName } from '../../core/user-name';
import { AuditTable } from './audit-table';
import { sortUsers } from './users-logic';

interface ActivityFilters {
  userId: string;
  action: string;
  from: string;
  to: string;
}

const NO_FILTERS: ActivityFilters = { userId: '', action: '', from: '', to: '' };

/** The filters as the API takes them: empty ones left out. */
export function auditQuery(filters: ActivityFilters, before?: string): AuditFilters {
  return {
    ...(filters.userId && { userId: filters.userId }),
    ...(filters.action && { action: filters.action }),
    ...(filters.from && { from: filters.from }),
    ...(filters.to && { to: filters.to }),
    ...(before && { before }),
  };
}

/**
 * «Actividad» of the administration: the audit log, newest first, filtered by user (as actor or
 * target), action and dates. A page at a time; «Cargar más» brings the older ones.
 * `?usuario=<id>` opens it filtered by that user (the user page links here).
 */
@Component({
  selector: 'app-audit-page',
  imports: [FormsModule, DateField, FilterMenu, PageHeader, AuditTable],
  host: { class: 'page' },
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    .toolbar {
      margin-bottom: var(--space-4);
    }

    .alert {
      margin-bottom: var(--space-3);
    }

    .more {
      display: flex;
      justify-content: center;
      margin-top: var(--gap);
    }

    @include bp.below(tablet) {
      .more .btn {
        width: 100%;
      }
    }
  `,
  template: `
    <app-page-header title="Actividad" eyebrow="Administración" [hideEyebrowOnMobile]="true" />

    <div class="toolbar">
      <app-filter-menu [count]="filterCount()" (cleared)="clear()">
        <div class="field">
          <label for="audit-user">Usuario</label>
          <select
            id="audit-user"
            class="select"
            name="userId"
            [ngModel]="filters().userId"
            (ngModelChange)="patch({ userId: $event ?? '' })"
          >
            <option value="">Todos</option>
            @for (user of users(); track user.id) {
              <option [value]="user.id">{{ name(user) }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="audit-action">Acción</label>
          <select
            id="audit-action"
            class="select"
            name="action"
            [ngModel]="filters().action"
            (ngModelChange)="patch({ action: $event ?? '' })"
          >
            <option value="">Todas</option>
            @for (action of actions; track action) {
              <option [value]="action">{{ actionLabels[action] }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="audit-from">Desde</label>
          <app-date-field
            inputId="audit-from"
            [max]="filters().to"
            [value]="filters().from"
            (valueChange)="patch({ from: $event })"
          />
        </div>
        <div class="field">
          <label for="audit-to">Hasta</label>
          <app-date-field
            inputId="audit-to"
            [min]="filters().from"
            [value]="filters().to"
            (valueChange)="patch({ to: $event })"
          />
        </div>
      </app-filter-menu>
    </div>

    @if (error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }

    <section aria-label="Registro de actividad" [attr.aria-busy]="loading()">
      @if (events().length) {
        <app-audit-table [events]="events()" />
      } @else if (loading()) {
        <p class="empty" role="status">Cargando la actividad…</p>
      } @else {
        <p class="empty">No hay actividad con estos filtros.</p>
      }
    </section>

    @if (nextCursor()) {
      <div class="more">
        <button type="button" class="btn load-more" [disabled]="loading()" (click)="loadMore()">
          {{ loading() ? 'Cargando…' : 'Cargar más' }}
        </button>
      </div>
    }
  `,
})
export class AuditPage {
  private readonly api = inject(ApiClient);

  /** `?usuario=` from the address: the user to filter by. */
  readonly usuario = input<string>();

  protected readonly actions = AUDIT_ACTIONS;
  protected readonly actionLabels = AUDIT_ACTION_LABELS;
  protected readonly name = shownName;
  protected readonly users = signal<AdminUserSummary[]>([]);
  protected readonly filters = signal<ActivityFilters>(NO_FILTERS);
  protected readonly events = signal<AuditEvent[]>([]);
  protected readonly nextCursor = signal<string | undefined>(undefined);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  private request: Subscription | undefined;

  constructor() {
    this.api.adminUsers().subscribe({
      next: (users) => this.users.set(sortUsers(users)),
      error: () => this.users.set([]),
    });
    effect(() => {
      const userId = this.usuario() ?? '';
      untracked(() => {
        this.filters.set({ ...NO_FILTERS, userId });
        this.load();
      });
    });
  }

  protected readonly filterCount = computed(
    () => Object.values(this.filters()).filter((value) => value !== '').length,
  );

  protected patch(changes: Partial<ActivityFilters>): void {
    this.filters.update((filters) => ({ ...filters, ...changes }));
    this.load();
  }

  protected clear(): void {
    this.filters.set(NO_FILTERS);
    this.load();
  }

  /** The first page for the filters on screen; an older request still on its way is dropped. */
  private load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set('');
    this.request = this.api.audit(auditQuery(this.filters())).subscribe({
      next: (page) => {
        this.events.set(page.events);
        this.nextCursor.set(page.nextCursor);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.events.set([]);
        this.nextCursor.set(undefined);
        this.error.set(apiErrorMessage(error, 'No se pudo cargar la actividad.'));
        this.loading.set(false);
      },
    });
  }

  protected loadMore(): void {
    const cursor = this.nextCursor();
    if (!cursor || this.loading()) return;
    this.loading.set(true);
    this.request = this.api.audit(auditQuery(this.filters(), cursor)).subscribe({
      next: (page) => {
        this.events.update((events) => [...events, ...page.events]);
        this.nextCursor.set(page.nextCursor);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(apiErrorMessage(error, 'No se pudo cargar más actividad.'));
        this.loading.set(false);
      },
    });
  }
}
