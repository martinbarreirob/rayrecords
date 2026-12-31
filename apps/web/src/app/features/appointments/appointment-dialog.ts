import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
  type TemplateRef,
} from '@angular/core';
import {
  APPOINTMENT_STEP_MINUTES,
  MAX_APPOINTMENT_MINUTES,
  MAX_BLOCK_MINUTES,
  isEmail,
  type Appointment,
  type AppointmentService,
  type AppointmentStaff,
  type AppointmentStatus,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { dayTitle, durationLabel, relativeDayWord } from '../../core/day-labels';
import { CardModal } from '../../core/ui/card-modal';
import { DateField } from '../../core/ui/date-field';
import { Icon } from '../../core/ui/icon';
import { TimeField } from '../../core/ui/time-field';
import { injectIsPhone } from '../../core/ui/viewport';
import { clientProblem, endTime, whenProblem } from './agenda-logic';
import { AppointmentDetails } from './appointment-details';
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
 * What the frame shows: the quick form of a new one, the appointment to be read, only its time to
 * be changed, or everything.
 */
type View = 'quick' | 'read' | 'move' | 'write';

/**
 * An appointment or a blocked stretch, whatever is done with it: one frame that goes from one state
 * to another. A new one may start with the `quick` form, with no `draft` until «Más opciones». One of
 * the agenda opens to be read, and is edited in the same frame. Over another appointment the API
 * refuses once and the button becomes «Guardar igualmente».
 */
@Component({
  selector: 'app-appointment-dialog',
  imports: [AppointmentDetails, CardModal, DateField, Icon, NgTemplateOutlet, TimeField],
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    .grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--space-3) var(--space-4);
    }

    .two {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .wide {
      grid-column: 1 / -1;
    }

    .email {
      grid-column: span 2;
    }

    .segmented {
      justify-self: start;
    }

    @include bp.below(tablet) {
      .segmented {
        justify-self: stretch;
      }
    }
  `,
  template: `
    <app-card-modal
      [width]="540"
      [heading]="heading()"
      [subheading]="when()"
      [back]="steps()"
      [freeBack]="!item()"
      (backed)="goBack()"
      [guarded]="guarded()"
      [locked]="saving()"
      [error]="shownError()"
      [saveLabel]="saveLabel()"
      saveForm="appointment-form"
      [saveDisabled]="saving() || (item() ? !dirty() : !isBlock() && !fields().name.trim())"
      (closed)="closed.emit()"
    >
      @if (quick(); as form) {
        <div [hidden]="view() !== 'quick'">
          <ng-container [ngTemplateOutlet]="form" />
        </div>
      }
      @if (view() === 'read') {
        <app-appointment-details
          [item]="item()!"
          [services]="services()"
          [saving]="saving()"
          (status)="setStatus(item()!, $event)"
          (move)="view.set('move')"
          (edit)="view.set('write')"
          (cancel)="cancelling.set(true)"
        />
      } @else if (view() !== 'quick') {
        <form
          id="appointment-form"
          class="grid field-rows"
          [class.two]="view() === 'move'"
          novalidate
          (submit)="submit($event)"
        >
          @if (!item()) {
            <div class="segmented fill-phone wide" role="group" aria-label="Qué se añade">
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
          @if (!isBlock() && view() === 'write') {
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
          @if (people().length > 0 && view() === 'write') {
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
                  <option [value]="p.id" [selected]="p.id === fields().staffId">
                    {{ p.name }}
                  </option>
                }
              </select>
            </label>
          }
          <div class="field">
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
              [required]="true"
              [value]="fields().time"
              (valueChange)="patch({ time: $event })"
            />
          </div>
          @if (view() === 'write') {
            <label class="field">
              <span>Minutos</span>
              <input
                id="appointment-minutes"
                class="input"
                type="number"
                inputmode="numeric"
                min="5"
                step="5"
                [max]="maxMinutes()"
                [value]="fields().minutes || ''"
                (input)="patch({ minutes: +$any($event.target).value })"
              />
            </label>
            <label class="field wide">
              <span>{{ isBlock() ? 'Motivo' : 'Nombre' }}</span>
              <input
                id="appointment-name"
                [placeholder]="isBlock() ? 'Opcional' : ''"
                class="input"
                maxlength="80"
                autocomplete="off"
                [value]="fields().name"
                (input)="patch({ name: $any($event.target).value })"
              />
            </label>
            @if (!isBlock()) {
              <label class="field">
                <span>Teléfono</span>
                <input
                  placeholder="Opcional"
                  id="appointment-phone"
                  class="input"
                  type="tel"
                  maxlength="32"
                  autocomplete="off"
                  [value]="fields().phone"
                  (input)="patch({ phone: $any($event.target).value })"
                />
              </label>
              <label class="field email">
                <span>Email</span>
                <input
                  placeholder="Opcional"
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
                <span>Notas internas</span>
                <textarea
                  placeholder="Opcional"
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
                  Si la cita aún no ha pasado, el cliente recibe un email cuando se crea, se cambia
                  de hora o se cancela.
                </p>
              }
            }
          }
        </form>
      }

      @if (hasFoot()) {
        <ng-container foot>
          @if (phone() && clash()) {
            <button type="submit" form="appointment-form" class="btn primary" [disabled]="saving()">
              Guardar igualmente
            </button>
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
            }
          }
        </ng-container>
      }
    </app-card-modal>

    @if (cancelling()) {
      <app-card-modal
        role="alertdialog"
        short
        detached
        [width]="440"
        heading="¿Cancelar la cita?"
        saveLabel="Cancelar la cita"
        saveTone="danger"
        cancelLabel="Volver"
        [saveDisabled]="saving()"
        (confirmed)="setStatus(item()!, 'cancelled')"
        (closed)="cancelling.set(false)"
      >
        <p class="muted">
          {{
            item()!.email ? 'Se avisa por email a ' + item()!.email + '.' : 'Su hora queda libre.'
          }}
        </p>
      </app-card-modal>
    }
  `,
})
export class AppointmentDialog {
  private readonly api = inject(ApiClient);

  /** With no draft, a new one that is still in the `quick` form. */
  readonly draft = input.required<AppointmentDraft | null>();
  readonly quick = input<TemplateRef<unknown> | null>(null);
  readonly quickHeading = input('Nueva cita');
  readonly today = input.required<string>();
  readonly services = input.required<readonly AppointmentService[]>();
  /** The people of a team; without them nothing is asked. */
  readonly people = input<readonly AppointmentStaff[]>([]);
  /** Something changed; the day to show, or `null` to stay where the agenda is. */
  readonly saved = output<string | null>();
  readonly closed = output<void>();
  /** Back to the quick form, as it was left. */
  readonly requick = output<void>();

  protected readonly phone = injectIsPhone();
  private readonly modal = viewChild.required(CardModal);

  protected readonly duration = durationLabel;

  protected readonly fields = signal<Fields>(blank());
  private readonly initial = signal('');
  protected readonly touched = signal(false);
  /** «¿Cancelar la cita?», over it. */
  protected readonly cancelling = signal(false);
  private readonly saver = injectAppointmentSaver<string | null>({
    saved: (day) => {
      this.cancelling.set(false);
      this.saved.emit(day);
      if (this.view() !== 'read' || this.leaves) this.close();
    },
    // Only a save can go over another one; a recovered appointment cannot.
    canForce: () => this.editable(),
    failed: () => {
      this.cancelling.set(false);
      this.leaves = false;
    },
  });
  /** What is being saved is all there was to do with it. */
  private leaves = false;
  protected readonly saving = this.saver.saving.asReadonly();
  protected readonly error = this.saver.error;
  protected readonly clash = this.saver.clash;

  /** As it was given, and as it is once something of it is saved. */
  private readonly current = linkedSignal(() => this.draft());
  protected readonly item = computed(() => {
    const draft = this.current();
    return draft && 'item' in draft ? draft.item : null;
  });
  /** Whether it opens to be read; what is new or blocks time is a form from the start. */
  private readonly reads = computed(() => this.item()?.kind === 'appointment');
  protected readonly view = linkedSignal<View>(() =>
    this.draft() === null ? 'quick' : untracked(this.reads) ? 'read' : 'write',
  );
  /** It came from another state, and can go back to it. */
  protected readonly steps = computed(() => {
    if (this.view() === 'quick' || this.view() === 'read') return false;
    return this.item() ? this.reads() : this.quick() !== null;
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
  protected readonly heading = computed(() => {
    const view = this.view();
    const item = this.item();
    if (view === 'quick') return this.quickHeading();
    if (view === 'read') return item!.name || 'Cita';
    if (view === 'move') return 'Cambiar hora';
    if (!item) return this.isBlock() ? 'Bloquear tiempo' : 'Nueva cita';
    if (this.isBlock()) return 'Tiempo bloqueado';
    return 'Editar cita';
  });
  /** «Hoy, de 16:45 a 17:05», under the name of who comes. */
  protected readonly when = computed(() => {
    const item = this.item();
    if (this.view() !== 'read' || !item) return '';
    const day = relativeDayWord(item.date, this.today()) || dayTitle(item.date);
    return `${day}, de ${item.time} a ${endTime(item)}`;
  });
  protected readonly saveLabel = computed(() => {
    const view = this.view();
    if (view === 'quick' || view === 'read' || !this.editable()) {
      return '';
    }
    if (this.clash()) return 'Guardar igualmente';
    return this.item() ? 'Guardar' : 'Añadir';
  });
  /** What is done with an appointment is where it is read. */
  protected readonly hasFoot = computed(
    () => (this.phone() && this.clash()) || (this.item() !== null && this.isBlock()),
  );
  protected readonly shownError = computed(() =>
    this.view() === 'quick' ? '' : this.error() || (this.touched() ? this.problem() : ''),
  );
  /** What was written in the quick form is there too, though the whole one has not changed. */
  protected readonly guarded = computed(() => {
    if (this.view() === 'quick') return null;
    return this.view() !== 'read' && (this.dirty() || (!this.item() && this.quick() !== null));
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
      this.current();
      untracked(() => this.fill());
    });
  }

  /** The fields as they are in what it opened with. */
  private fill(): void {
    const draft = this.current();
    if (!draft) return;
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
    this.touched.set(false);
    this.error.set('');
    this.clash.set(false);
  }

  /** Closes it as if it had been closed by hand. */
  close(): void {
    this.modal().close();
  }

  /** What was being changed is left as it was. */
  protected goBack(): void {
    if (!this.item()) {
      this.requick.emit();
      return;
    }
    this.fill();
    this.view.set('read');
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
      // From where it was being read, it goes back there with the changes.
      const back = this.steps();
      this.saver.run(
        this.api.updateAppointment(item.id, input),
        'Cambios guardados.',
        f.date,
        (saved) => {
          if (!back) return;
          this.current.set({ item: saved });
          this.view.set('read');
        },
      );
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
    this.leaves = true;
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
