import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import {
  APPOINTMENT_STATUS_LABELS,
  EMAIL_RE,
  PHONE_MIN_LENGTH,
  PHONE_RE,
  type Appointment,
  type AppointmentService,
  type AppointmentStatus,
} from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import type { Observable } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorCode, apiErrorMessage } from '../../core/api/errors';
import { formatCents } from '../../core/format';
import { DateField } from '../../core/ui/date-field';
import { Icon } from '../../core/ui/icon';
import { NoticeService } from '../../core/ui/notice.service';
import { TimeField } from '../../core/ui/time-field';
import { durationLabel } from './agenda-logic';

/** What the dialog opens with: an appointment of the agenda, or where a new one starts. */
export type AppointmentDraft = { item: Appointment } | { date: string; time: string };

interface Fields {
  kind: 'appointment' | 'block';
  date: string;
  time: string;
  minutes: number;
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
  imports: [DateField, DialogModule, Icon, TimeField],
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

    .hint {
      margin: 0;
      color: var(--muted);
      font-size: var(--text-xs);
    }

    .alert {
      margin: 0;
    }

    .foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: var(--space-2);
      width: 100%;

      .alert {
        flex: 1 1 100%;
      }

      .start {
        margin-right: auto;
      }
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
      [style]="{ width: 'min(560px, 94vw)' }"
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
            @if (a.phone) {
              <a class="btn sm call" [href]="'tel:' + a.phone.replaceAll(' ', '')"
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
        <div class="foot">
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
  private readonly notices = inject(NoticeService);

  readonly draft = input.required<AppointmentDraft>();
  readonly services = input.required<readonly AppointmentService[]>();
  /** Something changed; the day to show, or `null` to stay where the agenda is. */
  readonly saved = output<string | null>();
  readonly closed = output<void>();

  protected readonly labels = APPOINTMENT_STATUS_LABELS;
  protected readonly duration = durationLabel;
  protected readonly price = formatCents;

  protected readonly fields = signal<Fields>(blank());
  private readonly initial = signal('');
  protected readonly saving = signal(false);
  protected readonly touched = signal(false);
  protected readonly error = signal('');
  /** The API found another appointment there: the next save goes over it. */
  protected readonly clash = signal(false);
  protected readonly confirmingCancel = signal(false);

  protected readonly item = computed(() => {
    const draft = this.draft();
    return 'item' in draft ? draft.item : null;
  });
  protected readonly isBlock = computed(() => this.fields().kind === 'block');
  protected readonly maxMinutes = computed(() => (this.isBlock() ? 1440 : 480));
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
  protected readonly nextStatuses = computed<{ status: AppointmentStatus; label: string }[]>(() => {
    switch (this.item()?.status) {
      case 'pending':
        return [{ status: 'confirmed', label: 'Confirmar' }];
      case 'confirmed':
        return [
          { status: 'no_show', label: 'No vino' },
          { status: 'done', label: 'Atendida' },
        ];
      default:
        return [{ status: 'confirmed', label: 'Volver a confirmada' }];
    }
  });

  /** What stops the form from being saved, if anything. */
  protected readonly problem = computed(() => {
    const f = this.fields();
    if (!this.isBlock() && !f.serviceId) return 'Elige un servicio';
    if (!f.date || !f.time) return 'Falta el día o la hora';
    if (Number(f.time.slice(3)) % 5 !== 0) return 'La hora va de 5 en 5 minutos';
    if (f.minutes < 5 || f.minutes % 5 !== 0 || f.minutes > this.maxMinutes()) {
      return `Los minutos van de 5 en 5, hasta ${this.maxMinutes()}`;
    }
    if (this.isBlock()) return '';
    if (!f.name.trim()) return 'Escribe el nombre del cliente';
    const phone = f.phone.trim();
    if (phone && (phone.length < PHONE_MIN_LENGTH || !PHONE_RE.test(phone))) {
      return 'El teléfono no es válido';
    }
    if (f.email.trim() && !EMAIL_RE.test(f.email.trim())) return 'El email no es válido';
    return '';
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
              serviceId: draft.item.serviceId ?? '',
              name: draft.item.name,
              phone: draft.item.phone ?? '',
              email: draft.item.email ?? '',
              notes: draft.item.notes ?? '',
            }
          : { ...blank(), date: draft.date, time: draft.time };
      this.fields.set(fields);
      this.initial.set(JSON.stringify(fields));
    });
  }

  protected patch(patch: Partial<Fields>): void {
    this.fields.update((f) => ({ ...f, ...patch }));
    this.error.set('');
    if ('date' in patch || 'time' in patch || 'minutes' in patch) this.clash.set(false);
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
    const name = f.name.trim();
    const phone = f.phone.trim();
    const email = f.email.trim();
    const notes = f.notes.trim();
    const item = this.item();
    if (item) {
      const input = this.isBlock()
        ? { ...when, ...(name && { name }) }
        : {
            ...when,
            name,
            phone: phone || null,
            email: email || null,
            notes: notes || null,
            // Only a new service: the one booked may no longer be on offer.
            ...(f.serviceId !== item.serviceId && { serviceId: f.serviceId }),
          };
      this.run(this.api.updateAppointment(item.id, input), 'Cambios guardados.', f.date);
    } else if (this.isBlock()) {
      const input = { kind: 'block' as const, ...when, ...(name && { name }) };
      this.run(this.api.createAppointment(input), 'Tiempo bloqueado.', f.date);
    } else {
      const input = {
        kind: 'appointment' as const,
        ...when,
        serviceId: f.serviceId,
        name,
        ...(phone && { phone }),
        ...(email && { email }),
        ...(notes && { notes }),
      };
      this.run(this.api.createAppointment(input), `Cita de ${name} añadida.`, f.date);
    }
  }

  protected setStatus(item: Appointment, status: AppointmentStatus): void {
    this.run(
      this.api.setAppointmentStatus(item.id, status),
      `Cita de ${item.name}: ${APPOINTMENT_STATUS_LABELS[status].toLowerCase()}.`,
      null,
    );
  }

  protected removeBlock(item: Appointment): void {
    this.run(this.api.deleteAppointmentBlock(item.id), 'Bloqueo quitado.', null);
  }

  private run(request: Observable<unknown>, done: string, day: string | null): void {
    this.saving.set(true);
    this.error.set('');
    request.subscribe({
      next: () => {
        this.saving.set(false);
        this.notices.done(done);
        this.saved.emit(day);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.confirmingCancel.set(false);
        this.error.set(apiErrorMessage(error));
        // Only a save can go over another one; a recovered appointment cannot.
        this.clash.set(apiErrorCode(error) === 'slot_busy' && this.editable());
      },
    });
  }
}

function blank(): Fields {
  return {
    kind: 'appointment',
    date: '',
    time: '',
    minutes: 30,
    serviceId: '',
    name: '',
    phone: '',
    email: '',
    notes: '',
  };
}
