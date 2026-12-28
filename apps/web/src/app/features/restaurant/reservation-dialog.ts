import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  RESERVATION_SOURCES,
  isTime,
  serviceAt,
  tableSetKey,
  turnMinutesFor,
  type Availability,
  type CreateReservationInput,
  type PlanData,
  type Reservation,
  type ReservationSource,
  type RestaurantSettings,
} from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorCode, apiErrorMessage } from '../../core/api/errors';
import { DateField } from '../../core/ui/date-field';
import { TimeField } from '../../core/ui/time-field';
import { SOURCE_LABELS, availabilityMessage, tableChoices } from './reservations-logic';
import { TablePicker } from './table-picker';

/** How long the dialog waits after the last change before asking whether the party fits. */
export const AVAILABILITY_DELAY_MS = 300;

interface Draft {
  date: string;
  time: string;
  partySize: number;
  durationMinutes: number | null;
  name: string;
  phone: string;
  email: string;
  notes: string;
  accessible: boolean;
  highChair: boolean;
  vip: boolean;
  zoneId: string;
  source: ReservationSource;
  status: 'pending' | 'confirmed' | 'seated';
  tableIds: string[];
}

function draftOf(r: Reservation | null, date: string, time: string): Draft {
  return {
    date: r?.date ?? date,
    time: r?.time ?? time,
    partySize: r?.partySize ?? 2,
    durationMinutes: r?.durationMinutes ?? null,
    name: r?.name ?? '',
    phone: r?.phone ?? '',
    email: r?.email ?? '',
    notes: r?.notes ?? '',
    accessible: r?.needs.accessible ?? false,
    highChair: r?.needs.highChair ?? false,
    vip: r?.needs.vip ?? false,
    zoneId: r?.zoneId ?? '',
    source: r?.source ?? 'phone',
    status: 'confirmed',
    tableIds: [...(r?.tableIds ?? [])],
  };
}

/**
 * Creates or edits a reservation. While the day, time, party or the accessible need change it asks
 * the planner whether it fits (`GET /restaurant/availability`): «Hay sitio (mesa 4)» or «No cabe:
 * prueba a las 21:00 y 21:15», each alternative a button that takes that time. A time outside the
 * services can still be saved, ticking that it is on purpose. The table can be picked by hand (it
 * then gets locked); a party out of the table's covers can be saved anyway after the API refuses it.
 */
