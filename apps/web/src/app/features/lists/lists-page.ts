import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import {
  EVENTS_LIST_NAME,
  EVENTS_LIST_SLUG,
  type CalendarEvent,
  type List,
  type ListTile as Tile,
} from '@rayrecords/shared';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialog } from 'primeng/confirmdialog';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { RefreshBus } from '../../core/refresh';
import { AddButton } from '../../core/ui/add-button';
import { PageHeader } from '../../core/ui/page-header';
import { TileGrid } from '../../core/ui/tile-grid/tile-grid';
import { formatNoteDate } from '../notes/note-board.logic';
import { ListCreate } from './list-create';
import { EventsTile, ListTile } from './list-tile';
import { itemsCountText } from './lists-logic';
import { ListsSkeleton } from './lists-skeleton';
import { deleteWarning } from './settings-logic';
import { ListsStore } from './lists.store';
import { LIST_MAX_SPAN, TILE_ROW, resolveTiles, tileIcon } from './tile-logic';
import { Icon } from '../../core/ui/icon';
import { dangerQuestion, question } from '../../core/ui/confirmations';

@Component({
  selector: 'app-lists-page',
  imports: [
    Icon,
    AddButton,
    PageHeader,
    ConfirmDialog,
    ListsSkeleton,
    ListCreate,
    TileGrid,
    ListTile,
    EventsTile,
  ],
  providers: [ConfirmationService],
  styleUrl: './lists-page.scss',
  template: `
    <div class="page">
      @if (creating()) {
        <app-page-header
          title="Listas"
          [eyebrow]="today"
          [titleLink]="true"
          (titlePressed)="creating.set(false)"
        />
        <!-- The form (and the column editor it brings) is downloaded when it is first opened. -->
        @defer (when creating()) {
          <app-list-create (created)="onCreated($event)" (cancelled)="creating.set(false)" />
        }
      } @else {
        <app-page-header title="Listas" [eyebrow]="today">
          @if (arranging()) {
            @if (store.layout()?.length) {
              <button type="button" class="btn ghost" (click)="resetLayout()">Restablecer</button>
            }
            <button type="button" class="btn primary" (click)="arranging.set(false)">
              <app-icon name="check" />
              Hecho
            </button>
          } @else {
            @if (!showArchived()) {
              <button type="button" class="btn arrange" (click)="arranging.set(true)">
                <app-icon name="layout-grid" />
                Editar distribución
              </button>
            }
            <button
              type="button"
              class="btn view-toggle"
              [attr.aria-pressed]="showArchived()"
              (click)="toggleArchived()"
            >
              {{ showArchived() ? 'Ver activas' : 'Archivadas' }}
            </button>
            <app-add-button label="Nueva lista" [iconOnMobile]="true" (pressed)="openCreate()" />
          }
        </app-page-header>

        @if (arranging()) {
          <p class="arrange-hint">
            Arrastra una tarjeta para cambiarla de sitio y tira de su esquina para cambiar su
            tamaño. El resto se recoloca solo.
          </p>
        }

        @if (error(); as message) {
          <p class="alert" role="alert">{{ message }}</p>
        }

        @if (store.failed()) {
          <p class="alert" role="alert">
            No se pudieron cargar las listas.
            <button type="button" class="btn sm" (click)="store.load()">Reintentar</button>
          </p>
        } @else if (store.lists(); as lists) {
          @if (showArchived()) {
            @if (store.archived(); as archived) {
              @if (archived.length === 0) {
                <p class="empty">No hay listas archivadas.</p>
              }
              <ul class="grid" aria-label="Listas archivadas">
                @for (list of archived; track list.id) {
                  <li class="card list-card archived">
                    <div class="name-row">
                      <h2>
                        <app-icon class="name-icon" [name]="iconOf(list)" />
                        {{ list.name }}
                      </h2>
                      @if (list.captureAlias) {
                        <span class="kbd">{{ list.captureAlias }}:</span>
                      }
                    </div>
                    <div class="foot">
                      <span>{{ countText(list) }}</span>
                      <div class="foot-actions">
                        <button
                          type="button"
                          class="btn ghost sm restore"
                          [attr.aria-label]="'Recuperar ' + list.name"
                          (click)="restore(list)"
                        >
                          Recuperar
                        </button>
                        <button
                          type="button"
                          class="btn ghost danger sm remove"
                          [attr.aria-label]="'Eliminar ' + list.name"
                          (click)="askRemove(list)"
                        >
                          Eliminar
                        </button>
                      </div>
                    </div>
                  </li>
                }
              </ul>
            } @else {
              <app-lists-skeleton variant="grid" message="Cargando listas archivadas…" />
            }
          } @else {
            @if (lists.length === 0) {
              <p class="empty">Todavía no hay listas. Crea la primera con «Nueva lista».</p>
            }
            @if (tiles(); as arrangement) {
              <app-tile-grid
                label="Listas"
                [tiles]="arrangement"
                [names]="names()"
                [max]="maxSpan"
                [rowHeight]="rowHeight"
                [editing]="arranging()"
                (tilesChange)="saveLayout($event)"
              >
                <ng-template let-tile>
                  @if (byId().get(tile.id); as list) {
                    <app-list-tile
                      [list]="list"
                      [items]="store.items()[list.id]"
                      [w]="tile.w"
                      [h]="tile.h"
                      [editing]="arranging()"
                      (archive)="archive(list)"
                    />
                  } @else {
                    <app-events-tile
                      [events]="events()"
                      [w]="tile.w"
                      [h]="tile.h"
                      [editing]="arranging()"
                    />
                  }
                </ng-template>
              </app-tile-grid>
            } @else {
              <app-lists-skeleton variant="mosaic" message="Cargando listas…" />
            }
          }
        } @else {
          <app-lists-skeleton variant="mosaic" message="Cargando listas…" />
        }
      }
    </div>

    <!-- Only needed to archive or delete: it is downloaded right after the page is drawn. -->
    @defer (on immediate) {
      <p-confirmdialog />
    }
  `,
})
export class ListsPage {
  protected readonly store = inject(ListsStore);
  private readonly api = inject(ApiClient);
  private readonly bus = inject(RefreshBus);
  /** The events the calendar holds; `null` until known. */
  protected readonly events = signal<readonly CalendarEvent[] | null>(null);
  private readonly router = inject(Router);
  private readonly confirmation = inject(ConfirmationService);

