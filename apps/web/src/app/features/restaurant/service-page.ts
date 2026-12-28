import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  ACTIVE_RESERVATION_STATUSES,
  DEFAULT_RESTAURANT_SETTINGS,
  DEFAULT_TIME_ZONE,
  RESERVATION_STATUS_LABELS,
  tableSetKey,
  todayIn,
  type AssignResponse,
  type LayoutSuggestionDto,
  type Plan,
  type Reservation,
  type RestaurantSettings,
} from '@rayrecords/shared';
import { firstValueFrom } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { IfCan } from '../../core/auth/if-can';
import { apiErrorCode, apiErrorConflict, apiErrorMessage } from '../../core/api/errors';
import { Icon } from '../../core/ui/icon';
import { PageHeader } from '../../core/ui/page-header';
import { Toast } from '../../core/ui/toast';
import { injectIsPhone } from '../../core/ui/viewport';
import type { IconName } from '../../core/ui/tabler-icons.generated';
import { AssignTableDialog } from './assign-table-dialog';
import { DayPicker } from '../../core/ui/day-picker';
import { PlanCanvas } from './plan-canvas';
import { PlanNameDialog } from './plan-name-dialog';
import { ReservationDialog } from './reservation-dialog';
import {
  STATUS_BADGE,
  currentService,
  dayLabel,
  needsLabels,
  nowTimeIn,
  tableChoices,
  tableLabels,
} from './reservations-logic';
import {
  PROPOSAL_BADGES,
  TABLE_STATE_LABELS,
  hourTicks,
  initialTime,
  proposalChanges,
  proposalRows,
  sliderTimes,
  statLines,
  suggestionGhosts,
  tableNotesAt,
  tableStatesAt,
  timePosition,
  timelineRows,
  unseatedRows,
} from './service-logic';

type PanelMode = 'book' | 'proposal' | 'suggestion';

/** A hand assignment that failed, explained (and, for a capacity mismatch, forceable). */
interface AssignProblem {
  reservation: Reservation;
  tableIds: string[];
  message: string;
  forceable: boolean;
}

/**
 * «Servicio»: a day's service on the floor plan. The tables take the colour of their state at the
 * moment chosen with the slider (libre, reservada, ocupada, por liberar) with the party on them, and
 * a timeline under the plan shows each table's reservations over the service. A table is given by
 * hand (it gets locked; a conflict is explained) with «Asignar mesa» on each reservation, «Asignar
 * aquí» once a table is picked, or by dragging the reservation onto a table or a timeline row.
 * «Proponer asignación» shows what the planner would do as a diff with «Aplicar»; «Sugerir
 * distribución» shows how to move tables tonight, with the moved tables ghosted, the figures before
 * and after, and «Guardar como plano».
 */
@Component({
  selector: 'app-service-page',
  imports: [
    IfCan,
    AssignTableDialog,
    DayPicker,
    Icon,
    PageHeader,
    PlanCanvas,
    PlanNameDialog,
    ReservationDialog,
    RouterLink,
    Toast,
  ],
  host: { class: 'page' },
  styleUrl: './service-page.scss',
  templateUrl: './service-page.html',
})
export class ServicePage {
  private readonly api = inject(ApiClient);

  protected readonly phone = injectIsPhone();
  protected readonly today = todayIn(DEFAULT_TIME_ZONE);
  protected readonly date = signal(this.today);
  protected readonly settings = signal<RestaurantSettings>(DEFAULT_RESTAURANT_SETTINGS);
  protected readonly plan = signal<Plan | null>(null);
  protected readonly reservations = signal<Reservation[]>([]);
  protected readonly serviceId = signal<string>('');
  protected readonly time = signal('21:00');
  /** The plans are on their way: until they are here nobody knows whether there is one. */
  protected readonly loading = signal(true);
  protected readonly error = signal('');

  protected readonly mode = signal<PanelMode>('book');
  protected readonly proposal = signal<AssignResponse | null>(null);
  protected readonly suggestion = signal<LayoutSuggestionDto | null>(null);
  protected readonly working = signal<'' | 'propose' | 'apply' | 'suggest' | 'assign'>('');
  protected readonly problem = signal<AssignProblem | null>(null);
  protected readonly selectedTable = signal<string | null>(null);

  protected readonly dialogOpen = signal(false);
  protected readonly editing = signal<Reservation | null>(null);
  protected readonly saveAsOpen = signal(false);
  protected readonly saveAsBusy = signal(false);
  protected readonly saveAsError = signal('');

