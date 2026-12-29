import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_STEP_MINUTES,
  MAX_APPOINTMENT_MINUTES,
  MAX_BLOCK_MINUTES,
  isEmail,
  type Appointment,
  type AppointmentService,
  type AppointmentStaff,
  type AppointmentStatus,
} from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { durationLabel } from '../../core/day-labels';
import { formatCents, telHref } from '../../core/format';
import { DateField } from '../../core/ui/date-field';
import { Icon } from '../../core/ui/icon';
import { TimeField } from '../../core/ui/time-field';
import { clientProblem, hasProduct, nextStatuses, whenProblem } from './agenda-logic';
import { injectAppointmentSaver } from './appointment-saver';

/** A new appointment, with whatever is known of it. */
export interface NewAppointment {
  date: string;
  time: string;
  /** Who gives it, in a team. */
  staffId?: string;
  serviceId?: string;
  minutes?: number;
  name?: string;
  phone?: string;
}

/** What the dialog opens with: an appointment of the agenda, or where a new one starts. */
export type AppointmentDraft = { item: Appointment } | NewAppointment;

interface Fields {
  kind: 'appointment' | 'block';
  date: string;
  time: string;
  minutes: number;
  staffId: string;
  serviceId: string;
  name: string;
  phone: string;
  email: string;
  notes: string;
}

/**
 * An appointment or a blocked stretch: creates it, edits it and moves its status. Over another
 * appointment the API refuses once and the button becomes «Guardar igualmente».
 */
