import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import {
  ticketNumberLabel,
  ticketSequence,
  type Dashboard,
  type DashboardTile,
  type DashboardWidget,
  type Manufacturer,
  type StockCategory,
} from '@rayrecords/shared';
import { EMPTY, Subject, catchError, concatMap, forkJoin, tap, type Subscription } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';
import { AuthStore } from '../../../core/auth/auth.store';
import { IfCan } from '../../../core/auth/if-can';
import { apiErrorMessage } from '../../../core/api/errors';
import { formatCents, formatDateTime, formatUnits } from '../../../core/format';
import { Dropdown } from '../../../core/ui/dropdown';
import { Icon } from '../../../core/ui/icon';
import { PageHeader } from '../../../core/ui/page-header';
import { TileGrid } from '../../../core/ui/tile-grid/tile-grid';
import { injectIsPhone } from '../../../core/ui/viewport';
import { CategoryBadge } from '../../categories/category-badge';
import { UNCATEGORIZED_LOOK } from '../../categories/uncategorized';
import {
  stockSlices,
  PERIODS,
  averageTicket,
  axisDays,
  marginPercent,
  profitOf,
  bestDay,
  categoryRows,
  changeLabel,
  dayBars,
  longDay,
  manufacturerRows,
  productRows,
  shortDay,
  type DayBar,
} from './dashboard-logic';
import {
  WIDGET_MAX_SPAN,
  WIDGET_NAMES,
  WIDGET_ROW,
  addWidget,
  hiddenWidgets,
  resolveLayout,
} from './widget-layout';

/**
 * The management area at a glance, as a grid of widgets the user arranges: which ones are shown,
 * in what order and at what size (see `TileGrid`; the arrangement is kept on the account).
 * The widgets cover what was sold in the chosen period and how it compares with the one before,
 * the sales day by day, the best sellers, the sales by category and by manufacturer, the state of
 * the stock with what to restock, the purchases and the last tickets. The figures come from one
 * request; the rows of a widget lead to the screen that explains them.
 */
