import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  ticketNumberLabel,
  ticketSequence,
  type Appointment,
  type Dashboard,
  type DashboardWidget as WidgetId,
} from '@rayrecords/shared';
import { AuthStore } from '../../core/auth/auth.store';
import { IfCan } from '../../core/auth/if-can';
import { relativeDayWord, shortDayLabel } from '../../core/day-labels';
import { formatCents, formatDateTime } from '../../core/format';
import { CountUp } from '../../core/ui/count-up';
import { Icon } from '../../core/ui/icon';
import { CategoryBadge } from '../categories/category-badge';
import { DailyChart } from './daily-chart';
import { figuresOf, ranksOf, stockSlices } from './dashboard-logic';

/**
 * One widget of the dashboard, by its name: a headline figure, a ranked list, the chart of the days
 * or a short list. The first two are the same for every service, and only their data change
 * (`figuresOf`, `ranksOf`). Its rows lead to the screen that explains them, for whoever has it.
 */
@Component({
  selector: 'app-dashboard-widget',
  imports: [CategoryBadge, CountUp, DailyChart, Icon, IfCan, NgTemplateOutlet, RouterLink],
  styleUrls: ['./widget.scss', './dashboard-widget.scss'],
  template: `
    @if (figure(); as f) {
      <section class="tile">
        <header class="tile-head">
          <h2>{{ f.title }}</h2>
          <app-icon [name]="f.icon" />
        </header>
        <p class="figure num" [appCountUp]="f.value" [format]="f.format"></p>
        @for (detail of f.details; track $index) {
          <p class="detail">{{ detail }}</p>
        }
        @if (f.link; as link) {
          <p class="detail">
            <a *appIfCan="link.url" [routerLink]="link.url">{{ link.label }}</a>
          </p>
        }
      </section>
    } @else if (rank(); as r) {
      <section class="card" [attr.aria-labelledby]="titleId()">
        <header class="card-head">
          <h2 [id]="titleId()">{{ r.title }}</h2>
          @if (r.link; as link) {
            <a *appIfCan="link.url" [routerLink]="link.url" [queryParams]="link.query">
              {{ link.label }}
            </a>
          } @else {
            <span class="muted">{{ r.note }}</span>
          }
        </header>
        @if (r.rows.length) {
          <ol class="rank scroll">
            @for (row of r.rows; track row) {
              <li [class.plain]="!row.look" [style.--row]="$index">
                @if (row.look; as look) {
                  <app-category-badge [look]="look" />
                }
                @if (row.link; as link) {
                  <a
                    class="rank-label truncate row-link"
                    [routerLink]="auth.link(link.url)"
                    [queryParams]="link.query"
                    >{{ row.label }}</a
                  >
                } @else {
                  <span class="rank-label truncate">{{ row.label }}</span>
                }
                <strong class="num">{{ row.value }}</strong>
                <span class="track" aria-hidden="true">
                  <span class="fill" [style.width.%]="row.width"></span>
                </span>
              </li>
            }
          </ol>
        } @else {
          <p class="none">Nada en este periodo.</p>
        }
      </section>
    } @else if (widget() === 'daily') {
      <app-daily-chart [income]="data().income" />
    } @else if (visits(); as next) {
      <section class="card" [attr.aria-labelledby]="titleId()">
        <header class="card-head">
          <h2 [id]="titleId()">Próximas citas</h2>
          <a *appIfCan="'/citas/agenda'" routerLink="/citas/agenda">Ver la agenda</a>
        </header>
        @if (next.length) {
          <ul class="next scroll">
            @for (visit of next; track visit.id) {
              <li>
                <a
                  class="truncate row-link"
                  [routerLink]="auth.link('/citas/agenda')"
                  [queryParams]="{ dia: visit.date }"
                  >{{ visit.name }}</a
                >
                <span class="num when-next">{{ whenOf(visit) }}</span>
                <small class="muted truncate">{{ whatOf(visit) }}</small>
              </li>
            }
          </ul>
        } @else {
          <p class="none">No hay ninguna cita reservada.</p>
        }
      </section>
    } @else if (data().management; as board) {
      <section class="card" [attr.aria-labelledby]="titleId()">
        @switch (widget()) {
          @case ('topStock') {
            <header class="card-head">
              <h2 [id]="titleId()">Stock de los más vendidos</h2>
              <a
                *appIfCan="'/gestion/stock'"
                routerLink="/gestion/stock"
                [queryParams]="{ orden: 'vendidos' }"
                >Ver stock</a
              >
            </header>
            @if (board.stock.products) {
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
            @if (board.topStock.length) {
              <ng-container
                [ngTemplateOutlet]="stockRows"
                [ngTemplateOutletContext]="{ $implicit: board.topStock, url: '/gestion/tickets' }"
              />
            } @else if (board.stock.products) {
              <p class="none">
                Sin ventas en este periodo.
                <a *appIfCan="'/gestion/ventas'" routerLink="/gestion/ventas">Hacer una venta</a>
              </p>
            } @else {
              <p class="none">
                Todavía no hay productos.
                <a *appIfCan="'/gestion/stock'" routerLink="/gestion/stock">Añadir productos</a>
              </p>
            }
          }
          @case ('lowStock') {
            <header class="card-head">
              <h2 [id]="titleId()">Para reponer</h2>
              <a
                *appIfCan="'/gestion/compras'"
                routerLink="/gestion/compras"
                [queryParams]="{ nueva: 1 }"
                >Registrar compra</a
              >
            </header>
            @if (board.lowStock.length) {
              <ng-container
                [ngTemplateOutlet]="stockRows"
                [ngTemplateOutletContext]="{ $implicit: board.lowStock, url: '/gestion/stock' }"
              />
            } @else {
              <p class="none">Nada que reponer: ningún producto está en su mínimo.</p>
            }
          }
          @case ('recentTickets') {
            <header class="card-head">
              <h2 [id]="titleId()">Últimos tickets</h2>
              <a *appIfCan="'/gestion/tickets'" routerLink="/gestion/tickets">Ver todos</a>
            </header>
            @if (board.recentTickets.length) {
              <div class="scroll">
                <table class="table recent" [attr.aria-labelledby]="titleId()">
                  <tbody>
                    @for (ticket of board.recentTickets; track ticket.id) {
                      <tr>
                        <td>
                          <a
                            class="number num"
                            [routerLink]="auth.link('/gestion/tickets')"
                            [queryParams]="{ ticket: ticket.id }"
                            [attr.aria-label]="'Ver el ticket número ' + numberLabel(ticket.number)"
                          >
                            #{{ sequence(ticket.number) }}
                          </a>
                        </td>
                        <td class="when muted truncate">{{ moment(ticket.createdAt) }}</td>
                        <td class="num">{{ money(ticket.totalCents) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="none">Todavía no hay tickets.</p>
            }
          }
        }
      </section>
    }

    <ng-template #stockRows let-products let-url="url">
      <ul class="stock-rank scroll">
        @for (product of products; track product.id) {
          <li>
            <a
              class="truncate row-link"
              [routerLink]="auth.link(url)"
              [queryParams]="{ buscar: product.name }"
              >{{ product.name }}</a
            >
            @if (product.quantity === 0) {
              <span class="badge danger">Agotado</span>
            } @else if (product.minQuantity > 0 && product.quantity <= product.minQuantity) {
              <span class="badge warning">Quedan {{ product.quantity }}</span>
            } @else {
              <span class="left num">{{ product.quantity }} en stock</span>
            }
          </li>
        }
      </ul>
    </ng-template>
  `,
})
export class DashboardWidget {
  readonly widget = input.required<WidgetId>();
  readonly data = input.required<Dashboard>();