@Component({
  selector: 'app-appointment-dialog',
  imports: [DateField, DialogModule, Icon, RouterLink, TimeField],
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    .grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--space-3) var(--space-4);
    }

    .wide {
      grid-column: 1 / -1;
    }

    .segmented {
      justify-self: start;
    }

    .state {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      margin-bottom: var(--space-4);
    }

    .call {
      margin-left: auto;
    }

    .state + .alert {
      margin-bottom: var(--space-4);
    }

    .start {
      margin-right: auto;
    }

    @include bp.below(tablet) {
      .grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .when-date {
        grid-column: 1 / -1;
      }
    }
  `,
  template: `
    <p-dialog
      [header]="title()"
      [visible]="true"
      (visibleChange)="$event || closed.emit()"
      [modal]="true"
      [draggable]="false"
      [dismissableMask]="!dirty()"
      [style]="{ width: 'min(620px, 94vw)' }"
      [breakpoints]="{ '767px': '100vw' }"
    >
      @if (item(); as a) {
        @if (a.kind === 'appointment') {
          <div class="state">
            <span
              class="badge"
              [class.warning]="a.status === 'pending'"
              [class.success]="a.status === 'done'"
              [class.danger]="a.status === 'no_show'"
              >{{ labels[a.status] }}</span
            >
            @if (a.source === 'online') {
              <span class="badge">Reserva online</span>
            }
            @if (a.priceCents !== undefined) {
              <span class="num">{{ price(a.priceCents) }}</span>
            }
            @if (a.ticketId) {
              <a
                class="btn sm"
                [routerLink]="auth.link('/gestion/tickets')"
                [queryParams]="{ ticket: a.ticketId }"
                ><app-icon name="receipt" />
                {{ auth.can('management.tickets') ? 'Ver el ticket' : 'Cobrada' }}</a
              >
            } @else if (chargeable()) {
              <a class="btn sm" routerLink="/gestion/ventas" [queryParams]="{ cita: a.id }"
                ><app-icon name="cash-banknote" /> Cobrar</a
              >
            }
            @if (a.phone) {
              <a class="btn sm call" [href]="tel(a.phone)"
                ><app-icon name="phone" /> {{ a.phone }}</a
              >
            }
          </div>
          @if (a.emailFailed) {
            <p class="alert warning state" role="alert">
              No se pudo enviar el último email a {{ a.email }}: avisa por teléfono.
            </p>
          }
        }
      }

      <form id="appointment-form" class="grid" novalidate (submit)="submit($event)">
        @if (!item()) {
          <div class="segmented wide" role="group" aria-label="Qué se añade">
            <button
              type="button"
              [attr.aria-pressed]="!isBlock()"
              (click)="patch({ kind: 'appointment' })"
            >
              Cita
            </button>
            <button
              type="button"
              [attr.aria-pressed]="isBlock()"
              (click)="patch({ kind: 'block' })"
            >
              Bloquear tiempo
            </button>
          </div>
        }
        @if (!isBlock()) {
          <label class="field wide">
            <span>Servicio</span>
            <select
              id="appointment-service"
              class="select"
              [value]="fields().serviceId"
              (change)="pickService($any($event.target).value)"
            >
              @if (!fields().serviceId) {
                <option value="" selected>Elige un servicio</option>
              }
              @for (s of options(); track s.id) {
                <option [value]="s.id" [selected]="s.id === fields().serviceId">
                  {{ s.name }} · {{ duration(s.minutes) }}
                </option>
              }
            </select>
          </label>
        }
        @if (people().length > 0) {
          <label class="field wide">
            <span>Con quién</span>
            <select
              id="appointment-staff"
              class="select"
              (change)="patch({ staffId: $any($event.target).value })"
            >
              @if (!known()) {
                <option [value]="fields().staffId" selected>
                  {{ item()?.staffName ?? 'Elige quién' }}
                </option>
              }
              @for (p of people(); track p.id) {
                <option [value]="p.id" [selected]="p.id === fields().staffId">{{ p.name }}</option>
              }
            </select>
          </label>
        }
        <div class="field when-date">
          <label for="appointment-date">Día</label>
          <app-date-field
            inputId="appointment-date"
            [required]="true"
            [value]="fields().date"
            (valueChange)="patch({ date: $event })"
          />
        </div>
        <div class="field">
          <label for="appointment-time">Hora</label>
          <app-time-field
            inputId="appointment-time"
            [value]="fields().time"
            (valueChange)="patch({ time: $event })"
          />
        </div>
        <label class="field">
          <span>Minutos</span>
          <input
            id="appointment-minutes"
            class="input"
            type="number"
            min="5"
            step="5"
            [max]="maxMinutes()"
            [value]="fields().minutes || ''"
            (input)="patch({ minutes: +$any($event.target).value })"
          />
        </label>
        <label class="field wide">
          <span>{{ isBlock() ? 'Motivo (opcional)' : 'Nombre' }}</span>
          <input
            id="appointment-name"
            class="input"
            maxlength="80"
            autocomplete="off"
            [value]="fields().name"
            (input)="patch({ name: $any($event.target).value })"
          />
        </label>
        @if (!isBlock()) {
          <label class="field">
            <span>Teléfono (opcional)</span>
            <input
              id="appointment-phone"
              class="input"
              type="tel"
              maxlength="32"
              autocomplete="off"
              [value]="fields().phone"
              (input)="patch({ phone: $any($event.target).value })"
            />
          </label>
          <label class="field" style="grid-column: span 2">
            <span>Email (opcional)</span>
            <input
              id="appointment-email"
              class="input"
              type="email"
              maxlength="254"
              autocomplete="off"
              [value]="fields().email"
              (input)="patch({ email: $any($event.target).value })"
            />
          </label>
          <label class="field wide">
            <span>Notas internas (opcional)</span>
            <textarea
              id="appointment-notes"
              class="textarea"
              rows="2"
              maxlength="500"
              [value]="fields().notes"
              (input)="patch({ notes: $any($event.target).value })"
            ></textarea>
          </label>
          @if (fields().email.trim()) {
            <p class="hint wide">
              Si la cita aún no ha pasado, el cliente recibe un email cuando se crea, se cambia de
              hora o se cancela.
            </p>
          }
        }
      </form>

      <ng-template #footer>
        <div class="dialog-foot">
          @if (problem() && touched()) {
            <p class="alert" role="alert">{{ problem() }}</p>
          }
          @if (error(); as message) {
            <p class="alert" role="alert">{{ message }}</p>
          }
          @if (item(); as a) {
            @if (a.kind === 'block') {
              <button
                type="button"
                class="btn ghost danger start"
                [disabled]="saving()"
                (click)="removeBlock(a)"
              >
                <app-icon name="trash" /> Quitar bloqueo
              </button>
            } @else if (confirmingCancel()) {
              <span class="start">¿Cancelar la cita?</span>
              <button type="button" class="btn" (click)="confirmingCancel.set(false)">No</button>
              <button
                type="button"
                class="btn danger"
                [disabled]="saving()"
                (click)="setStatus(a, 'cancelled')"
              >
                Sí, cancelar
              </button>
            } @else if (a.status === 'cancelled') {
              <button
                type="button"
                class="btn"
                [disabled]="saving()"
                (click)="setStatus(a, 'confirmed')"
              >
                <app-icon name="arrow-back-up" /> Recuperar la cita
              </button>
            } @else {
              <button
                type="button"
                class="btn ghost danger start"
                (click)="confirmingCancel.set(true)"
              >
                Cancelar cita
              </button>
              @for (next of nextStatuses(); track next.status) {
                <button
                  type="button"
                  class="btn"
                  [disabled]="saving() || dirty()"
                  (click)="setStatus(a, next.status)"
                >
                  {{ next.label }}
                </button>
              }
            }
          } @else {
            <button type="button" class="btn" (click)="closed.emit()">Cancelar</button>
          }
          @if (editable() && !confirmingCancel()) {
            <button
              type="submit"
              form="appointment-form"
              class="btn primary"
              [disabled]="saving() || (item() && !dirty())"
            >
              {{ clash() ? 'Guardar igualmente' : item() ? 'Guardar' : 'Añadir' }}
            </button>
          }
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class AppointmentDialog {
  private readonly api = inject(ApiClient);
  protected readonly auth = inject(AuthStore);

  readonly draft = input.required<AppointmentDraft>();
  readonly services = input.required<readonly AppointmentService[]>();
  /** The people of a team; without them nothing is asked. */
  readonly people = input<readonly AppointmentStaff[]>([]);
  /** Something changed; the day to show, or `null` to stay where the agenda is. */
  readonly saved = output<string | null>();
  readonly closed = output<void>();

  protected readonly labels = APPOINTMENT_STATUS_LABELS;
  protected readonly duration = durationLabel;
  protected readonly price = formatCents;
  protected readonly tel = telHref;

  protected readonly fields = signal<Fields>(blank());
  private readonly initial = signal('');
  protected readonly touched = signal(false);
  protected readonly confirmingCancel = signal(false);
  private readonly saver = injectAppointmentSaver<string | null>({
    saved: (day) => this.saved.emit(day),
    // Only a save can go over another one; a recovered appointment cannot.
    canForce: () => this.editable(),
    failed: () => this.confirmingCancel.set(false),
  });
  protected readonly saving = this.saver.saving.asReadonly();
  protected readonly error = this.saver.error;
  protected readonly clash = this.saver.clash;

  protected readonly item = computed(() => {
    const draft = this.draft();
    return 'item' in draft ? draft.item : null;
  });
  /** Its service says what it is in the till, and the user may sell. */
  protected readonly chargeable = computed(() => {
    const item = this.item();
    return (
      this.auth.can('management.sales') &&
      !this.dirty() &&
      item !== null &&
      hasProduct(item, this.services())
    );
  });
  /** Whether who gives it is still in the team. */
  protected readonly known = computed(() =>
    this.people().some((p) => p.id === this.fields().staffId),
  );
  protected readonly isBlock = computed(() => this.fields().kind === 'block');
  protected readonly maxMinutes = computed(() =>
    this.isBlock() ? MAX_BLOCK_MINUTES : MAX_APPOINTMENT_MINUTES,
  );
  protected readonly editable = computed(() => this.item()?.status !== 'cancelled');
  protected readonly dirty = computed(() => JSON.stringify(this.fields()) !== this.initial());
  protected readonly title = computed(() => {
    if (!this.item()) return this.isBlock() ? 'Bloquear tiempo' : 'Nueva cita';
    return this.isBlock() ? 'Tiempo bloqueado' : 'Cita';
  });
  /** The services on offer, and the one booked even if it is no longer among them. */
  protected readonly options = computed(() => {
    const services = this.services().map(({ id, name, minutes }) => ({ id, name, minutes }));
    const item = this.item();
    if (item?.serviceId && !services.some((s) => s.id === item.serviceId)) {
      services.unshift({
        id: item.serviceId,
        name: item.serviceName ?? item.serviceId,
        minutes: item.minutes,
      });
    }
    return services;
  });
  protected readonly nextStatuses = computed(() => nextStatuses(this.item()?.status));

  /** What stops the form from being saved, if anything. */
  protected readonly problem = computed(() => {
    const f = this.fields();
    if (!this.isBlock() && !f.serviceId) return 'Elige un servicio';
    if (this.people().length > 0 && !f.staffId) return 'Elige quién da la cita';
    const when = whenProblem(f.date, f.time);
    if (when) return when;
    const step = APPOINTMENT_STEP_MINUTES;
    if (f.minutes < step || f.minutes % step !== 0 || f.minutes > this.maxMinutes()) {
      return `Los minutos van de ${step} en ${step}, hasta ${this.maxMinutes()}`;
    }
    if (this.isBlock()) return '';
    const client = clientProblem(f.name, f.phone);
    if (client) return client;
    return !f.email.trim() || isEmail(f.email.trim()) ? '' : 'El email no es válido';
  });

  constructor() {
    effect(() => {
      const draft = this.draft();
      const fields: Fields =
        'item' in draft
          ? {
              kind: draft.item.kind,
              date: draft.item.date,
              time: draft.item.time,
              minutes: draft.item.minutes,
              staffId: draft.item.staffId,
              serviceId: draft.item.serviceId ?? '',
              name: draft.item.name,
              phone: draft.item.phone ?? '',
              email: draft.item.email ?? '',
              notes: draft.item.notes ?? '',
            }
          : { ...blank(), ...draft };
      this.fields.set(fields);
      this.initial.set(JSON.stringify(fields));
    });
  }

  protected patch(patch: Partial<Fields>): void {
    this.fields.update((f) => ({ ...f, ...patch }));
    this.error.set('');
    if ('date' in patch || 'time' in patch || 'minutes' in patch || 'staffId' in patch) {
      this.clash.set(false);
    }
  }

  /** The length follows the service; it can still be changed for this client. */
  protected pickService(serviceId: string): void {
    const minutes = this.services().find((s) => s.id === serviceId)?.minutes;
    this.patch({ serviceId, ...(minutes && { minutes }) });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.touched.set(true);
    if (this.problem() || this.saving()) return;
    const f = this.fields();
    const when = { date: f.date, time: f.time, minutes: f.minutes, force: this.clash() };
    const team = this.people().length > 0;
    const name = f.name.trim();
    const phone = f.phone.trim();
    const email = f.email.trim();
    const notes = f.notes.trim();
    const item = this.item();
    if (item) {
      // Only somebody else: whoever gave it may no longer be in the team.
      const staff = team && f.staffId !== item.staffId ? { staffId: f.staffId } : {};
      const input = this.isBlock()
        ? { ...when, ...staff, ...(name && { name }) }
        : {
            ...when,
            ...staff,
            name,
            phone: phone || null,
            email: email || null,
            notes: notes || null,
            // Only a new service: the one booked may no longer be on offer.
            ...(f.serviceId !== item.serviceId && { serviceId: f.serviceId }),
          };
      this.saver.run(this.api.updateAppointment(item.id, input), 'Cambios guardados.', f.date);
    } else if (this.isBlock()) {
      const staff = team ? { staffId: f.staffId } : {};
      const input = { kind: 'block' as const, ...when, ...staff, ...(name && { name }) };
      this.saver.run(this.api.createAppointment(input), 'Tiempo bloqueado.', f.date);
    } else {
      const input = {
        kind: 'appointment' as const,
        ...when,
        ...(team && { staffId: f.staffId }),
        serviceId: f.serviceId,
        name,
        ...(phone && { phone }),
        ...(email && { email }),
        ...(notes && { notes }),
      };
      this.saver.run(this.api.createAppointment(input), `Cita de ${name} añadida.`, f.date);
    }
  }

  protected setStatus(item: Appointment, status: AppointmentStatus): void {
    this.saver.setStatus(item, status, null);
  }

  protected removeBlock(item: Appointment): void {
    this.saver.run(this.api.deleteAppointmentBlock(item.id), 'Bloqueo quitado.', null);
  }
}

function blank(): Fields {
  return {
    kind: 'appointment',
    date: '',
    time: '',
    minutes: 30,
    staffId: '',
    serviceId: '',
    name: '',
    phone: '',
    email: '',
    notes: '',
  };
}