@Component({
  selector: 'app-dashboard-page',
  imports: [
    NgTemplateOutlet,
    IfCan,
    RouterLink,
    PageHeader,
    CategoryBadge,
    TileGrid,
    Dropdown,
    Icon,
  ],
  host: { class: 'page' },
  styleUrls: ['./dashboard-page.scss', './dashboard-charts.scss'],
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
      eyebrow="Gestión"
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

    @if (data(); as d) {
      <app-tile-grid
        class="board content-rows"
        label="Widgets del dashboard"
        removable
        [class.is-refreshing]="loading()"
        [class.arranging]="arranging()"
        [attr.aria-busy]="loading()"
        [tiles]="tiles()"
        [names]="names"
        [max]="maxSpan"
        [rowHeight]="rowHeight"
        [editing]="arranging()"
        (tilesChange)="saveLayout($event)"
      >
        <ng-template let-tile>
          @switch (tile.id) {
            @case ('sales') {
              <section class="tile">
                <header class="tile-head">
                  <h2>Ventas · {{ days() }} días</h2>
                  <app-icon name="receipt" />
                </header>
                <p class="figure num">{{ money(d.totals.totalCents) }}</p>
                <p class="detail">{{ change() }}</p>
                <p class="detail">
                  {{ count(d.totals.tickets) }}
                  {{ d.totals.tickets === 1 ? 'ticket' : 'tickets' }} · ticket medio
                  {{ money(average()) }}
                </p>
              </section>
            }
            @case ('profit') {
              <section class="tile">
                <header class="tile-head">
                  <h2>Beneficio · {{ days() }} días</h2>
                  <app-icon name="coins" />
                </header>
                <p class="figure num">{{ money(profit()) }}</p>
                <p class="detail">{{ profitDetail() }}</p>
                @if (profitChange(); as text) {
                  <p class="detail">{{ text }}</p>
                }
              </section>
            }
            @case ('today') {
              <section class="tile">
                <header class="tile-head">
                  <h2>Hoy</h2>
                  <app-icon name="calendar" />
                </header>
                <p class="figure num">{{ money(d.today.totalCents) }}</p>
                <p class="detail">
                  {{ d.today.tickets }} {{ d.today.tickets === 1 ? 'ticket' : 'tickets' }} ·
                  {{ count(d.today.units) }} {{ d.today.units === 1 ? 'unidad' : 'unidades' }}
                </p>
              </section>
            }
            @case ('stockValue') {
              <section class="tile">
                <header class="tile-head">
                  <h2>Valor del stock</h2>
                  <app-icon name="box" />
                </header>
                <p class="figure num">{{ money(d.stock.valueCents) }}</p>
                <p class="detail">
                  {{ count(d.stock.products) }} productos · {{ count(d.stock.units) }} unidades
                </p>
                @if (d.stock.costValueCents > 0) {
                  <p class="detail">A coste {{ money(d.stock.costValueCents) }}</p>
                }
              </section>
            }
            @case ('purchases') {
              <section class="tile">
                <header class="tile-head">
                  <h2>Compras · {{ days() }} días</h2>
                  <app-icon name="truck-delivery" />
                </header>
                <p class="figure num">{{ money(d.purchases.totalCents) }}</p>
                <p class="detail">
                  {{ d.purchases.count }} {{ d.purchases.count === 1 ? 'compra' : 'compras' }} ·
                  {{ count(d.purchases.units) }}
                  {{ d.purchases.units === 1 ? 'unidad' : 'unidades' }}
                </p>
                <p class="detail">
                  <a *appIfCan="'/gestion/compras'" routerLink="/gestion/compras">Ver compras</a>
                </p>
              </section>
            }
            @case ('daily') {
              <section class="card daily" aria-labelledby="dash-daily">
                <header class="card-head">
                  <h2 id="dash-daily">Ventas por día</h2>
                  <p class="readout muted" aria-hidden="true">
                    @if (hovered(); as day) {
                      <strong class="num">{{ money(day.totalCents) }}</strong>
                      {{ long(day.date) }} · {{ day.tickets }}
                      {{ day.tickets === 1 ? 'ticket' : 'tickets' }}
                    } @else if (best(); as top) {
                      Mejor día: <strong class="num">{{ money(top.totalCents) }}</strong> el
                      {{ short(top.date) }}
                    }
                  </p>
                </header>
                @if (d.totals.tickets) {
                  <div class="plot" aria-hidden="true">
                    <span class="plot-max num">{{ money(maxDay()) }}</span>
                    <div class="bars" [class.hovering]="hovered()" (mouseleave)="hovered.set(null)">
                      @for (bar of bars(); track bar.date) {
                        <span
                          class="slot"
                          [class.active]="hovered()?.date === bar.date"
                          (mouseenter)="hovered.set(bar)"
                        >
                          <span
                            class="bar"
                            [class.best]="bar.date === best()?.date"
                            [class.zero]="!bar.height"
                            [style.height.%]="bar.height"
                          ></span>
                          @if (hovered()?.date === bar.date) {
                            <span
                              class="tip num"
                              [style.bottom]="'calc(' + bar.height + '% + 6px)'"
                              [style.left]="tipLeft($index, $count)"
                            >
                              {{ money(bar.totalCents) }}
                            </span>
                          }
                        </span>
                      }
                    </div>
                    <div class="axis">
                      @for (label of axis(); track label) {
                        <span>{{ label }}</span>
                      }
                    </div>
                  </div>
                  <!-- The same figures for whoever cannot see the bars. -->
                  <div class="sr-only">
                    <table>
                      <caption>
                        Ventas de cada día del periodo
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Día</th>
                          <th scope="col">Ventas</th>
                          <th scope="col">Tickets</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (bar of bars(); track bar.date) {
                          <tr>
                            <th scope="row">{{ long(bar.date) }}</th>
                            <td>{{ money(bar.totalCents) }}</td>
                            <td>{{ bar.tickets }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                } @else {
                  <p class="none">
                    Sin ventas en este periodo.
                    <a *appIfCan="'/gestion/ventas'" routerLink="/gestion/ventas"
                      >Hacer una venta</a
                    >
                  </p>
                }
              </section>
            }
            @case ('topStock') {
              <section class="card stock" aria-labelledby="dash-stock">
                <header class="card-head">
                  <h2 id="dash-stock">Stock de los más vendidos</h2>
                  <a
                    *appIfCan="'/gestion/stock'"
                    routerLink="/gestion/stock"
                    [queryParams]="{ orden: 'vendidos' }"
                  >
                    Ver stock
                  </a>
                </header>
                @if (d.stock.products) {
                  <div class="state-bar" aria-hidden="true">
                    @for (slice of slices(); track slice.id) {
                      @if (slice.count) {
                        <span [class]="'seg ' + slice.id" [style.flex-grow]="slice.count"></span>
                      }
                    }
                  </div>
                  <ul class="legend">
                    @for (slice of slices(); track slice.id) {
                      <li>
                        <span [class]="'dot ' + slice.id" aria-hidden="true"></span>
                        {{ slice.label }}
                        <strong class="num">{{ slice.count }}</strong>
                      </li>
                    }
                  </ul>
                }
                @if (d.topStock.length) {
                  <ul class="stock-rank scroll">
                    @for (product of d.topStock; track product.id) {
                      <li>
                        <a
                          class="truncate row-link"
                          [routerLink]="auth.link('/gestion/tickets')"
                          [queryParams]="{ buscar: product.name }"
                          [attr.aria-label]="'Ver los tickets con ' + product.name"
                        >
                          {{ product.name }}
                        </a>
                        @if (product.quantity === 0) {
                          <span class="badge danger">Agotado</span>
                        } @else if (
                          product.minQuantity > 0 && product.quantity <= product.minQuantity
                        ) {
                          <span class="badge warning">Quedan {{ product.quantity }}</span>
                        } @else {
                          <span class="left num">{{ product.quantity }} en stock</span>
                        }
                      </li>
                    }
                  </ul>
                } @else if (d.stock.products) {
                  <p class="none">
                    Sin ventas en este periodo.
                    <a *appIfCan="'/gestion/ventas'" routerLink="/gestion/ventas"
                      >Hacer una venta</a
                    >
                  </p>
                } @else {
                  <p class="none">
                    Todavía no hay productos.
                    <a *appIfCan="'/gestion/stock'" routerLink="/gestion/stock">Añadir productos</a>
                  </p>
                }
              </section>
            }
            @case ('topProducts') {
              <section class="card top" aria-labelledby="dash-top">
                <header class="card-head">
                  <h2 id="dash-top">Más vendidos</h2>
                  <a
                    *appIfCan="'/gestion/stock'"
                    routerLink="/gestion/stock"
                    [queryParams]="{ orden: 'vendidos' }"
                  >
                    Ver en stock
                  </a>
                </header>
                @if (products().length) {
                  <ol class="rank scroll">
                    @for (row of products(); track row.id) {
                      <li>
                        <app-category-badge [look]="row.category ?? uncategorized" />
                        <a
                          class="rank-label truncate row-link"
                          [routerLink]="auth.link('/gestion/stock')"
                          [queryParams]="{ buscar: row.label, orden: 'vendidos' }"
                        >
                          {{ row.label }}
                        </a>
                        <strong class="num">{{ count(row.value) }} uds.</strong>
                        <span class="track" aria-hidden="true">
                          <span class="fill" [style.width.%]="row.width"></span>
                        </span>
                      </li>
                    }
                  </ol>
                } @else {
                  <p class="none">Sin ventas en este periodo.</p>
                }
              </section>
            }
            @case ('categories') {
              <section class="card cats" aria-labelledby="dash-cats">
                <header class="card-head">
                  <h2 id="dash-cats">Ventas por categoría</h2>
                  <span class="muted">importe</span>
                </header>
                @if (categories().length) {
                  <ol class="rank scroll">
                    @for (row of categories(); track row.id) {
                      <li>
                        <app-category-badge [look]="row.category ?? uncategorized" />
                        <span class="rank-label truncate">{{ row.label }}</span>
                        <strong class="num">{{ money(row.value) }}</strong>
                        <span class="track" aria-hidden="true">
                          <span class="fill" [style.width.%]="row.width"></span>
                        </span>
                      </li>
                    }
                  </ol>
                } @else {
                  <p class="none">Sin ventas en este periodo.</p>
                }
              </section>
            }
            @case ('manufacturers') {
              <section class="card makers" aria-labelledby="dash-makers">
                <header class="card-head">
                  <h2 id="dash-makers">Ventas por proveedor</h2>
                  <a *appIfCan="'/gestion/proveedores'" routerLink="/gestion/proveedores"
                    >Proveedores</a
                  >
                </header>
                @if (makers().length) {
                  <ol class="rank plain scroll">
                    @for (row of makers(); track row.id) {
                      <li>
                        @if (row.id === 'none') {
                          <span class="rank-label truncate">{{ row.label }}</span>
                        } @else {
                          <a
                            class="rank-label truncate row-link"
                            [routerLink]="auth.link('/gestion/stock')"
                            [queryParams]="{ proveedor: row.id, orden: 'vendidos' }"
                          >
                            {{ row.label }}
                          </a>
                        }
                        <strong class="num">{{ money(row.value) }}</strong>
                        <span class="track" aria-hidden="true">
                          <span class="fill" [style.width.%]="row.width"></span>
                        </span>
                      </li>
                    }
                  </ol>
                } @else {
                  <p class="none">Sin ventas en este periodo.</p>
                }
              </section>
            }
            @case ('lowStock') {
              <section class="card low" aria-labelledby="dash-low">
                <header class="card-head">
                  <h2 id="dash-low">Para reponer</h2>
                  <a
                    *appIfCan="'/gestion/compras'"
                    routerLink="/gestion/compras"
                    [queryParams]="{ nueva: 1 }"
                  >
                    Registrar compra
                  </a>
                </header>
                @if (d.lowStock.length) {
                  <ul class="stock-rank scroll">
                    @for (product of d.lowStock; track product.id) {
                      <li>
                        <a
                          class="truncate row-link"
                          [routerLink]="auth.link('/gestion/stock')"
                          [queryParams]="{ buscar: product.name }"
                        >
                          {{ product.name }}
                        </a>
                        @if (product.quantity === 0) {
                          <span class="badge danger">Agotado</span>
                        } @else {
                          <span class="badge warning">Quedan {{ product.quantity }}</span>
                        }
                      </li>
                    }
                  </ul>
                } @else {
                  <p class="none">Nada que reponer: ningún producto está en su mínimo.</p>
                }
              </section>
            }
            @case ('recentTickets') {
              <section class="card recent-card" aria-labelledby="dash-recent">
                <header class="card-head">
                  <h2 id="dash-recent">Últimos tickets</h2>
                  <a *appIfCan="'/gestion/tickets'" routerLink="/gestion/tickets">Ver todos</a>
                </header>
                @if (d.recentTickets.length) {
                  <div class="scroll">
                    <table class="table recent" aria-labelledby="dash-recent">
                      <tbody>
                        @for (ticket of d.recentTickets; track ticket.id) {
                          <tr>
                            <td>
                              <a
                                class="number num"
                                [routerLink]="auth.link('/gestion/tickets')"
                                [queryParams]="{ ticket: ticket.id }"
                                [attr.aria-label]="
                                  'Ver el ticket número ' + numberLabel(ticket.number)
                                "
                              >
                                #{{ sequence(ticket.number) }}
                              </a>
                            </td>
                            <td class="when muted truncate">{{ when(ticket.createdAt) }}</td>
                            <td class="num c-total">{{ money(ticket.totalCents) }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                } @else {
                  <p class="none">Todavía no hay tickets.</p>
                }
              </section>
            }
          }
        </ng-template>
      </app-tile-grid>
    } @else if (loading()) {
      <p class="sr-only" role="status">Cargando el dashboard…</p>
      <div class="ghost-room skel-in" aria-hidden="true">
        <div class="ghosts" [style.--tile-row.px]="rowHeight">
          @for (tile of [1, 2, 3, 4]; track tile) {
            <span class="skeleton ghost"></span>
          }
          <span class="skeleton ghost wide"></span>
          <span class="skeleton ghost tall"></span>
          @for (card of [1, 2, 3, 4]; track card) {
            <span class="skeleton ghost tall"></span>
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
  /** Rows that open another screen are plain text for who does not have it. */
  protected readonly auth = inject(AuthStore);

  protected readonly periods = PERIODS;
  protected readonly rowHeight = WIDGET_ROW;
  protected readonly maxSpan = WIDGET_MAX_SPAN;
  protected readonly names = WIDGET_NAMES;
  protected readonly money = formatCents;
  protected readonly numberLabel = ticketNumberLabel;
  protected readonly sequence = ticketSequence;
  protected readonly uncategorized = UNCATEGORIZED_LOOK;
  protected readonly short = shortDay;
  protected readonly long = longDay;
  protected readonly when = formatDateTime;

  protected readonly days = signal(30);
  protected readonly data = signal<Dashboard | null>(null);
  private readonly stockCategories = signal<StockCategory[]>([]);
  private readonly manufacturers = signal<Manufacturer[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  /** The day under the pointer in the daily chart. */
  protected readonly hovered = signal<DayBar | null>(null);
  private request: Subscription | undefined;

  // Arrangement
  /** The widgets are being moved, resized, added and taken off. */
  protected readonly arranging = signal(false);
  protected readonly phone = injectIsPhone();
  /** What the user saved; empty while they have not arranged anything. */
  private readonly layout = signal<DashboardTile[]>([]);
  protected readonly layoutError = signal('');
  private readonly layoutSaves = new Subject<DashboardTile[]>();
  protected readonly tiles = computed(() => resolveLayout(this.layout()));
  protected readonly hidden = computed(() => hiddenWidgets(this.tiles()));
  protected readonly customized = computed(() => this.layout().length > 0);

  /** Over the middle of its bar, and never past the edges of the plot. */
  protected tipLeft(index: number, count: number): string {
    return `clamp(48px, ${((index + 0.5) / count) * 100}%, calc(100% - 48px))`;
  }

  protected readonly bars = computed(() => dayBars(this.data()?.days ?? []));
  protected readonly axis = computed(() => axisDays(this.data()?.days ?? []));
  protected readonly best = computed(() => bestDay(this.data()?.days ?? []));
  protected readonly maxDay = computed(() => this.best()?.totalCents ?? 0);
  protected readonly products = computed(() =>
    productRows(this.data()?.topProducts ?? [], this.stockCategories()),
  );
  protected readonly categories = computed(() =>
    categoryRows(this.data()?.categories ?? [], this.stockCategories()),
  );
  protected readonly makers = computed(() =>
    manufacturerRows(this.data()?.manufacturers ?? [], this.manufacturers()),
  );
  protected readonly slices = computed(() => {
    const stock = this.data()?.stock;
    return stock ? stockSlices(stock) : [];
  });
  protected readonly average = computed(() => {
    const totals = this.data()?.totals;
    return totals ? averageTicket(totals) : 0;
  });
  protected readonly profit = computed(() => {
    const totals = this.data()?.totals;
    return totals ? profitOf(totals) : 0;
  });
  /** The margin of the period, or what to do when there is nothing to work it out from. */
  protected readonly profitDetail = computed(() => {
    const totals = this.data()?.totals;
    if (!totals || totals.totalCents === 0) return 'Sin ventas todavía';
    if (totals.costCents === 0) return 'Sin costes: añádelos a los productos en Stock';
    return `Margen ${marginPercent(totals)} % · coste ${formatCents(totals.costCents)}`;
  });
  /** The profit against the period before; empty when no cost is known (it would just be the sales). */
  protected readonly profitChange = computed(() => {
    const data = this.data();
    if (!data || data.totals.costCents === 0) return '';
    return changeLabel(profitOf(data.totals), profitOf(data.previous), data.days.length);
  });
  protected readonly change = computed(() => {
    const data = this.data();
    if (!data) return '';
    return changeLabel(data.totals.totalCents, data.previous.totalCents, data.days.length);
  });

  constructor() {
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
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe();
    // Without its arrangement the dashboard shows the default one.
    this.api.dashboardLayout().subscribe({
      next: (layout) => this.layout.set(layout.tiles),
      error: () => undefined,
    });
    this.load();
  }

  protected count(value: number): string {
    return formatUnits(value);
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

  protected add(id: DashboardWidget): void {
    this.saveLayout(addWidget(this.tiles(), id));
  }

  /** Back to the default arrangement: nothing saved. */
  protected resetLayout(): void {
    this.saveLayout([]);
  }

  /** The previous figures stay on screen, dimmed, while the new period arrives. */
  private load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.hovered.set(null);
    this.request = forkJoin({
      dashboard: this.api.dashboard(this.days()),
      categories: this.api.stockCategories(),
      manufacturers: this.api.manufacturers(),
    }).subscribe({
      next: ({ dashboard, categories, manufacturers }) => {
        this.data.set(dashboard);
        this.stockCategories.set(categories);
        this.manufacturers.set(manufacturers);
        this.error.set('');
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(apiErrorMessage(error));
        this.loading.set(false);
      },
    });
  }
}
