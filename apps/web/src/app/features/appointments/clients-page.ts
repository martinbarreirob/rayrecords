import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DEFAULT_TIME_ZONE, todayIn, type AppointmentClient } from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { formatCents, shownLabel, telHref } from '../../core/format';
import { DATA_TABLE } from '../../core/ui/data-table/data-table';
import { TableColumns } from '../../core/ui/data-table/table-columns';
import { createTable } from '../../core/ui/data-table/table-model';
import { Icon } from '../../core/ui/icon';
import { PageHeader } from '../../core/ui/page-header';
import { ClientCard } from './client-card';
import { filterClients, visitLabel } from './clients-logic';

/**
 * «Clientes»: whoever has booked, put together from their appointments. There is nothing to add: a
 * client appears with their first appointment that carries a phone or an email.
 */
@Component({
  selector: 'app-clients-page',
  imports: [NgTemplateOutlet, FormsModule, DATA_TABLE, TableColumns, Icon, PageHeader, ClientCard],
  host: { class: 'page' },
  styles: `
    /* As tall as the space under the header: the table pages to fit, so nothing scrolls. */
    :host {
      display: flex;
      flex-direction: column;
      min-height: 100%;
      padding-bottom: var(--space-4);
    }

    .alert {
      margin-bottom: var(--space-3);
    }

    .who {
      display: grid;
      flex: 1 1 0;
      min-width: 0;

      > * {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .name {
        font-weight: 500;
      }

      small {
        font-size: var(--text-sm);
        line-height: 18px;
      }
    }
  `,
  template: `
    <app-page-header title="Clientes" eyebrow="Citas" [hideEyebrowOnMobile]="true" />

    @if (error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }

    <div class="list-toolbar">
      <label class="search">
        <app-icon name="search" />
        <span class="sr-only">Buscar clientes</span>
        <input
          class="input"
          type="search"
          autocomplete="off"
          enterkeyhint="search"
          placeholder="Buscar por nombre, teléfono, email o nota…"
          [ngModel]="query()"
          (ngModelChange)="query.set($event ?? '')"
        />
      </label>
      <span class="spacer"></span>
      <span class="shown muted" aria-live="polite">{{ shownLabel() }}</span>
      <app-table-columns [table]="table" />
    </div>

    <app-data-table
      label="Lista de clientes"
      loadingText="Cargando clientes…"
      pressable
      paged
      [resetOn]="query()"
      [table]="table"
      [rows]="visible()"
      [loading]="loading()"
      (rowPress)="openId.set($event.id)"
    >
      <ng-template [appCell]="table" column="name" let-row>
        <ng-container *ngTemplateOutlet="who; context: { $implicit: row }" />
      </ng-template>
      <ng-template [appCell]="table" column="phone" let-row>
        @if (row.phone) {
          <a [href]="tel(row.phone)" (click)="$event.stopPropagation()">{{ row.phone }}</a>
        } @else {
          <span class="muted">—</span>
        }
      </ng-template>
      <ng-template [appCell]="table" column="visits" let-row>{{ row.visits }}</ng-template>
      <ng-template [appCell]="table" column="missed" let-row>
        <span [class.muted]="!row.missed">{{ row.missed }}</span>
      </ng-template>
      <ng-template [appCell]="table" column="last" let-row>
        <span [class.muted]="!row.lastVisit">{{ row.lastVisit ? day(row.lastVisit) : '—' }}</span>
      </ng-template>
      <ng-template [appCell]="table" column="next" let-row>
        <span [class.muted]="!row.next">{{ nextLabel(row) || '—' }}</span>
      </ng-template>
      <ng-template [appCell]="table" column="spent" let-row>{{
        money(row.spentCents)
      }}</ng-template>

      <ng-template [appPhoneRow]="table" let-row>
        <ng-container *ngTemplateOutlet="who; context: { $implicit: row, phone: true }" />
        <span class="num muted">{{ row.visits === 1 ? '1 visita' : row.visits + ' visitas' }}</span>
      </ng-template>

      <ng-template appTableEmpty>
        @if (error()) {
          <p>No se han podido cargar los clientes.</p>
        } @else if (!clients().length) {
          <p>
            Todavía no hay clientes. Aparecen solos con su primera cita que lleve teléfono o email.
          </p>
        } @else {
          <p>Ningún cliente coincide con la búsqueda.</p>
          <button type="button" class="btn sm" (click)="query.set('')">Quitar búsqueda</button>
        }
      </ng-template>
    </app-data-table>

    <ng-template #who let-row let-phone="phone">
      <span class="who">
        <span class="name">{{ row.name }}</span>
        @if (phone && nextLabel(row)) {
          <small class="muted">Próxima: {{ nextLabel(row) }}</small>
        } @else if (row.note) {
          <small class="muted" [title]="row.note">{{ row.note }}</small>
        } @else if (phone && row.phone) {
          <small class="muted">{{ row.phone }}</small>
        }
      </span>
    </ng-template>

    @if (open(); as client) {
      <app-client-card
        [client]="client"
        (noted)="setNote(client.id, $event)"
        (erased)="remove(client.id)"
        (closed)="openId.set('')"
      />
    }
  `,
})
export class ClientsPage {
  private readonly api = inject(ApiClient);

