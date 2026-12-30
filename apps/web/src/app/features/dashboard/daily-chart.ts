import { Component, computed, input, signal } from '@angular/core';
import type { Dashboard } from '@rayrecords/shared';
import { IfCan } from '../../core/auth/if-can';
import { formatCents } from '../../core/format';
import { RouterLink } from '@angular/router';
import {
  axisDays,
  bestDay,
  dayBars,
  longDay,
  originLabel,
  shortDay,
  type DayBar,
} from './dashboard-logic';

/**
 * What came in each day of the period: one bar per day, the best one in the accent colour, and over
 * them the best day or the one under the pointer.
 */
@Component({
  selector: 'app-daily-chart',
  imports: [IfCan, RouterLink],
  styleUrls: ['./widget.scss', './daily-chart.scss'],
  template: `
    <section class="card" aria-labelledby="dash-daily">
      <header class="card-head">
        <h2 id="dash-daily">Ingresos por día</h2>
        <p class="readout muted" aria-hidden="true">
          @if (hovered(); as day) {
            <strong class="num">{{ money(day.totalCents) }}</strong>
            {{ long(day.date) }}
            @if (origin(day); as from) {
              · {{ from }}
            }
          } @else if (best(); as top) {
            Mejor día: <strong class="num">{{ money(top.totalCents) }}</strong> el
            {{ short(top.date) }}
          }
        </p>
      </header>
      @if (best(); as top) {
        <div class="plot" aria-hidden="true">
          <span class="plot-max num">{{ money(top.totalCents) }}</span>
          <div class="bars" [class.hovering]="hovered()" (mouseleave)="hovered.set(null)">
            @for (bar of bars(); track bar) {
              <span
                class="slot"
                [class.active]="hovered() === bar"
                [style.--at]="$index / $count"
                (mouseenter)="hovered.set(bar)"
              >
                <span
                  class="bar"
                  [class.best]="bar.date === top.date"
                  [class.zero]="!bar.height"
                  [style.height.%]="bar.height"
                ></span>
                @if (hovered() === bar) {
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
              Ingresos de cada día del periodo
            </caption>
            <thead>
              <tr>
                <th scope="col">Día</th>
                <th scope="col">Ingresos</th>
                <th scope="col">De dónde</th>
              </tr>
            </thead>
            <tbody>
              @for (bar of bars(); track bar) {
                <tr>
                  <th scope="row">{{ long(bar.date) }}</th>
                  <td>{{ money(bar.totalCents) }}</td>
                  <td>{{ origin(bar) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="none">
          Sin ingresos en este periodo.
          <a *appIfCan="'/gestion/ventas'" routerLink="/gestion/ventas">Hacer una venta</a>
          <a *appIfCan="'/citas/agenda'" routerLink="/citas/agenda">Abrir la agenda</a>
        </p>
      }
    </section>
  `,
})
export class DailyChart {
  readonly income = input.required<Dashboard['income']>();

  protected readonly money = formatCents;
  protected readonly short = shortDay;
  protected readonly long = longDay;
  protected readonly origin = originLabel;

  protected readonly bars = computed(() => dayBars(this.income().days));
  protected readonly axis = computed(() => axisDays(this.income().days));
  protected readonly best = computed(() => bestDay(this.income().days));
  /** The day under the pointer. */
  protected readonly hovered = signal<DayBar | null>(null);

  /** Over the middle of its bar, and never past the edges of the plot. */
  protected tipLeft(index: number, count: number): string {
    return `clamp(48px, ${((index + 0.5) / count) * 100}%, calc(100% - 48px))`;
  }
}