  protected readonly notice = signal('');
  protected readonly noticeIcon = signal<IconName>('check');

  protected readonly stateLabels = TABLE_STATE_LABELS;
  protected readonly statusLabels = RESERVATION_STATUS_LABELS;
  protected readonly statusBadge = STATUS_BADGE;
  protected readonly proposalBadges = PROPOSAL_BADGES;
  protected readonly legend = ['free', 'reserved', 'seated', 'releasing'] as const;

  protected readonly service = computed(
    () =>
      this.settings().services.find((s) => s.id === this.serviceId()) ??
      this.settings().services[0] ??
      null,
  );
  protected readonly dayText = computed(() => dayLabel(this.date(), this.today));
  protected readonly times = computed(() => {
    const service = this.service();
    return service ? sliderTimes(service) : [];
  });
  protected readonly timeIndex = computed(() => Math.max(0, this.times().indexOf(this.time())));

  /** The service's reservations (those of the other services are not on this screen). */
  protected readonly serviceReservations = computed(() =>
    this.reservations().filter((r) => r.serviceId === this.service()?.id),
  );
  protected readonly active = computed(() =>
    this.serviceReservations().filter((r) => ACTIVE_RESERVATION_STATUSES.includes(r.status)),
  );
  /**
   * The list: without a table first, then by time. With a table picked on the plan, that table's
   * reservations and those still without a table (each offering «Asignar aquí»). `detail` is what
   * goes under the name.
   */
  protected readonly bookList = computed(() => {
    const table = this.selectedTable();
    return [...this.active()]
      .filter((r) => !table || r.tableIds.length === 0 || r.tableIds.includes(table))
      .sort(
        (a, b) =>
          Number(a.tableIds.length > 0) - Number(b.tableIds.length > 0) ||
          a.time.localeCompare(b.time),
      )
      .map((r) => ({
        ...r,
        detail: [
          r.tableIds.length ? `Mesa ${this.tablesOf(r.tableIds)}` : 'Sin mesa',
          ...(r.locked ? ['fijada'] : []),
          ...needsLabels(r.needs),
        ].join(' · '),
      }));
  });
  protected readonly unassigned = computed(
    () => this.active().filter((r) => r.tableIds.length === 0).length,
  );

  /** The plan on the canvas: the suggested arrangement while a suggestion is open. */
  protected readonly shownPlan = computed(() => {
    const suggestion = this.suggestion();
    return this.mode() === 'suggestion' && suggestion ? suggestion.plan : this.plan();
  });
  protected readonly states = computed(() => {
    const plan = this.shownPlan();
    return plan ? tableStatesAt(plan, this.serviceReservations(), this.time()) : {};
  });
  protected readonly notes = computed(() => tableNotesAt(this.serviceReservations(), this.time()));
  protected readonly ghosts = computed(() => {
    const suggestion = this.suggestion();
    return this.mode() === 'suggestion' && suggestion ? suggestionGhosts(suggestion) : [];
  });
  protected readonly selection = computed(() => {
    const table = this.selectedTable();
    return table ? [table] : [];
  });

  protected readonly timeline = computed(() => {
    const plan = this.plan();
    const service = this.service();
    return plan && service ? timelineRows(plan, this.serviceReservations(), service) : [];
  });
  protected readonly ticks = computed(() => {
    const service = this.service();
    return service ? hourTicks(service) : [];
  });
  protected readonly nowLeft = computed(() => {
    const service = this.service();
    return service ? timePosition(this.time(), service) : 0;
  });

  protected readonly proposalList = computed(() => {
    const proposal = this.proposal();
    return proposal ? proposalRows(this.serviceReservations(), proposal) : [];
  });
  protected readonly changes = computed(() => proposalChanges(this.proposalList()));
  protected readonly unseatedList = computed(() => {
    const proposal = this.proposal();
    return proposal ? unseatedRows(this.serviceReservations(), proposal) : [];
  });

  /** The reservation whose table is being picked from a list («Asignar mesa»). */
  protected readonly assigning = signal<Reservation | null>(null);
  /** Some dialog is open: the first time, they are made. */
  protected readonly asking = computed(
    () => this.dialogOpen() || !!this.assigning() || this.saveAsOpen(),
  );
  protected readonly assignChoices = computed(() => {
    const r = this.assigning();
    const plan = this.plan();
    return r && plan ? tableChoices(plan, this.settings(), this.reservations(), r) : [];
  });
  protected readonly stats = computed(() => {
    const s = this.suggestion();
    return s ? statLines(s.before, s.after) : [];
  });