@Component({
  selector: 'app-reservation-dialog',
  imports: [DateField, DialogModule, FormsModule, SelectModule, TablePicker, TimeField],
  styles: `
    form {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--space-4) var(--space-3);
    }

    .wide {
      grid-column: 1 / -1;
    }

    .two {
      grid-column: span 2;
    }

    .checks {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-3) var(--space-5);
    }

    .checks label {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }

    .availability {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      min-height: var(--control-height-sm);
    }

    .left {
      margin-right: auto;
    }

    @media (width <= 767px) {
      form {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      }

      .two {
        grid-column: 1 / -1;
      }
    }
  `,
  template: `
    <p-dialog
      [header]="reservation() ? 'Editar reserva' : 'Nueva reserva'"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      [modal]="true"
      [draggable]="false"
      [dismissableMask]="false"
      [style]="{ width: 'min(640px, 96vw)' }"
      [breakpoints]="{ '767px': '100vw' }"
    >
      <form id="reservation-form" novalidate (submit)="$event.preventDefault(); save()">
        <div class="field">
          <label for="res-date">Fecha</label>
          <app-date-field
            inputId="res-date"
            [required]="true"
            [value]="draft().date"
            (valueChange)="patch({ date: $event })"
          />
        </div>
        <div class="field">
          <label for="res-time">Hora</label>
          <app-time-field
            inputId="res-time"
            [required]="true"
            [value]="draft().time"
            (valueChange)="patch({ time: $event })"
          />
        </div>
        <div class="field">
          <label for="res-party">Personas</label>
          <input
            id="res-party"
            class="input"
            name="partySize"
            type="number"
            min="1"
            max="60"
            inputmode="numeric"
            [value]="draft().partySize"
            (input)="patch({ partySize: clampParty($any($event.target).value) })"
          />
        </div>

        <p class="availability wide" aria-live="polite">
          @if (checking()) {
            <span class="muted">Comprobando…</span>
          } @else if (availabilityText(); as a) {
            <span class="badge" [class.success]="a.fits" [class.danger]="!a.fits">{{
              a.text
            }}</span>
            @for (alt of alternatives(); track alt) {
              <button type="button" class="chip" (click)="patch({ time: alt })">{{ alt }}</button>
            }
          }
          @if (outside()) {
            <span class="badge warning">Fuera de los servicios</span>
          }
        </p>
        @if (outside() || capacityRefused()) {
          <label class="wide checks">
            <span
              ><input
                type="checkbox"
                name="force"
                [checked]="force()"
                (change)="force.set($any($event.target).checked)"
              />
              {{
                outside()
                  ? 'Guardar igualmente a esta hora'
                  : 'Guardar igualmente con esa mesa aunque no sea de su tamaño'
              }}</span
            >
          </label>
        }

        <div class="field two">
          <label for="res-name">Nombre</label>
          <input
            id="res-name"
            class="input"
            name="name"
            maxlength="80"
            autocomplete="off"
            placeholder="Ana Pérez"
            [value]="draft().name"
            (input)="patch({ name: $any($event.target).value })"
          />
        </div>
        <div class="field">
          <label for="res-phone">Teléfono</label>
          <input
            id="res-phone"
            class="input"
            name="phone"
            maxlength="30"
            type="tel"
            autocomplete="off"
            placeholder="600 000 000"
            [value]="draft().phone"
            (input)="patch({ phone: $any($event.target).value })"
          />
        </div>
        <div class="field two">
          <label for="res-email">Correo</label>
          <input
            id="res-email"
            class="input"
            name="email"
            maxlength="120"
            type="email"
            autocomplete="off"
            placeholder="ana@ejemplo.com"
            [value]="draft().email"
            (input)="patch({ email: $any($event.target).value })"
          />
        </div>
        <div class="field">
          <label for="res-duration">Duración (min)</label>
          <input
            id="res-duration"
            class="input"
            name="durationMinutes"
            type="number"
            min="15"
            max="600"
            step="15"
            [placeholder]="defaultDuration()"
            [value]="draft().durationMinutes ?? ''"
            (input)="patch({ durationMinutes: duration($any($event.target).value) })"
          />
        </div>

        <div class="checks wide" role="group" aria-label="Necesidades">
          <label
            ><input
              type="checkbox"
              name="accessible"
              [checked]="draft().accessible"
              (change)="patch({ accessible: $any($event.target).checked })"
            />
            Accesible</label
          >
          <label
            ><input
              type="checkbox"
              name="highChair"
              [checked]="draft().highChair"
              (change)="patch({ highChair: $any($event.target).checked })"
            />
            Trona</label
          >
          <label
            ><input
              type="checkbox"
              name="vip"
              [checked]="draft().vip"
              (change)="patch({ vip: $any($event.target).checked })"
            />
            VIP</label
          >
        </div>

        <div class="field">
          <label id="res-zone">Zona preferida</label>
          <p-select
            [options]="zoneOptions()"
            optionLabel="label"
            optionValue="value"
            [ngModel]="draft().zoneId"
            (ngModelChange)="patch({ zoneId: $event ?? '' })"
            [ngModelOptions]="{ standalone: true }"
            ariaLabelledBy="res-zone"
            appendTo="body"
            styleClass="w-full"
          />
        </div>
        <div class="field">
          <label id="res-source">Origen</label>
          <p-select
            [options]="sourceOptions"
            optionLabel="label"
            optionValue="value"
            [ngModel]="draft().source"
            (ngModelChange)="patch({ source: $event })"
            [ngModelOptions]="{ standalone: true }"
            ariaLabelledBy="res-source"
            appendTo="body"
            styleClass="w-full"
          />
        </div>
        @if (!reservation()) {
          <div class="field">
            <label id="res-status">Estado</label>
            <p-select
              [options]="statusOptions"
              optionLabel="label"
              optionValue="value"
              [ngModel]="draft().status"
              (ngModelChange)="patch({ status: $event })"
              [ngModelOptions]="{ standalone: true }"
              ariaLabelledBy="res-status"
              appendTo="body"
              styleClass="w-full"
            />
          </div>
        }
        <div class="field" [class.two]="!!reservation()" [class.wide]="!reservation()">
          <label id="res-table">Mesa</label>
          <app-table-picker
            labelledBy="res-table"
            [choices]="choices()"
            [value]="draft().tableIds"
            (valueChange)="patch({ tableIds: $event })"
          />
          <span class="hint">{{
            tablesChanged() && draft().tableIds.length
              ? 'Elegida a mano: el planificador no la moverá.'
              : reservation()?.locked && draft().tableIds.length
                ? 'Fijada a mano.'
                : 'Con «Sin mesa» la asigna el planificador.'
          }}</span>
        </div>
        <div class="field wide">
          <label for="res-notes">Notas</label>
          <textarea
            id="res-notes"
            class="textarea"
            name="notes"
            rows="2"
            maxlength="500"
            placeholder="Cumpleaños, alergias…"
            [value]="draft().notes"
            (input)="patch({ notes: $any($event.target).value })"
          ></textarea>
        </div>
      </form>

      <ng-template #footer>
        <div class="dialog-foot">
          @if (error(); as message) {
            <p class="alert" role="alert">{{ message }}</p>
          }
          @if (canDelete()) {
            <button
              type="button"
              class="btn ghost danger left"
              (click)="deleteRequested.emit(reservation()!)"
            >
              Eliminar
            </button>
          }
          <button type="button" class="btn" (click)="closed.emit()">Cancelar</button>
          <button
            type="submit"
            form="reservation-form"
            class="btn primary"
            [disabled]="saving() || !valid()"
          >
            {{ reservation() ? 'Guardar' : 'Crear reserva' }}
          </button>
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class ReservationDialog {
  private readonly api = inject(ApiClient);

  readonly open = input(false);
  /** The reservation to edit; `null` creates one. */
  readonly reservation = input<Reservation | null>(null);
  readonly settings = input.required<RestaurantSettings>();
  readonly plan = input<PlanData | null>(null);
  /** The reservations of the day, to say which tables are free (optional). */
  readonly book = input<readonly Reservation[]>([]);
  /** Day and time a new reservation starts with. */
  readonly date = input.required<string>();
  readonly time = input('21:00');

  readonly saved = output<Reservation>();
  readonly deleteRequested = output<Reservation>();
  readonly closed = output<void>();

  protected readonly draft = signal<Draft>(draftOf(null, '', '21:00'));
  protected readonly force = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly checking = signal(false);
  protected readonly availability = signal<Availability | null>(null);

  protected readonly sourceOptions = RESERVATION_SOURCES.map((value) => ({
    value,
    label: SOURCE_LABELS[value],
  }));
  protected readonly statusOptions = [
    { value: 'confirmed', label: 'Confirmada' },
    { value: 'pending', label: 'Pendiente' },
    { value: 'seated', label: 'Sentada (llega ahora)' },
  ];
  protected readonly zoneOptions = computed(() => [
    { value: '', label: 'Sin preferencia' },
    ...(this.plan()?.zones ?? []).map((z) => ({ value: z.id, label: z.name })),
  ]);
  protected readonly defaultDuration = computed(() =>
    String(turnMinutesFor(this.settings(), this.draft().partySize || 1)),
  );
  protected readonly outside = computed(() => {
    const time = this.draft().time;
    return isTime(time) && !serviceAt(this.settings().services, time);
  });
  protected readonly availabilityText = computed(() => {
    const a = this.availability();
    return a && !this.outside() ? availabilityMessage(a, this.plan()) : null;
  });
  protected readonly alternatives = computed(() => {
    const a = this.availability();
    return a && !a.fits && !this.outside() ? a.alternatives.slice(0, 4) : [];
  });
  /** The tables it could be given, with their covers and whether they are free then. */
  protected readonly choices = computed(() => {
    const plan = this.plan();
    const d = this.draft();
    if (!plan || !isTime(d.time)) return [];
    return tableChoices(plan, this.settings(), this.book(), {
      id: this.reservation()?.id,
      date: d.date,
      time: d.time,
      durationMinutes: d.durationMinutes ?? turnMinutesFor(this.settings(), d.partySize || 1),
      partySize: d.partySize || 1,
    });
  });
  protected readonly tablesChanged = computed(
    () => tableSetKey(this.draft().tableIds) !== tableSetKey(this.reservation()?.tableIds ?? []),
  );
  /** The last save was refused because the party does not match the tables chosen. */
  protected readonly capacityRefused = signal(false);
  protected readonly canDelete = computed(() => {
    const status = this.reservation()?.status;
    return status === 'pending' || status === 'cancelled';
  });
  protected readonly valid = computed(() => {
    const d = this.draft();
    return (
      !!d.date &&
      isTime(d.time) &&
      d.partySize >= 1 &&
      d.name.trim().length > 0 &&
      (!this.outside() || this.force())
    );
  });

  private timer: ReturnType<typeof setTimeout> | null = null;
  private request = 0;

  constructor() {
    // A fresh draft each time the dialog opens.
    effect(() => {
      if (!this.open()) return;
      const reservation = this.reservation();
      const date = this.date();
      const time = this.time();
      untracked(() => {
        this.draft.set(draftOf(reservation, date, time));
        this.force.set(false);
        this.capacityRefused.set(false);
        this.error.set('');
        this.availability.set(null);
      });
    });
    // Ask whether it fits once the inputs of the check settle.
    effect(() => {
      const d = this.draft();
      if (!this.open()) return;
      const key = [d.date, d.time, d.partySize, d.durationMinutes, d.accessible] as const;
      untracked(() => this.schedule(key));
    });
    inject(DestroyRef).onDestroy(() => {
      if (this.timer) clearTimeout(this.timer);
    });
  }

  private schedule(_key: readonly unknown[]): void {
    if (this.timer) clearTimeout(this.timer);
    const d = this.draft();
    if (!d.date || !isTime(d.time) || d.partySize < 1 || this.outside()) {
      this.availability.set(null);
      this.checking.set(false);
      return;
    }
    this.checking.set(true);
    this.timer = setTimeout(() => this.check(), AVAILABILITY_DELAY_MS);
  }

  /** Asks the planner whether the draft fits (only the newest answer counts). */
  check(): void {
    const d = this.draft();
    const id = ++this.request;
    const editing = this.reservation();
    this.api
      .availability({
        date: d.date,
        time: d.time,
        partySize: d.partySize,
        ...(d.durationMinutes && { durationMinutes: d.durationMinutes }),
        ...(d.accessible && { accessible: 'true' as const }),
        ...(editing && { excludeId: editing.id }),
      })
      .subscribe({
        next: (availability) => {
          if (id !== this.request) return;
          this.availability.set(availability);
          this.checking.set(false);
        },
        error: () => {
          if (id !== this.request) return;
          this.availability.set(null);
          this.checking.set(false);
        },
      });
  }

  protected patch(patch: Partial<Draft>): void {
    this.draft.update((d) => ({ ...d, ...patch }));
  }

  protected clampParty(value: string): number {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) ? Math.min(60, Math.max(0, n)) : 0;
  }

  protected duration(value: string): number | null {
    const n = Math.floor(Number(value));
    return value === '' || !Number.isFinite(n) || n < 15 ? null : Math.min(600, n);
  }

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    const d = this.draft();
    const editing = this.reservation();
    const common = {
      date: d.date,
      time: d.time,
      partySize: d.partySize,
      ...(d.durationMinutes && { durationMinutes: d.durationMinutes }),
      name: d.name.trim(),
      phone: d.phone.trim(),
      email: d.email.trim(),
      notes: d.notes.trim(),
      needs: { accessible: d.accessible, highChair: d.highChair, vip: d.vip },
      source: d.source,
      ...((this.outside() || this.capacityRefused()) && this.force() && { force: true }),
    };
    // Tables chosen by hand lock it; «Sin mesa» hands it back to the planner.
    const tables = this.tablesChanged()
      ? { tableIds: d.tableIds, ...(d.tableIds.length === 0 && { locked: false }) }
      : {};
    this.saving.set(true);
    this.error.set('');
    const request = editing
      ? this.api.updateReservation(editing.id, { ...common, ...tables, zoneId: d.zoneId || null })
      : this.api.createReservation({
          ...common,
          ...(d.tableIds.length > 0 && { tableIds: d.tableIds }),
          ...(d.zoneId && { zoneId: d.zoneId }),
          status: d.status,
        } satisfies CreateReservationInput);
    request.subscribe({
      next: (reservation) => {
        this.saving.set(false);
        this.saved.emit(reservation);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        const code = apiErrorCode(error);
        if (code === 'capacity_mismatch') this.capacityRefused.set(true);
        this.error.set(
          code === 'outside_service' || code === 'capacity_mismatch'
            ? `${apiErrorMessage(error)}. Marca «Guardar igualmente» si es a propósito.`
            : code === 'table_busy'
              ? `${apiErrorMessage(error)}. Elige otra mesa o mueve antes esa reserva.`
              : apiErrorMessage(error, 'No se ha podido guardar la reserva'),
        );
      },
    });
  }
}
