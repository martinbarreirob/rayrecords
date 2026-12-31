import { Component, computed, inject, input, output, signal } from '@angular/core';
import {
  fromMinutes,
  toMinutes,
  type Appointment,
  type AppointmentStatus,
  type Now,
} from '@rayrecords/shared';
import { durationLabel } from '../../core/day-labels';
import { formatCents, telHref } from '../../core/format';
import { Icon } from '../../core/ui/icon';
import { dayRows, endTime, itemTitle, type DayAgenda, type DayRow } from './agenda-logic';
import { AppointmentSettingsStore } from './appointment-settings.store';

/**
 * A day of the agenda on a phone: who is here now, with what can be done, and the list of the day
 * with its free stretches, each with the button to take it. What already went by today is folded. With
 * several agendas (a team) it is only the list, each appointment with whose it is.
 */
@Component({
  selector: 'app-agenda-day',
  imports: [Icon],
  styles: `
    @use '../../core/ui/surface';

    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-3);
    }

    .now-card {
      @include surface.card(var(--space-4));

      .top {
        display: flex;
        align-items: center;
        gap: var(--space-3);
      }

      button.who {
        flex: 1 1 auto;
        min-width: 0;
        padding: 0;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        text-align: left;
      }

      strong {
        display: block;
        font-size: var(--text-lg);
        font-weight: 600;
      }

      .acts {
        display: flex;
        gap: var(--space-2);
        margin-top: var(--space-3);

        .btn {
          flex: 1 1 0;
        }
      }
    }

    .muted {
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .list {
      @include surface.card(0);

      overflow: hidden;
      margin: 0;
      list-style: none;
    }

    li + li {
      border-top: 1px solid var(--line);
    }

    .row {
      display: flex;
      flex-wrap: nowrap;
      align-items: center;
      gap: var(--space-3);
      width: 100%;
      min-height: 60px;
      padding: var(--space-2) var(--space-4);
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
    }

    button.row {
      cursor: pointer;

      &:focus-visible {
        outline-offset: -2px;
      }
    }

    .at {
      flex: none;
      width: 3rem;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }

    .body {
      flex: 1 1 auto;
      min-width: 0;

      strong {
        display: block;
        font-weight: 600;
      }
    }

    .free,
    .closed {
      background: var(--surface-2);
      color: var(--muted);

      .at {
        font-weight: 500;
      }
    }

    .free .btn {
      --control: var(--surface);
    }

    .closed {
      min-height: 40px;
      font-size: var(--text-sm);

      .at {
        font-size: var(--text-base);
      }
    }

    .block {
      background: repeating-linear-gradient(
        135deg,
        var(--surface-2) 0 6px,
        var(--surface-3) 6px 12px
      );
    }

    .cancelled strong {
      color: var(--muted);
      text-decoration: line-through;
    }

    .check {
      flex: none;
      color: var(--success);
    }

    .warn {
      flex: none;
      color: var(--danger);
    }

    .past {
      min-height: 48px;
      color: var(--muted);

      app-icon {
        margin-left: auto;
      }
    }
  `,
  template: `
    @if (current(); as a) {
      <section class="now-card" aria-label="Ahora">
        <div class="top">
          <button type="button" class="who" (click)="open.emit(a)">
            <span class="muted">Ahora, hasta las {{ end(a) }}</span>
            <strong class="truncate">{{ title(a) }}</strong>
            <span class="muted">{{ details(a) }}</span>
          </button>
          @if (a.phone) {
            <a class="btn icon" [href]="tel(a.phone)" [attr.aria-label]="'Llamar a ' + a.name"
              ><app-icon name="phone"
            /></a>
          }
        </div>
        <div class="acts">
          <button type="button" class="btn" (click)="mark.emit({ item: a, status: 'done' })">
            <app-icon name="check" /> Atendida
          </button>
          <button type="button" class="btn" (click)="mark.emit({ item: a, status: 'no_show' })">
            No vino
          </button>
        </div>
      </section>
    }

    @if (allRows().length > 0) {
      <ul class="list" [attr.aria-label]="'Agenda del día'">
        @if (past().length > 0) {
          <li>
            <button
              type="button"
              class="row past"
              [attr.aria-expanded]="showPast()"
              (click)="showPast.set(!showPast())"
            >
              {{ past().length === 1 ? '1 cita anterior' : past().length + ' citas anteriores' }}
              <app-icon [name]="showPast() ? 'chevron-up' : 'chevron-down'" />
            </button>
          </li>
        }
        @for (
          row of shownRows();
          track row.kind + row.start + (row.kind === 'item' ? row.item.id : '')
        ) {
          <li>
            @switch (row.kind) {
              @case ('free') {
                <div class="row free">
                  <span class="at">{{ clock(row.start) }}</span>
                  <span class="body">Libre {{ duration(row.minutes) }}</span>
                  <button
                    type="button"
                    class="btn sm"
                    [attr.aria-label]="'Nueva cita a las ' + clock(row.start)"
                    (click)="take.emit(clock(row.start))"
                  >
                    <app-icon name="plus" /> Cita
                  </button>
                </div>
              }
              @case ('closed') {
                <div class="row closed">
                  <span class="at">{{ clock(row.start) }}</span>
                  Cerrado hasta las {{ clock(row.until) }}
                </div>
              }
              @case ('item') {
                <button
                  type="button"
                  class="row"
                  [class.block]="row.item.kind === 'block'"
                  [class.cancelled]="row.item.status === 'cancelled'"
                  (click)="open.emit(row.item)"
                >
                  <span class="at">{{ row.item.time }}</span>
                  <span class="body">
                    <strong class="truncate">{{ title(row.item) }}</strong>
                    <span class="muted">{{ what(row.item) }}</span>
                  </span>
                  @if (row.item.emailFailed) {
                    <app-icon class="warn" name="alert-circle" title="No se pudo enviar el email" />
                  }
                  @switch (row.item.status) {
                    @case ('pending') {
                      <span class="badge warning">Por confirmar</span>
                    }
                    @case ('no_show') {
                      <span class="badge danger">No vino</span>
                    }
                    @case ('done') {
                      <app-icon class="check" name="check" title="Atendida" />
                    }
                  }
                  @if (row.item.kind === 'appointment') {
                    <span
                      [class]="'hue-dot hue-' + store.colorOf(row.item)"
                      aria-hidden="true"
                    ></span>
                  }
                </button>
              }
            }
          </li>
        }
      </ul>
    } @else if (!current()) {
      <p class="empty">{{ hours() }}. {{ openToday() ? 'No queda nada para hoy.' : '' }}</p>
    }
  `,
})
export class AgendaDay {
  protected readonly store = inject(AppointmentSettingsStore);

