import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  APPOINTMENT_STATUS_LABELS,
  type Appointment,
  type AppointmentService,
  type AppointmentStatus,
} from '@rayrecords/shared';
import { AuthStore } from '../../core/auth/auth.store';
import { durationLabel } from '../../core/day-labels';
import { formatCents, telHref } from '../../core/format';
import { Icon } from '../../core/ui/icon';
import { injectIsPhone } from '../../core/ui/viewport';
import { hasProduct, nextStatuses } from './agenda-logic';
import { AppointmentSettingsStore } from './appointment-settings.store';

const UNDO = 'arrow-back-up' as const;
const BRING_BACK = { status: 'confirmed' as const, label: 'Recuperar la cita', icon: UNDO };

/**
 * An appointment to be read: what it is and, at one press each, what is done with it most. Changing
 * it is another state of the same frame, which `AppointmentDialog` draws with its name and time.
 */
@Component({
  selector: 'app-appointment-details',
  imports: [Icon, RouterLink],
  styles: `
    @use '../../core/ui/breakpoints' as bp;
    @use '../../core/ui/surface';

    :host {
      display: grid;
      gap: var(--space-4);
    }

    p {
      margin: 0;
    }

    dl {
      @include surface.inset(0 var(--space-4));

      margin: 0;

      div {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-4);
        min-height: 50px;
      }

      div + div {
        border-top: 1px solid var(--line);
      }

      dt {
        color: var(--muted);
      }

      dd {
        margin: 0;
        padding-block: var(--space-2);
        text-align: right;
        overflow-wrap: anywhere;
      }
    }

    .acts {
      --control-height: 50px;

      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;

      .btn {
        padding-inline: var(--space-3);
      }

      /* An odd one leaves no hole at its side. */
      > :last-child:nth-child(odd) {
        grid-column: 1 / -1;
      }
    }

    @include bp.below(tablet) {
      dl {
        border-radius: var(--radius-xl);
      }
    }

    @include bp.from(tablet) {
      .acts {
        --control-height: var(--control-height-lg);
      }

      .acts:has(> :nth-child(3):last-child) {
        grid-template-columns: repeat(3, 1fr);

        > :last-child {
          grid-column: auto;
        }
      }
    }

    .dd-menu {
      margin-inline: calc(-1 * var(--space-4));
    }
  `,
  template: `
    @if (item().status !== 'confirmed' || item().source === 'online') {
      <p>
        @if (item().status !== 'confirmed') {
          <span
            class="badge"
            [class.warning]="item().status === 'pending'"
            [class.success]="item().status === 'done'"
            [class.danger]="item().status === 'no_show'"
            >{{ labels[item().status] }}</span
          >
        }
        @if (item().source === 'online') {
          <span class="badge">Reserva online</span>
        }
      </p>
    }

    <dl>
      @for (row of rows(); track row.name) {
        <div>
          <dt>{{ row.name }}</dt>
          <dd class="num">
            @if (row.href) {
              <a [href]="row.href">{{ row.value }}</a>
            } @else {
              {{ row.value }}
            }
          </dd>
        </div>
      }
    </dl>

    @if (item().emailFailed) {
      <p class="alert warning" role="alert">
        No se pudo enviar el último email a {{ item().email }}: avisa por teléfono.
      </p>
    }

    <div class="acts">
      @if (isPhone() && item().phone) {
        <a class="btn primary" [href]="tel(item().phone!)"><app-icon name="phone" /> Llamar</a>
      }
      @if (item().status !== 'cancelled') {
        <button type="button" class="btn" (click)="move.emit()">
          <app-icon name="clock" /> Cambiar hora
        </button>
      }
      @for (next of statuses(); track next.status) {
        <button
          type="button"
          class="btn"
          [class.primary]="!isPhone() && item().status === 'pending'"
          [disabled]="saving()"
          (click)="status.emit(next.status)"
        >
          @if (next.icon) {
            <app-icon [name]="next.icon" />
          }
          {{ next.label }}
        </button>
      }
      @if (item().ticketId; as ticket) {
        <a class="btn" [routerLink]="auth.link('/gestion/tickets')" [queryParams]="{ ticket }"
          ><app-icon name="receipt" />
          {{ auth.can('management.tickets') ? 'Ver el ticket' : 'Cobrada' }}</a
        >
      } @else if (chargeable()) {
        <a class="btn" routerLink="/gestion/ventas" [queryParams]="{ cita: item().id }"
          ><app-icon name="cash-banknote" /> Cobrar</a
        >
      }
    </div>

    @if (item().status !== 'cancelled') {
      <div class="dd-menu">
        <button type="button" class="dd-opt" (click)="edit.emit()">
          <app-icon name="pencil" /> Editar la cita
        </button>
        <button type="button" class="dd-opt danger" (click)="cancel.emit()">
          <app-icon name="calendar-off" /> Cancelar la cita
        </button>
      </div>
    }
  `,
})
export class AppointmentDetails {
  protected readonly auth = inject(AuthStore);
  protected readonly isPhone = injectIsPhone();
  private readonly store = inject(AppointmentSettingsStore);

  readonly item = input.required<Appointment>();
  /** What is on offer, to know whether the till can charge it. */
  readonly services = input.required<readonly AppointmentService[]>();
  readonly saving = input(false);
  /** What was asked for: another status, only another time, the whole form, or cancelling it. */
  readonly status = output<AppointmentStatus>();
  readonly move = output<void>();
  readonly edit = output<void>();
  readonly cancel = output<void>();

  protected readonly labels = APPOINTMENT_STATUS_LABELS;
  protected readonly tel = telHref;

  protected readonly rows = computed(() => {
    const { serviceName, minutes, priceCents, phone, email, notes } = this.item();
    const rows: { name: string; value?: string; href?: string }[] = [
      {
        name: 'Servicio',
        value: [serviceName, durationLabel(minutes)].filter(Boolean).join(' · '),
      },
      { name: 'Con', value: this.store.team() ? this.store.nameOf(this.item()) : '' },
      { name: 'Precio', value: priceCents === undefined ? '' : formatCents(priceCents) },
      // On a phone there is a button for it.
      { name: 'Teléfono', value: phone, ...(phone && !this.isPhone() && { href: telHref(phone) }) },
      { name: 'Email', value: email },
      { name: 'Notas', value: notes },
    ];
    return rows.filter((row) => row.value);
  });
  /** The good one first. What is charged is what it is until its ticket is voided. */
  protected readonly statuses = computed(() => {
    const { status, ticketId } = this.item();
    if (ticketId) return [];
    if (status === 'cancelled') return [BRING_BACK];
    const marked = status === 'done' || status === 'no_show';
    return nextStatuses(status)
      .reverse()
      .map((next) => ({
        ...next,
        icon: marked ? UNDO : next.status === 'no_show' ? null : ('check' as const),
      }));
  });
  protected readonly chargeable = computed(
    () =>
      this.auth.can('management.sales') &&
      !this.item().ticketId &&
      hasProduct(this.item(), this.services()),
  );
}
