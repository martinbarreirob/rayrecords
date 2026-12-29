import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  APPOINTMENT_STATUS_LABELS,
  type Appointment,
  type AppointmentStatus,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { dayTitle, durationLabel, relativeDayWord } from '../../core/day-labels';
import { formatCents, telHref } from '../../core/format';
import { CardModal } from '../../core/ui/card-modal';
import { DateField } from '../../core/ui/date-field';
import { Icon } from '../../core/ui/icon';
import { TimeField } from '../../core/ui/time-field';
import { endTime, hasProduct, nextStatuses, whenProblem } from './agenda-logic';
import { injectAppointmentSaver } from './appointment-saver';
import { AppointmentSettingsStore } from './appointment-settings.store';

/**
 * An appointment on a phone: what it is and, at one press each, what is done with it most. Its time
 * is changed right here; the rest, in the whole dialog.
 */
@Component({
  selector: 'app-appointment-sheet',
  imports: [CardModal, DateField, Icon, RouterLink, TimeField],
  styles: `
    @use '../../core/ui/surface';

    .when {
      color: var(--muted);
    }

    header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: var(--space-3);

      h2 {
        font-size: var(--text-xl);
        font-weight: 700;
      }

      .btn {
        margin-right: -8px;
      }
    }

    .body {
      display: grid;
      gap: var(--space-4);
      padding: 0 var(--space-4) var(--space-4);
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
    }

    .alert {
      margin: 0;
    }
  `,
  template: `
    <app-card-modal [label]="'Cita de ' + item().name" (closed)="closed.emit()">
      <div class="body">
        <header>
          <div>
            <p class="when num">{{ when() }}</p>
            <h2>{{ item().name }}</h2>
          </div>
          <button type="button" class="btn ghost icon" aria-label="Cerrar" (click)="close()">
            <app-icon name="x" />
          </button>
        </header>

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
              <dd class="num">{{ row.value }}</dd>
            </div>
          }
        </dl>

        @if (item().emailFailed) {
          <p class="alert warning" role="alert">
            No se pudo enviar el último email a {{ item().email }}: avisa por teléfono.
          </p>
        }

        @if (moving()) {
          <form class="acts" novalidate (submit)="move($event)">
            <div class="field">
              <label for="sheet-time">Hora</label>
              <app-time-field
                inputId="sheet-time"
                [required]="true"
                [value]="time()"
                (valueChange)="time.set($event); clash.set(false)"
              />
            </div>
            <div class="field">
              <label for="sheet-date">Día</label>
              <app-date-field
                inputId="sheet-date"
                [required]="true"
                [value]="date()"
                (valueChange)="date.set($event); clash.set(false)"
              />
            </div>
            <button type="button" class="btn" (click)="moving.set(false)">Volver</button>
            <button
              type="submit"
              class="btn primary"
              [disabled]="saving() || !!problem() || same()"
            >
              {{ clash() ? 'Guardar igualmente' : 'Guardar' }}
            </button>
          </form>
        } @else if (cancelling()) {
          <p>
            ¿Cancelar la cita?
            {{ item().email ? 'Se avisa por email a ' + item().email + '.' : '' }}
          </p>
          <div class="acts">
            <button type="button" class="btn" (click)="cancelling.set(false)">No</button>
            <button
              type="button"
              class="btn danger"
              [disabled]="saving()"
              (click)="setStatus('cancelled')"
            >
              Sí, cancelar
            </button>
          </div>
        } @else {
          <div class="acts">
            @if (item().phone; as phone) {
              <a class="btn primary" [href]="tel(phone)"><app-icon name="phone" /> Llamar</a>
            }
            <button type="button" class="btn" (click)="startMove()">
              <app-icon name="clock" /> Cambiar hora
            </button>
            @for (next of statuses(); track next.status) {
              <button
                type="button"
                class="btn"
                [disabled]="saving()"
                (click)="setStatus(next.status)"
              >
                @if (next.status !== 'no_show') {
                  <app-icon name="check" />
                }
                {{ next.label }}
              </button>
            }
            @if (chargeable()) {
              <a class="btn" routerLink="/gestion/ventas" [queryParams]="{ cita: item().id }"
                ><app-icon name="cash-banknote" /> Cobrar</a
              >
            }
          </div>
        }
        @if (error(); as message) {
          <p class="alert" role="alert">{{ message }}</p>
        }
      </div>

      <div class="dd-menu ruled">
        <button type="button" class="dd-opt" (click)="edit.emit()">
          <app-icon name="pencil" /> Editar la cita
        </button>
        <button type="button" class="dd-opt danger" (click)="startCancel()">
          <app-icon name="calendar-off" /> Cancelar la cita
        </button>
      </div>
    </app-card-modal>
  `,
})
export class AppointmentSheet {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);
  private readonly store = inject(AppointmentSettingsStore);
  private readonly modal = viewChild.required(CardModal);

  readonly item = input.required<Appointment>();
  readonly today = input.required<string>();
  /** Something changed; the day to show, or `null` to stay where the agenda is. */
  readonly saved = output<string | null>();
  readonly edit = output<void>();
  readonly closed = output<void>();

  protected readonly labels = APPOINTMENT_STATUS_LABELS;
  protected readonly tel = telHref;
  protected readonly moving = signal(false);
  protected readonly cancelling = signal(false);
  private readonly saver = injectAppointmentSaver<string | null>({
    saved: (day) => this.saved.emit(day),
    canForce: () => this.moving(),
  });
  protected readonly saving = this.saver.saving.asReadonly();
  protected readonly error = this.saver.error;
  protected readonly clash = this.saver.clash;
  protected readonly date = signal('');
  protected readonly time = signal('');

  protected readonly when = computed(() => {
    const { date, time } = this.item();
    const day = relativeDayWord(date, this.today()) || dayTitle(date);
    return `${day}, de ${time} a ${endTime(this.item())}`;
  });
  protected readonly rows = computed(() => {
    const { serviceName, minutes, priceCents, phone, notes } = this.item();
    return [
      {
        name: 'Servicio',
        value: [serviceName, durationLabel(minutes)].filter(Boolean).join(' · '),
      },
      { name: 'Con', value: this.store.team() ? this.store.nameOf(this.item()) : '' },
      { name: 'Precio', value: priceCents === undefined ? '' : formatCents(priceCents) },
      { name: 'Teléfono', value: phone },
      { name: 'Notas', value: notes },
    ].filter((row) => row.value);
  });
  /** The good one first. */
  protected readonly statuses = computed(() => nextStatuses(this.item().status).reverse());
  protected readonly chargeable = computed(
    () =>
      this.auth.can('management.sales') &&
      !this.item().ticketId &&
      hasProduct(this.item(), this.store.value().services),
  );
  protected readonly problem = computed(() => whenProblem(this.date(), this.time()));
  protected readonly same = computed(
    () => this.date() === this.item().date && this.time() === this.item().time,
  );

  protected close(): void {
    this.modal().close();
  }

  protected startMove(): void {
    this.date.set(this.item().date);
    this.time.set(this.item().time);
    this.error.set('');
    this.clash.set(false);
    this.moving.set(true);
  }

  protected startCancel(): void {
    this.moving.set(false);
    this.error.set('');
    this.cancelling.set(true);
  }

  protected move(event: Event): void {
    event.preventDefault();
    const date = this.date();
    this.saver.run(
      this.api.updateAppointment(this.item().id, {
        date,
        time: this.time(),
        force: this.clash(),
      }),
      `Cita de ${this.item().name} cambiada.`,
      date,
    );
  }

  protected setStatus(status: AppointmentStatus): void {
    this.saver.setStatus(this.item(), status, null);
  }
}