  readonly day = input.required<string>();
  /** Of whom to show the day. */
  readonly agendas = input.required<readonly DayAgenda[]>();
  /** What is said of a day with nothing in it. */
  readonly hours = input('');
  readonly now = input.required<Now>();

  readonly open = output<Appointment>();
  readonly mark = output<{ item: Appointment; status: AppointmentStatus }>();
  /** A new appointment at the start of a free stretch. */
  readonly take = output<string>();

  protected readonly clock = fromMinutes;
  protected readonly tel = telHref;
  protected readonly duration = durationLabel;
  protected readonly title = itemTitle;
  protected readonly end = endTime;
  protected readonly showPast = signal(false);

  private readonly alone = computed(() => this.agendas().length === 1);
  private readonly items = computed(() => this.agendas().flatMap((a) => a.items));
  private readonly isToday = computed(() => this.day() === this.now().date);
  protected readonly current = computed(() => {
    if (!this.isToday() || !this.alone()) return null;
    const { minutes } = this.now();
    return (
      this.items().find((a) => {
        const start = toMinutes(a.time);
        return (
          a.kind === 'appointment' &&
          a.status === 'confirmed' &&
          start <= minutes &&
          minutes < start + a.minutes
        );
      }) ?? null
    );
  });
  protected readonly allRows = computed<DayRow[]>(() =>
    dayRows({
      day: this.day(),
      // Free is free when it is of somebody: between several people there is always one.
      ranges: this.alone() ? this.agendas()[0]!.ranges : [],
      items: this.items(),
      now: this.now(),
      // Where not even the shortest service fits there is nothing to offer.
      least: this.store.least(),
    }).filter((row) => row.kind !== 'item' || row.item.id !== this.current()?.id),
  );
  protected readonly past = computed(() =>
    this.isToday()
      ? this.allRows().filter(
          (row) => row.kind === 'item' && row.start + row.item.minutes <= this.now().minutes,
        )
      : [],
  );
  protected readonly shownRows = computed(() => {
    const past = this.past();
    return this.showPast() ? this.allRows() : this.allRows().filter((row) => !past.includes(row));
  });
  protected readonly openToday = computed(
    () => this.isToday() && this.agendas().some((a) => a.ranges.length > 0),
  );

  /** «Corte · 30 min», or with whom when there are several. */
  protected what(item: Appointment): string {
    const more = this.alone() ? durationLabel(item.minutes) : this.store.nameOf(item);
    return [item.serviceName, more].filter(Boolean).join(' · ');
  }

  protected details(item: Appointment): string {
    const price = item.priceCents === undefined ? '' : formatCents(item.priceCents);
    return [item.serviceName, price].filter(Boolean).join(' · ');
  }
}