  /** Rows that open another screen are plain text for who does not have it. */
  protected readonly auth = inject(AuthStore);
  protected readonly money = formatCents;
  protected readonly moment = formatDateTime;
  protected readonly numberLabel = ticketNumberLabel;
  protected readonly sequence = ticketSequence;

  protected readonly titleId = computed(() => `dash-${this.widget()}`);
  protected readonly figure = computed(() => figuresOf(this.data())[this.widget()]);
  protected readonly rank = computed(() => ranksOf(this.data())[this.widget()]);
  protected readonly visits = computed(() =>
    this.widget() === 'nextAppointments' ? this.data().appointments?.next : undefined,
  );
  protected readonly slices = computed(() => {
    const stock = this.data().management?.stock;
    return stock ? stockSlices(stock) : [];
  });

  /** «Hoy 18:00», «Mié 6 ene 10:30». */
  protected whenOf({ date, time }: Pick<Appointment, 'date' | 'time'>): string {
    return `${relativeDayWord(date, this.data().to) || shortDayLabel(date)} ${time}`;
  }

  /** «Corte · Lucía»: the service and, in a team, who gives it. */
  protected whatOf({ serviceName, staffName }: Pick<Appointment, 'serviceName' | 'staffName'>) {
    return [serviceName, staffName].filter(Boolean).join(' · ');
  }
}
