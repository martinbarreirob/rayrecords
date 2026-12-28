import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  DEFAULT_TIME_ZONE,
  EVENTS_LIST_NAME,
  todayIn,
  type CalendarEvent,
} from '@rayrecords/shared';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { RefreshBus } from '../../core/refresh';
import { AddButton } from '../../core/ui/add-button';
import { FitViewport } from '../../core/ui/fit-viewport';
import { Icon } from '../../core/ui/icon';
import { PageHeader } from '../../core/ui/page-header';
import { NoticeService } from '../../core/ui/notice.service';
import { EventDialog } from '../calendar/event-dialog';
import { formatDay } from '../expenses/movements-logic';
import { eventsCountText, filterEvents, sortEvents } from './events-logic';
import { dangerQuestion } from '../../core/ui/confirmations';

/** What the dialog needs of an event it edits. */
interface EditedEvent {
  id: string;
  title: string;
  dueDate: string;
  time?: string;
}

/**
 * The locked «Eventos» list: every event of the calendar in one place, to look up, add, edit and
 * delete. It is a view over the same events the calendar draws, so a change here shows there.
 */
@Component({
  selector: 'app-events-page',
  imports: [
    FormsModule,
    ConfirmDialogModule,
    EventDialog,
    AddButton,
    PageHeader,
    FitViewport,
    Icon,
  ],
  providers: [ConfirmationService],
  styles: `
    @use '../../core/ui/fit-viewport';
    @use '../../core/ui/breakpoints' as bp;

    .toolbar {
      margin-bottom: var(--space-4);
    }

    .search {
      width: min(320px, 100%);
    }

    /* Never taller than the window: the events scroll inside their group, not the page. */
    .rows {
      @include fit-viewport.capped(180px);
      overflow: hidden auto;
      border-radius: var(--radius-container);
    }

    .c-check {
      width: 44px;
    }

    .check {
      display: block;
    }

    /* On a phone the date goes under the title. */
    .t-when {
      display: none;
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .c-when {
      width: 1%;
      color: var(--muted);
      white-space: nowrap;
    }

    .c-actions {
      width: 1%;
      white-space: nowrap;
      text-align: right;
    }

    .done .t {
      color: var(--muted);
      text-decoration: line-through;
    }

    @include bp.below(tablet) {
      .search {
        width: 100%;
      }

      .c-when {
        display: none;
      }

      .t-when {
        display: block;
      }

      .c-actions {
        padding-left: 0;
      }
    }
  `,
  template: `
    <div class="page">
      <app-page-header [title]="name" [eyebrow]="summary()" crumb="Listas" crumbLink="/listas">
        <app-add-button label="Nuevo evento" (pressed)="openCreate()" />
      </app-page-header>

      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }

      <div class="toolbar" role="search">
        <label class="search">
          <app-icon name="search" />
          <input
            class="input"
            type="search"
            autocomplete="off"
            placeholder="Buscar un evento…"
            aria-label="Buscar un evento"
            [ngModel]="query()"
            (ngModelChange)="query.set($event)"
          />
        </label>
      </div>

      @if (events() === null) {
        <p class="sr-only" role="status">Cargando los eventos…</p>
      } @else if (rows().length) {
        <section class="rows" aria-label="Eventos" appFitViewport>
          <table class="table">
            <thead class="sr-only">
              <tr>
                <th scope="col">Hecho</th>
                <th scope="col">Evento</th>
                <th scope="col">Fecha</th>
                <th scope="col">Acciones</th>
              </tr>
            </thead>
            <tbody>
              @for (event of rows(); track event.id) {
                <tr [class.done]="event.doneAt">
                  <td class="c-check">
                    <input
                      #check
                      type="checkbox"
                      class="check"
                      [attr.aria-label]="'Hecho: ' + event.title"
                      [checked]="!!event.doneAt"
                      (change)="toggleDone(event, check.checked)"
                    />
                  </td>
                  <td>
                    <span class="t">{{ event.title }}</span>
                    <span class="t-when">{{ when(event) }}</span>
                  </td>
                  <td class="c-when num">{{ when(event) }}</td>
                  <td class="c-actions">
                    <button
                      type="button"
                      class="btn icon ghost"
                      [attr.aria-label]="'Editar: ' + event.title"
                      (click)="openEdit(event)"
                    >
                      <app-icon name="pencil" />
                    </button>
                    <button
                      type="button"
                      class="btn icon ghost"
                      [attr.aria-label]="'Eliminar: ' + event.title"
                      (click)="confirmRemove(event)"
                    >
                      <app-icon name="trash" />
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </section>
      } @else {
        <p class="empty">
          {{
            query().trim()
              ? 'Ningún evento coincide con la búsqueda.'
              : 'Todavía no hay eventos. Añade el primero con «Nuevo evento».'
          }}
        </p>
      }
    </div>

    <app-event-dialog
      [open]="dialogOpen()"
      [event]="editing()"
      [defaultDate]="today()"
      (saved)="onSaved()"
      (closed)="dialogOpen.set(false)"
    />
    <p-confirmdialog />
  `,
})
export class EventsPage {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);
  private readonly bus = inject(RefreshBus);
  private readonly confirmation = inject(ConfirmationService);

  protected readonly name = EVENTS_LIST_NAME;
  /** Refreshed with every load, so a page left open past midnight does not keep yesterday's date. */
  protected readonly today = signal(todayIn(DEFAULT_TIME_ZONE));
  private readonly currentYear = computed(() => Number(this.today().slice(0, 4)));

  /** `null` while loading. */
  protected readonly events = signal<CalendarEvent[] | null>(null);
  protected readonly summary = computed(() => {
    const events = this.events();
    return events ? `${eventsCountText(events.length)} · vinculada al calendario` : '';
  });
  protected readonly error = signal('');
  protected readonly query = signal('');
  protected readonly dialogOpen = signal(false);
  protected readonly editing = signal<EditedEvent | null>(null);

  protected readonly rows = computed(() =>
    sortEvents(filterEvents(this.events() ?? [], this.query()), this.today()),
  );

  constructor() {
    // Loads on entering and again after every change made anywhere (the calendar, a capture…).
    effect(() => {
      this.bus.version();
      untracked(() => this.load());
    });
  }

  private load(): void {
    this.today.set(todayIn(DEFAULT_TIME_ZONE));
    this.api.events().subscribe({
      next: (events) => this.events.set(events),
      error: (error: unknown) => {
        this.events.set([]);
        this.error.set(apiErrorMessage(error));
      },
    });
  }

  protected when(event: CalendarEvent): string {
    const day = formatDay(event.date, this.currentYear());
    return event.time ? `${day} · ${event.time}` : day;
  }

  protected openCreate(): void {
    this.editing.set(null);
    this.dialogOpen.set(true);
  }

  protected openEdit(event: CalendarEvent): void {
    this.editing.set({
      id: event.id,
      title: event.title,
      dueDate: event.date,
      ...(event.time && { time: event.time }),
    });
    this.dialogOpen.set(true);
  }

  protected onSaved(): void {
    this.error.set('');
    this.bus.changed();
  }

  protected toggleDone(event: CalendarEvent, done: boolean): void {
    this.api.updateEvent(event.id, { done }).subscribe({
      next: () => this.bus.changed(),
      error: (error: unknown) => this.error.set(apiErrorMessage(error)),
    });
  }

  protected confirmRemove(event: CalendarEvent): void {
    this.confirmation.confirm(
      dangerQuestion({
        header: 'Borrar evento',
        message: `¿Borrar «${event.title}»? No se puede deshacer.`,
        acceptLabel: 'Borrar',
        accept: () =>
          this.api.deleteEvent(event.id).subscribe({
            next: () => {
              this.bus.changed();
              this.notices.done(`Evento «${event.title}» borrado.`);
            },
            error: (error: unknown) => this.error.set(apiErrorMessage(error)),
          }),
      }),
    );
  }
}