  protected readonly today = formatNoteDate(new Date());
  protected readonly creating = signal(false);
  protected readonly error = signal('');
  /** The archived lists are on screen instead of the active ones. */
  protected readonly showArchived = signal(false);
  protected readonly iconOf = tileIcon;
  protected readonly maxSpan = LIST_MAX_SPAN;
  protected readonly rowHeight = TILE_ROW;
  /** The tiles are being moved and resized. */
  protected readonly arranging = signal(false);
  /**
   * The tiles of the mosaic, in order and with their size: the arrangement the user saved or, with
   * none, the lists by themselves (most recently edited first, the first ones big). `null` until
   * both the lists and the arrangement are known, so the mosaic never shows one and jumps to another.
   */
  protected readonly tiles = computed(() => {
    const lists = this.store.lists();
    const saved = this.store.layout();
    if (!lists || !saved) return null;
    return resolveTiles(
      saved,
      lists.map((list) => list.id),
      EVENTS_LIST_SLUG,
    );
  });

  protected readonly byId = computed(
    () => new Map(this.store.lists()?.map((list) => [list.id, list])),
  );
  protected readonly names = computed(() => ({
    ...Object.fromEntries(this.store.lists()?.map((list) => [list.id, list.name]) ?? []),
    [EVENTS_LIST_SLUG]: EVENTS_LIST_NAME,
  }));

  constructor() {
    // The lists may have changed somewhere else since they were loaded: coming back asks again, and
    // with them the items of the ones that changed.
    if (this.store.lists() !== null) this.store.load();
    this.store.loadLayout();
    effect(() => {
      const failure = this.store.layoutError();
      if (failure) this.error.set(apiErrorMessage(failure));
    });
    // Item count of each card: recalculated when the lists change.
    effect(() => {
      this.store.lists();
      this.store.archived();
      untracked(() => this.store.loadCounts());
    });
    // The locked events list: its count follows the calendar.
    effect(() => {
      this.bus.version();
      untracked(() =>
        this.api.events().subscribe({
          next: (events) => this.events.set(events),
          error: () => this.events.set(null),
        }),
      );
    });
  }

  protected openCreate(): void {
    this.creating.set(true);
  }

  /** A new list was created: it opens. */
  protected onCreated(list: List): void {
    this.creating.set(false);
    void this.router.navigate(['/listas', list.slug]);
  }

  protected countText(list: List): string {
    const count = this.store.counts()[list.id];
    return count === undefined ? '' : itemsCountText(count);
  }

  protected toggleArchived(): void {
    this.error.set('');
    this.arranging.set(false);
    const show = !this.showArchived();
    this.showArchived.set(show);
    if (show) this.store.loadArchived();
  }

  /** The arrangement changed: it is saved on the account. */
  protected saveLayout(tiles: Tile[]): void {
    this.error.set('');
    this.store.saveLayout(tiles);
  }

  /** Forgets the arrangement: the lists lay themselves out again, most recently edited first. */
  protected resetLayout(): void {
    this.saveLayout([]);
  }

  /** Archiving removes the list from the screen (and its alias from quick capture): confirmation is asked. */
  protected archive(list: List): void {
    this.confirmation.confirm(
      question({
        header: 'Archivar lista',
        message: `¿Archivar «${list.name}»? Dejará de aparecer en las listas; podrás recuperarla desde «Archivadas».`,
        acceptLabel: 'Archivar',
        accept: () =>
          this.store.archive(list).subscribe({
            error: (error: unknown) => this.error.set(apiErrorMessage(error)),
          }),
      }),
    );
  }

  /** An archived list comes back to the active ones. */
  protected restore(list: List): void {
    this.error.set('');
    this.store.unarchive(list).subscribe({
      error: (error: unknown) => this.error.set(apiErrorMessage(error)),
    });
  }

  /** Deleting is for good: the confirmation says how many items go with the list. */
  protected askRemove(list: List): void {
    const count = this.store.counts()[list.id];
    this.confirmation.confirm(
      dangerQuestion({
        header: 'Eliminar lista',
        message: `¿Eliminar «${list.name}»? ${deleteWarning(count ?? null)}`,
        acceptLabel: 'Eliminar',
        accept: () =>
          this.store.remove(list).subscribe({
            error: (error: unknown) => this.error.set(apiErrorMessage(error)),
          }),
      }),
    );
  }
}
