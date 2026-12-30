import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Dashboard, DashboardTile, DashboardWidget as WidgetId } from '@rayrecords/shared';
import { EMPTY, Subject, catchError, concatMap, tap, type Subscription } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { AuthStore } from '../../core/auth/auth.store';
import { Dropdown } from '../../core/ui/dropdown';
import { Icon } from '../../core/ui/icon';
import { PageHeader } from '../../core/ui/page-header';
import { TileGrid } from '../../core/ui/tile-grid/tile-grid';
import { injectIsPhone } from '../../core/ui/viewport';
import { PERIODS } from './dashboard-logic';
import { DashboardWidget } from './dashboard-widget';
import {
  WIDGET_MAX_SPAN,
  WIDGET_NAMES,
  WIDGET_ROW,
  addWidget,
  hiddenWidgets,
  resolveLayout,
  type BoardService,
} from './widget-layout';

const SERVICES: readonly BoardService[] = ['management', 'appointments'];

/** How long the widgets and their bars take to be in place, the last one included. */
const SETTLED_MS = 900;

/**
 * The business at a glance: one dashboard for all the services of the user, with the money of all of
 * them together and the widgets of each. It is a grid the user arranges: which widgets are shown, in
 * what order and at what size (see `TileGrid`; the arrangement is kept on the account). The figures
 * come from one request.
 *
 * The first time the widgets rise into place, and each time there are new figures their numbers count
 * up to them and their bars grow.
 */