  protected readonly money = formatCents;
  protected readonly tel = telHref;
  private readonly today = todayIn(DEFAULT_TIME_ZONE);

  protected readonly table = createTable<AppointmentClient>({
    id: 'appointment-clients',
    sort: { id: 'last', direction: 'desc' },
    resizable: true,
    columns: [
      {
        id: 'name',
        label: 'Nombre',
        width: 300,
        minWidth: 170,
        hideable: false,
        sort: (row) => row.name,
      },
      { id: 'phone', label: 'Teléfono', width: 170, minWidth: 116, sort: (row) => row.phone },
      {
        id: 'visits',
        label: 'Visitas',
        numeric: true,
        width: 110,
        minWidth: 92,
        sort: (row) => row.visits,
      },
      {
        id: 'missed',
        label: 'No vino',
        numeric: true,
        width: 110,
        minWidth: 92,
        sort: (row) => row.missed,
      },
      {
        id: 'last',
        label: 'Última visita',
        width: 150,
        minWidth: 120,
        sort: (row) => row.lastVisit,
      },
      {
        id: 'next',
        label: 'Próxima cita',
        width: 170,
        minWidth: 120,
        sort: (row) => row.next && `${row.next.date} ${row.next.time}`,
      },
      {
        id: 'spent',
        label: 'Gastado',
        numeric: true,
        width: 130,
        minWidth: 100,
        sort: (row) => row.spentCents,
      },
    ],
  });

  protected readonly clients = signal<readonly AppointmentClient[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly query = signal('');
  protected readonly visible = computed(() => filterClients(this.clients(), this.query()));
  protected readonly openId = signal('');
  protected readonly open = computed(() => this.clients().find(({ id }) => id === this.openId()));

  protected readonly shownLabel = computed(() =>
    this.loading()
      ? ''
      : shownLabel(this.visible().length, this.clients().length, 'cliente', 'clientes'),
  );

  constructor() {
    this.api.appointmentClients().subscribe({
      next: (clients) => {
        this.clients.set(clients);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(apiErrorMessage(error));
        this.loading.set(false);
      },
    });
  }

  protected day(date: string): string {
    return visitLabel(date, this.today);
  }

  protected nextLabel({ next }: AppointmentClient): string {
    return next ? `${this.day(next.date)}, ${next.time}` : '';
  }

  protected setNote(id: string, note: string): void {
    this.clients.update((all) => all.map((c) => (c.id === id ? { ...c, note } : c)));
  }

  protected remove(id: string): void {
    this.clients.update((all) => all.filter((c) => c.id !== id));
  }
}