  constructor() {
    void this.init();
    effect(() => {
      const date = this.date();
      untracked(() => void this.loadDay(date));
    });
  }

  private async init(): Promise<void> {
    try {
      const [settings, plans] = await Promise.all([
        firstValueFrom(this.api.restaurantSettings()),
        firstValueFrom(this.api.restaurantPlans()),
      ]);
      this.settings.set(settings);
      this.plan.set(plans.find((p) => p.isDefault) ?? plans[0] ?? null);
      this.loading.set(false);
      const service =
        currentService(settings.services, nowTimeIn(DEFAULT_TIME_ZONE)) ?? settings.services[0];
      if (service) this.pickService(service.id);
    } catch (error) {
      this.error.set(apiErrorMessage(error, 'No se ha podido cargar el servicio'));
    }
  }

  private async loadDay(date: string): Promise<void> {
    try {
      const list = await firstValueFrom(this.api.reservations({ date }));
      if (date !== this.date()) return;
      this.reservations.set(list);
      this.error.set('');
    } catch (error) {
      this.error.set(apiErrorMessage(error, 'No se han podido cargar las reservas'));
    }
  }

  private reload(): Promise<void> {
    return this.loadDay(this.date());
  }

  protected pickService(id: string): void {
    this.serviceId.set(id);
    const service = this.service();
    if (service)
      this.time.set(initialTime(service, nowTimeIn(DEFAULT_TIME_ZONE), this.date() === this.today));
    this.closePanel();
  }

  protected setDate(value: string): void {
    this.date.set(value);
    this.closePanel();
  }

  protected setTimeIndex(value: string): void {
    const time = this.times()[Number(value)];
    if (time) this.time.set(time);
  }

  protected tablesOf(ids: readonly string[]): string {
    return tableLabels(this.plan(), ids);
  }

  protected closePanel(): void {
    this.mode.set('book');
    this.proposal.set(null);
    this.suggestion.set(null);
    this.problem.set(null);
  }

  protected show(text: string, icon: IconName = 'check'): void {
    this.noticeIcon.set(icon);
    this.notice.set(text);
  }

  protected onPicked(event: { id: string; kind: string }): void {
    if (event.kind !== 'table') return;
    this.selectedTable.update((current) => (current === event.id ? null : event.id));
  }

  // --- Hand assignment -------------------------------------------------------------------------