@Component({
  selector: 'app-dashboard-page',
  imports: [NgTemplateOutlet, PageHeader, TileGrid, DashboardWidget, Dropdown, Icon],
  host: { class: 'page' },
  styleUrl: './dashboard-page.scss',
  template: `
    <ng-template #arrangeTools>
      @if (arranging()) {
        <app-dropdown class="add-widget" buttonClass="btn" label="Añadir un widget">
          <app-icon trigger name="plus" />
          <span trigger>Añadir widget</span>
          <div panel class="dd-menu widget-menu" role="menu" aria-label="Widgets disponibles">
            @for (widget of hidden(); track widget.id) {
              <button
                type="button"
                data-pick
                role="menuitem"
                class="dd-opt widget-opt"
                (click)="add(widget.id)"
              >
                <strong>{{ widget.name }}</strong>
                <small>{{ widget.description }}</small>
              </button>
            } @empty {
              <p class="dd-note">Ya están todos los widgets en el dashboard.</p>
            }
          </div>
        </app-dropdown>
        @if (customized()) {
          <button type="button" class="btn ghost" (click)="resetLayout()">Restablecer</button>
        }
        <button type="button" class="btn primary" (click)="arranging.set(false)">
          <app-icon name="check" />
          Hecho
        </button>
      } @else {
        <button type="button" class="btn arrange" (click)="arranging.set(true)">
          <app-icon name="layout-grid" />
          Editar distribución
        </button>
      }
    </ng-template>

    <app-page-header
      title="Dashboard"
      eyebrow="Negocio"
      [split]="true"
      [hideEyebrowOnMobile]="true"
    >
      @if (phone() || !arranging()) {
        <div class="segmented fill-phone" role="group" aria-label="Periodo">
          @for (period of periods; track period.days) {
            <button
              type="button"
              [attr.aria-pressed]="days() === period.days"
              (click)="setDays(period.days)"
            >
              {{ period.label }}
            </button>
          }
        </div>
      }
      @if (!phone()) {
        <ng-container [ngTemplateOutlet]="arrangeTools" />
      }
    </app-page-header>

    @if (error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }
    @if (layoutError(); as message) {
      <p class="alert" role="alert">No se pudo guardar la distribución: {{ message }}</p>
    }
    @if (arranging() && !phone()) {
      <p class="arrange-hint">
        Arrastra un widget para cambiarlo de sitio, tira de su esquina para cambiar su tamaño y
        quítalo con su aspa. Con «Añadir widget» eliges qué más mostrar.
      </p>
    }

    @if (arranged() && data(); as board) {
      <app-tile-grid
        class="board content-rows"
        label="Widgets del dashboard"
        removable
        [class.is-refreshing]="loading()"
        [class.arranging]="arranging()"
        [class.entering]="moving() === 'in'"
        [class.fresh]="moving() !== null"
        [attr.aria-busy]="loading()"
        [tiles]="tiles()"
        [names]="names"
        [max]="maxSpan"
        [rowHeight]="rowHeight"
        [editing]="arranging()"
        (tilesChange)="saveLayout($event)"
      >
        <ng-template let-tile>
          <app-dashboard-widget [widget]="tile.id" [data]="board" />
        </ng-template>
      </app-tile-grid>
    } @else if (loading()) {
      <p class="sr-only" role="status">Cargando el dashboard…</p>
      <div class="ghost-room skel-in" aria-hidden="true">
        <div class="ghosts" [style.--tile-row.px]="rowHeight">
          @for (tile of tiles(); track tile.id) {
            <span
              class="skeleton ghost"
              [style.grid-column]="'span min(' + tile.w + ', var(--cols))'"
              [style.grid-row]="'span ' + tile.h"
            ></span>
          }
        </div>
      </div>
    }

    @if (phone()) {
      <!-- On a phone the arrangement is the last thing on the page, and stays in sight while it lasts. -->
      <div class="arrange-foot" [class.on]="arranging()">
        @if (arranging()) {
          <p class="arrange-hint">Arrastra un widget para moverlo y quítalo con su aspa.</p>
        }
        <ng-container [ngTemplateOutlet]="arrangeTools" />
      </div>
    }
  `,
})
export class DashboardPage {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);

  protected readonly periods = PERIODS;
  protected readonly rowHeight = WIDGET_ROW;
  protected readonly maxSpan = WIDGET_MAX_SPAN;
  protected readonly names = WIDGET_NAMES;

  protected readonly days = signal(30);
  protected readonly data = signal<Dashboard | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  private request: Subscription | undefined;

  /** What is moving: the widgets coming in the first time, or just their figures. */
  protected readonly moving = signal<'in' | 'figures' | null>(null);
  private settling: ReturnType<typeof setTimeout> | undefined;

  // Arrangement
  /** The services the user has, which say what there is to show. */
  private readonly services = computed(() =>
    SERVICES.filter((service) => this.auth.can(`${service}.dashboard`)),
  );
  /** The widgets are being moved, resized, added and taken off. */
  protected readonly arranging = signal(false);
  protected readonly phone = injectIsPhone();
  /** What the user saved; empty while they have not arranged anything. */
  private readonly layout = signal<DashboardTile[]>([]);
  /** What they saved is known: before that the widgets would jump to their place. */
  protected readonly arranged = signal(false);
  protected readonly layoutError = signal('');
  private readonly layoutSaves = new Subject<DashboardTile[]>();
  protected readonly tiles = computed(() => resolveLayout(this.layout(), this.services()));
  protected readonly hidden = computed(() => hiddenWidgets(this.tiles(), this.services()));
  protected readonly customized = computed(() => this.layout().length > 0);

  constructor() {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => clearTimeout(this.settling));
    // One save at a time, in the order they were asked for: the last arrangement is the last written.
    this.layoutSaves
      .pipe(
        concatMap((tiles) =>
          this.api.saveDashboardLayout({ tiles }).pipe(
            tap(() => this.layoutError.set('')),
            catchError((error: unknown) => {
              this.layoutError.set(apiErrorMessage(error));
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe();
    // Without its arrangement the dashboard shows the default one.
    this.api.dashboardLayout().subscribe({
      next: (layout) => {
        this.layout.set(layout.tiles);
        this.ready();
      },
      error: () => this.ready(),
    });
    this.load();
  }

  protected setDays(days: number): void {
    if (days === this.days()) return;
    this.days.set(days);
    this.load();
  }

  /** The screen already shows the arrangement, so it is kept before the API answers. */
  protected saveLayout(tiles: DashboardTile[]): void {
    this.layout.set(tiles);
    this.layoutSaves.next(tiles);
  }

  protected add(id: WidgetId): void {
    this.saveLayout(addWidget(this.tiles(), id));
  }

  /** Back to the default arrangement: nothing saved. */
  protected resetLayout(): void {
    this.saveLayout([]);
  }

  private ready(): void {
    this.arranged.set(true);
    if (this.data()) this.move('in');
  }

  /** Lets the widgets move, and only for a while: later one may be put elsewhere on the page, which
   *  would start its animation again. */
  private move(what: 'in' | 'figures'): void {
    this.moving.set(what);
    clearTimeout(this.settling);
    this.settling = setTimeout(() => this.moving.set(null), SETTLED_MS);
  }

  /** The previous figures stay on screen, dimmed, while the new period arrives. */
  private load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.request = this.api.dashboard(this.days()).subscribe({
      next: (dashboard) => {
        const first = !this.data();
        this.data.set(dashboard);
        this.error.set('');
        this.loading.set(false);
        if (this.arranged()) this.move(first ? 'in' : 'figures');
      },
      error: (error: unknown) => {
        this.error.set(apiErrorMessage(error));
        this.loading.set(false);
      },
    });
  }
}
