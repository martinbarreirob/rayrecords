import { Component, ElementRef, computed, input, output, viewChild } from '@angular/core';
import {
  RESERVATION_STATUS_LABELS,
  type Reservation,
  type ReservationStatus,
} from '@rayrecords/shared';
import { Icon } from '../../core/ui/icon';
import { STATUS_BADGE, statusActions, type StatusAction } from './reservations-logic';

let nextId = 0;

/**
 * One reservation on the board: a light card with a coloured status circle next to the name (its
 * status also as text for screen readers), the party and the table; with `full` also the phone,
 * the needs (VIP, accesible, trona), the notes and the status in words. Pressing it opens a small
 * panel at its foot with the status actions it allows and «Editar»; Escape closes it.
 */
@Component({
  selector: 'app-reservation-card',
  imports: [Icon],
  host: { class: 'reservation-card', '[class.closed]': 'closed()' },
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    /* As light as a menu in the dark theme, so its controls are the ones of a menu. */
    :host {
      --control: var(--menu-fill);
      --control-hover: var(--surface-4);
      --row-hover: var(--menu-hover);

      display: block;
      overflow: hidden;
      border-radius: var(--radius-sm);
      background: var(--note);
    }

    /* Over and done with: it steps back into the lane. */
    :host(.closed) {
      background: color-mix(in srgb, var(--note) 45%, transparent);
    }

    .card-btn {
      display: grid;
      gap: 2px;
      width: 100%;
      padding: 10px var(--space-3);
      border: 0;
      background: none;
      color: var(--text);
      font: inherit;
      text-align: left;
      cursor: pointer;

      &:hover {
        background: var(--row-hover);
      }

      /* The host clips an outline drawn outside. */
      &:focus-visible {
        border-radius: var(--radius-sm);
        outline-offset: -2px;
      }

      &.closed {
        color: var(--muted);
      }
    }

    .line {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
    }

    .name {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .meta,
    .notes {
      color: var(--muted);
      font-size: var(--text-sm);
      line-height: 18px;
      font-variant-numeric: tabular-nums;
    }

    .meta app-icon {
      vertical-align: -1px;
    }

    .flags {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: 6px;
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .notes {
      display: -webkit-box;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }

    .badge {
      justify-self: start;
      margin-top: var(--space-1);
    }

    /* The status circle: a colour and a shape per status, so it reads without colour too. */
    .status-dot {
      flex: none;
      width: 10px;
      height: 10px;
      border-radius: 50%;

      &.pending {
        background: var(--warning-solid);
      }

      &.confirmed {
        background: var(--accent-text);
      }

      &.seated {
        background: var(--success-solid);
      }

      &.finished {
        border: 2px solid var(--line-strong);
      }

      &.no_show {
        background: var(--danger-solid);
      }

      &.cancelled {
        border: 2px dashed var(--line-strong);
      }
    }

    .panel {
      display: grid;
      gap: var(--space-2);
      margin: 0 var(--space-3);
      padding: var(--space-3) 0;
      border-top: 1px solid var(--line);
    }

    .panel .contact {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-3);
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .panel .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: var(--space-1);

      .btn.primary {
        flex: 1 1 100%;
      }

      .btn:not(.primary) {
        flex: 1 1 auto;
      }
    }

    @include bp.below(tablet) {
      :host {
        border-radius: var(--radius-lg);
      }

      .card-btn {
        padding: 14px var(--space-4);
      }

      .panel {
        margin: 0 var(--space-4);
      }

      .panel .btn {
        min-height: var(--touch-target);
      }
    }
  `,
  template: `
    <button
      #card
      type="button"
      class="card-btn"
      [class.closed]="closed()"
      [attr.aria-expanded]="expanded()"
      [attr.aria-controls]="expanded() ? panelId : null"
      (click)="toggled.emit()"
    >
      <span class="line">
        <span
          class="status-dot"
          [class]="'status-dot ' + reservation().status"
          [title]="statusLabel()"
          aria-hidden="true"
        ></span>
        <span class="sr-only">{{ statusLabel() }}:</span>
        <span class="name">{{ reservation().name }}</span>
        @if (full()) {
          <span class="flags">
            @if (reservation().needs.vip) {
              <app-icon name="star" title="VIP" /><span class="sr-only">VIP</span>
            }
            @if (reservation().needs.accessible) {
              <app-icon name="wheelchair" title="Accesible" /><span class="sr-only">Accesible</span>
            }
            @if (reservation().needs.highChair) {
              <span title="Trona">Trona</span>
            }
          </span>
        }
      </span>
      <span class="meta"
        >{{ reservation().partySize }} pers. · {{ tableText() }}
        @if ((full() || expanded()) && reservation().locked && reservation().tableIds.length) {
          <app-icon name="lock" title="Mesa fijada a mano" /><span class="sr-only">(fijada)</span>
        }
        @if (showTime()) {
          · {{ reservation().time }}
        }
      </span>
      @if (full()) {
        @if (reservation().phone || reservation().email) {
          <span class="meta">{{ reservation().phone || reservation().email }}</span>
        }
        @if (reservation().notes) {
          <span class="notes">{{ reservation().notes }}</span>
        }
        <span [class]="'badge bare ' + tone()" aria-hidden="true">{{ statusLabel() }}</span>
      }
    </button>

    @if (expanded()) {
      <div
        class="panel"
        role="group"
        [id]="panelId"
        [attr.aria-label]="'Reserva de ' + reservation().name"
        (keydown.escape)="close()"
      >
        <p class="contact">
          <span>{{ reservation().time }} · {{ statusLabel() }}</span>
          @if (reservation().phone) {
            <a [href]="'tel:' + reservation().phone"
              ><app-icon name="phone" /> {{ reservation().phone }}</a
            >
          } @else if (reservation().email) {
            <span>{{ reservation().email }}</span>
          }
          @if (needs()) {
            <span>{{ needs() }}</span>
          }
        </p>
        @if (reservation().notes) {
          <p class="contact">{{ reservation().notes }}</p>
        }
        <div class="actions">
          @for (action of actions(); track action.status) {
            <button
              type="button"
              class="btn sm"
              [class.primary]="action.primary"
              [class.danger]="action.danger"
              [attr.aria-label]="action.label + ': ' + reservation().name"
              [title]="action.label"
              [disabled]="busy()"
              (click)="statusPicked.emit(action.status)"
            >
              <app-icon [name]="action.icon" />
              {{ action.status === 'undo' ? 'Deshacer' : action.label }}
            </button>
          }
          <button
            type="button"
            class="btn sm ghost"
            [attr.aria-label]="'Editar: ' + reservation().name"
            (click)="edit.emit()"
          >
            <app-icon name="pencil" /> Editar
          </button>
        </div>
      </div>
    }
  `,
})
export class ReservationCard {
  private readonly card = viewChild.required<ElementRef<HTMLButtonElement>>('card');

  readonly reservation = input.required<Reservation>();
  /** The tables of the reservation as the plan names them («4+5»), empty without one. */
  readonly tables = input('');
  /** Full card (zoomed in): phone, needs, notes and the status in words. */
  readonly full = input(false);
  /** Shows the time, for a reservation that is not on the hour of its slot (21:15 in 21:00). */
  readonly showTime = input(false);
  readonly expanded = input(false);
  readonly busy = input(false);

  readonly toggled = output<void>();
  readonly statusPicked = output<ReservationStatus | 'undo'>();
  readonly edit = output<void>();

  protected readonly panelId = `reservation-panel-${++nextId}`;

  protected readonly statusLabel = computed(
    () => RESERVATION_STATUS_LABELS[this.reservation().status],
  );
  protected readonly tone = computed(() => STATUS_BADGE[this.reservation().status]);
  protected readonly closed = computed(() =>
    ['finished', 'no_show', 'cancelled'].includes(this.reservation().status),
  );
  protected readonly tableText = computed(() =>
    this.tables() ? `Mesa ${this.tables()}` : 'Sin mesa',
  );
  protected readonly needs = computed(() => {
    const n = this.reservation().needs;
    return [n.vip && 'VIP', n.accessible && 'Accesible', n.highChair && 'Trona']
      .filter(Boolean)
      .join(' · ');
  });
  protected readonly actions = computed((): StatusAction[] => statusActions(this.reservation()));

  protected close(): void {
    this.toggled.emit();
    this.card().nativeElement.focus();
  }
}
