import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  DEFAULT_TIME_ZONE,
  MAX_RANGE_DAYS,
  clearDays,
  daysBetween,
  isAhead,
  setDays,
  wallTimeIn,
  type Appointment,
  type AppointmentStaff,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { countLabel } from '../../core/format';
import { CardModal } from '../../core/ui/card-modal';
import { DateField } from '../../core/ui/date-field';
import { Icon } from '../../core/ui/icon';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { DifferentDays } from './different-days';
import { WeekChart } from './week-chart';
import { WeekEditor } from './week-editor';
import { groupWeek, groupsProblem, restLabel, weekOf, weekTotal } from './week-groups';

/**
 * When somebody of the team works: at the hours of the business or at their own, and the days they
 * are off or come at other times. It gives back the person; whoever opens it saves them.
 */
@Component({
  selector: 'app-staff-hours',
  imports: [CardModal, DateField, DifferentDays, Icon, WeekChart, WeekEditor],
  styles: `
    app-card-modal {
      --modal-width: 600px;
    }

    .segmented {
      margin-bottom: var(--space-4);
    }

    .add {
      margin: var(--space-3) 0 0 calc(-1 * var(--space-2));
    }

    .off {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--space-3);
      margin-top: var(--space-4);

      > .wide {
        grid-column: 1 / -1;
      }

      .alert {
        margin: 0;
      }
    }

    .ends {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-2);
    }
  `,
  template: `
    <app-card-modal
      [heading]="person().name ? 'Horario de ' + person().name : 'Su horario'"
      label="Horario"
      (closed)="closed.emit()"
    >
      <div class="segmented fill" role="group" aria-label="Qué horario tiene">
        <button type="button" [attr.aria-pressed]="!own()" (click)="own.set(false)">
          El del negocio
        </button>
        <button type="button" [attr.aria-pressed]="own()" (click)="own.set(true)">Propio</button>
      </div>
      @if (own()) {
        <app-week-editor idPrefix="staff-group" [(groups)]="groups" />
      } @else {
        <app-week-chart [week]="week()" [color]="person().color" />
      }

      <app-different-days
        none="Libra"
        [exceptions]="exceptions()"
        [today]="now().date"
        (removed)="remove($event)"
      />
      @if (adding()) {
        <div class="off" role="group" aria-label="Días libres">
          <label class="field">
            <span>Desde</span>
            <app-date-field inputId="staff-off-from" [min]="now().date" [(value)]="from" />
          </label>
          <label class="field">
            <span>Hasta</span>
            <app-date-field inputId="staff-off-to" [min]="from()" [(value)]="to" />
          </label>
          <label class="field wide">
            <span>Motivo (solo lo ves tú)</span>
            <input
              id="staff-off-reason"
              class="input"
              maxlength="60"
              [value]="reason()"
              (input)="reason.set($any($event.target).value)"
            />
          </label>
          @if (offProblem() || offWarning(); as text) {
            <p class="alert warning wide" role="status">{{ text }}</p>
          }
          <div class="ends wide">
            <button type="button" class="btn" (click)="adding.set(false)">Dejarlo</button>
            <button
              type="button"
              class="btn"
              [disabled]="!from() || !to() || !!offProblem()"
              (click)="addOff()"
            >
              Añadir
            </button>
          </div>
        </div>
      } @else {
        <button type="button" class="btn ghost add" (click)="startOff()">
          <app-icon name="plus" /> Días libres o vacaciones
        </button>
      }

      <div foot class="dialog-foot wide">
        @if (problem(); as message) {
          <p class="alert" role="alert">{{ message }}</p>
        }
        <span class="sum"
          >{{ rest() ? rest() + ' · ' : '' }}<strong>{{ total() }} a la semana</strong></span
        >
        <button type="button" class="btn" (click)="modal().close()">Cancelar</button>
        <button type="button" class="btn primary" [disabled]="!!problem()" (click)="save()">
          Guardar
        </button>
      </div>
    </app-card-modal>
  `,
})
export class StaffHours {
  private readonly api = inject(ApiClient);
  private readonly store = inject(AppointmentSettingsStore);
  protected readonly modal = viewChild.required(CardModal);

  readonly person = input.required<AppointmentStaff>();
  readonly saved = output<AppointmentStaff>();
  readonly closed = output<void>();

  protected readonly now = signal(wallTimeIn(DEFAULT_TIME_ZONE, new Date()));
  protected readonly own = linkedSignal(() => this.person().week !== null);
  /** Their own week is written starting from the one they have. */
  protected readonly groups = linkedSignal(() =>
    groupWeek(this.person().week ?? this.store.value().week),
  );
  protected readonly exceptions = linkedSignal(() => this.person().exceptions);
  protected readonly week = computed(() =>
    this.own() ? weekOf(this.groups()) : this.store.value().week,
  );
  protected readonly rest = computed(() => restLabel(this.week()));
  protected readonly total = computed(() => weekTotal(this.week()));

  protected readonly adding = signal(false);
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly reason = signal('Vacaciones');
  /** The appointments of the days about to be off. */
  private readonly items = signal<readonly Appointment[]>([]);
  protected readonly offProblem = computed(() => {
    const [from, to] = [this.from(), this.to()];
    if (!from || !to) return '';
    if (from < this.now().date) return 'Esos días ya han pasado.';
    if (to < from) return 'El último día va después del primero.';
    return daysBetween(from, to) > MAX_RANGE_DAYS
      ? `Como mucho, ${MAX_RANGE_DAYS} días de una vez.`
      : '';
  });
  protected readonly offWarning = computed(() => {
    const own = this.items().filter(
      (a) => a.staffId === this.person().id && isAhead(a, this.now()),
    ).length;
    return own > 0
      ? `Tiene ${countLabel(own, 'cita', 'citas')} esos días. No se cancelan: pásalas a otra persona desde la agenda.`
      : '';
  });
  protected readonly problem = computed(() => (this.own() ? groupsProblem(this.groups()) : null));

  constructor() {
    effect((onCleanup) => {
      this.items.set([]);
      if (!this.adding() || !this.from() || !this.to() || this.offProblem()) return;
      const request = this.api.appointments({ from: this.from(), to: this.to() }).subscribe({
        next: (items) => this.items.set(items),
        // Without them there is no warning; the days can be added all the same.
        error: () => undefined,
      });
      onCleanup(() => request.unsubscribe());
    });
  }

  protected startOff(): void {
    this.from.set('');
    this.to.set('');
    this.adding.set(true);
  }

  protected addOff(): void {
    const days = { from: this.from(), to: this.to(), label: this.reason().trim(), ranges: [] };
    this.exceptions.update((exceptions) => setDays(exceptions, days));
    this.adding.set(false);
  }

  protected remove({ from, to }: { from: string; to: string }): void {
    this.exceptions.update((exceptions) => clearDays(exceptions, from, to));
  }

  protected save(): void {
    this.saved.emit({
      ...this.person(),
      week: this.own() ? weekOf(this.groups()) : null,
      exceptions: this.exceptions(),
    });
    this.modal().close();
  }
}