  protected onDragStart(event: DragEvent, r: Reservation): void {
    event.dataTransfer?.setData('text/plain', r.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  protected onRowDragOver(event: DragEvent): void {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  }

  protected onRowDrop(event: DragEvent, tableId: string): void {
    event.preventDefault();
    const id = event.dataTransfer?.getData('text/plain');
    if (id) this.assignByHand(id, tableId);
  }

  protected onTableDrop(event: { tableId: string; data: string }): void {
    this.assignByHand(event.data, event.tableId);
  }

  /**
   * Gives a reservation a table (or tables pushed together) by hand: it gets locked. Dropping it
   * on the table it already has does nothing; on a table of a different combination it takes just
   * that table.
   */
  assignByHand(reservationId: string, tables: string | readonly string[], force = false): void {
    const reservation = this.reservations().find((r) => r.id === reservationId);
    if (!reservation || this.working()) return;
    const tableIds = typeof tables === 'string' ? [tables] : [...tables];
    if (!force && tableSetKey(reservation.tableIds) === tableSetKey(tableIds)) return;
    this.setTables(reservation, tableIds, force);
  }

  /** «Asignar mesa»: picks the table from a list (keyboard and touch, no dragging). */
  protected openAssign(r: Reservation): void {
    this.assigning.set(r);
  }

  protected onAssign(tableIds: string[]): void {
    const r = this.assigning();
    this.assigning.set(null);
    if (r) this.assignByHand(r.id, tableIds);
  }

  protected setTables(reservation: Reservation, tableIds: string[], force = false): void {
    this.working.set('assign');
    this.problem.set(null);
    this.api
      .updateReservation(reservation.id, {
        tableIds,
        ...(tableIds.length === 0 && { locked: false }),
        ...(force && { force: true }),
      })
      .subscribe({
        next: (updated) => {
          this.working.set('');
          this.reservations.update((list) => list.map((r) => (r.id === updated.id ? updated : r)));
          this.show(
            tableIds.length
              ? `${updated.name}: mesa ${this.tablesOf(tableIds)} (fijada a mano).`
              : `${updated.name}: sin mesa.`,
          );
        },
        error: (error: unknown) => {
          this.working.set('');
          const code = apiErrorCode(error);
          const conflict = apiErrorConflict<{ name?: string; time?: string }>(error);
          this.problem.set({
            reservation,
            tableIds,
            message:
              code === 'table_busy' && conflict?.name
                ? `${apiErrorMessage(error)}. Mueve antes esa reserva o elige otra mesa.`
                : apiErrorMessage(error, 'No se ha podido asignar la mesa'),
            forceable: code === 'capacity_mismatch',
          });
        },
      });
  }

  protected forceProblem(): void {
    const problem = this.problem();
    if (problem) this.setTables(problem.reservation, problem.tableIds, true);
  }

  // --- Planner ---------------------------------------------------------------------------------

  protected propose(): void {
    const service = this.service();
    if (!service || this.working()) return;
    this.working.set('propose');
    this.problem.set(null);
    this.api.assignTables({ date: this.date(), serviceId: service.id }).subscribe({
      next: (result) => {
        this.working.set('');
        this.proposal.set(result);
        this.suggestion.set(null);
        this.mode.set('proposal');
      },
      error: (error: unknown) => {
        this.working.set('');
        this.show(apiErrorMessage(error, 'No se ha podido calcular la asignación'), 'alert-circle');
      },
    });
  }

  protected apply(): void {
    const service = this.service();
    if (!service || this.working()) return;
    this.working.set('apply');
    this.api.assignTables({ date: this.date(), serviceId: service.id, apply: true }).subscribe({
      next: async (result) => {
        this.working.set('');
        await this.reload();
        const applied = result.applied?.length ?? 0;
        const skipped = result.skipped ?? [];
        this.proposal.set(null);
        this.mode.set('book');
        this.show(
          skipped.length > 0
            ? `Aplicada a ${applied} reservas; ${skipped.length} sin cambiar: ${skipped[0]!.reason}.`
            : `Asignación aplicada a ${applied} ${applied === 1 ? 'reserva' : 'reservas'}.`,
          skipped.length > 0 ? 'alert-circle' : 'check',
        );
      },
      error: (error: unknown) => {
        this.working.set('');
        this.show(apiErrorMessage(error, 'No se ha podido aplicar'), 'alert-circle');
      },
    });
  }

  protected suggest(): void {
    const service = this.service();
    if (!service || this.working()) return;
    this.working.set('suggest');
    this.problem.set(null);
    this.api.layoutSuggestion({ date: this.date(), serviceId: service.id }).subscribe({
      next: (suggestion) => {
        this.working.set('');
        this.suggestion.set(suggestion);
        this.proposal.set(null);
        this.mode.set('suggestion');
      },
      error: (error: unknown) => {
        this.working.set('');
        this.show(
          apiErrorMessage(error, 'No se ha podido calcular la distribución'),
          'alert-circle',
        );
      },
    });
  }

  protected suggestedName(): string {
    const service = this.service();
    return `${service?.name ?? 'Servicio'} ${dayLabel(this.date(), this.today).replace(/^(Hoy|Mañana|Ayer) · /, '')}`.slice(
      0,
      60,
    );
  }

  protected saveAsPlan(name: string): void {
    const plan = this.plan();
    const service = this.service();
    if (!plan || !service) return;
    this.saveAsBusy.set(true);
    this.saveAsError.set('');
    this.api
      .duplicateRestaurantPlan(plan.id, {
        name,
        fromSuggestion: { date: this.date(), serviceId: service.id },
      })
      .subscribe({
        next: (created) => {
          this.saveAsBusy.set(false);
          this.saveAsOpen.set(false);
          this.show(
            `Guardado como el plano «${created.name}». Hazlo predeterminado en Plano para usarlo.`,
          );
        },
        error: (error: unknown) => {
          this.saveAsBusy.set(false);
          this.saveAsError.set(apiErrorMessage(error, 'No se ha podido guardar el plano'));
        },
      });
  }

  // --- Editing ---------------------------------------------------------------------------------

  protected openEdit(r: Reservation): void {
    this.editing.set(r);
    this.dialogOpen.set(true);
  }

  protected onSaved(saved: Reservation): void {
    this.dialogOpen.set(false);
    this.reservations.update((list) =>
      saved.date === this.date()
        ? list.map((r) => (r.id === saved.id ? saved : r))
        : list.filter((r) => r.id !== saved.id),
    );
    this.show(`Reserva de ${saved.name} guardada.`);
  }
}
