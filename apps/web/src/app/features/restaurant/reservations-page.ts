import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  DEFAULT_RESTAURANT_SETTINGS,
  DEFAULT_TIME_ZONE,
  todayIn,
  type Plan,
  type Reservation,
  type ReservationStatus,
  type RestaurantSettings,
} from '@rayrecords/shared';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialog } from '../../core/ui/confirm-dialog';
import { firstValueFrom } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { IfCan } from '../../core/auth/if-can';
import { apiErrorMessage } from '../../core/api/errors';
import { readStored, writeStored } from '../../core/storage';
import { AddButton } from '../../core/ui/add-button';
import { FitViewport } from '../../core/ui/fit-viewport';
import { Icon } from '../../core/ui/icon';
import { PageHeader } from '../../core/ui/page-header';
import { Toast } from '../../core/ui/toast';
import { injectIsPhone } from '../../core/ui/viewport';
import type { IconName } from '../../core/ui/tabler-icons.generated';
import { relativeDayWord } from '../../core/day-labels';
import { DayPicker } from '../../core/ui/day-picker';
import { ReservationCard } from './reservation-card';
import { ReservationDialog } from './reservation-dialog';
import {
  ZOOM_LABELS,
  ZOOM_STORAGE_KEY,
  boardServices,
  buildBoard,
  clampZoom,
  currentService,
  dayLabel,
  defaultSlot,
  matchesQuery,
  nowTimeIn,
  parseZoom,
  partyLabel,
  reservationsLabel,
  slotNewTime,
  slotOf,
  slotStats,
  statusDoneMessage,
  tableLabels,
  tablesLabel,
  zoomBounds,
  type BoardBlock,
  type BoardSlot,
  type SlotStats,
} from './reservations-logic';
import { dangerQuestion } from '../../core/ui/confirmations';

/** Typing this many letters searches every day instead of the one on screen. */
const SEARCH_MIN = 2;
const SEARCH_DELAY_MS = 300;

type StatBlock = BoardBlock<Reservation> & {
  slots: (BoardSlot<Reservation> & { stats: SlotStats })[];
};

/**
 * «Reservas»: the book of a day as a board of half-hour slots. The day is picked in the header (a
 * date button with a calendar, chevrons and «Hoy»); the board zooms with the floating − and +
 * buttons (or those keys while it has the focus), remembered in the browser:
 *
 * 1. both services side by side, the figures of each slot (reservations, then covers and tables);
 * 2. one service (Comida · Cena) with the same figures, larger;
 * 3. one service with a compact card per reservation (name, party, table), the default;
 * 4. fewer slots at once with full cards (phone, needs, notes, status).
 *
 * A card opens its status actions and «Editar»; «Añadir» in a slot creates a reservation at that
 * time. On a phone one slot is shown at a time, chosen from a strip, with levels 3 and 4. Typing two
 * letters in the search looks in every day and lists what it finds instead of the board.
 */
@Component({
  selector: 'app-reservations-page',
  imports: [
    IfCan,
    AddButton,
    ConfirmDialog,
    DayPicker,
    FitViewport,
    Icon,
    PageHeader,
    ReservationCard,
    ReservationDialog,
    RouterLink,
    Toast,
  ],
  providers: [ConfirmationService],
  host: { class: 'page' },
  styleUrl: './reservations-page.scss',
  templateUrl: './reservations-page.html',
})
export class ReservationsPage {
  private readonly api = inject(ApiClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly confirmation = inject(ConfirmationService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly today = todayIn(DEFAULT_TIME_ZONE);
  protected readonly date = signal(this.today);
  protected readonly settings = signal<RestaurantSettings>(DEFAULT_RESTAURANT_SETTINGS);
  protected readonly plan = signal<Plan | null>(null);
  /** The plans came and there is none: not while they are on their way. */
  protected readonly noPlan = signal(false);
  protected readonly reservations = signal<Reservation[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  /** The service of levels 2 to 4 (empty until the settings say which one is on now). */
  protected readonly serviceId = signal('');
  protected readonly showCancelled = signal(false);
  protected readonly query = signal('');
  protected readonly searchResults = signal<Reservation[] | null>(null);
  protected readonly busyId = signal<string | null>(null);
  /** The card whose action panel is open. */
  protected readonly expandedId = signal<string | null>(null);

  protected readonly dialogOpen = signal(false);
  protected readonly editing = signal<Reservation | null>(null);
  /** The time a reservation added from a slot starts with. */
  private readonly slotTime = signal<string | null>(null);

  protected readonly notice = signal('');
  protected readonly noticeIcon = signal<IconName>('check');

  protected readonly isPhone = injectIsPhone();
  /** The level chosen (remembered); the one drawn is kept within what the window allows. */
  private readonly zoomChoice = signal(parseZoom(readStored(ZOOM_STORAGE_KEY)));
  protected readonly zoom = computed(() => clampZoom(this.zoomChoice(), this.isPhone()));
  protected readonly bounds = computed(() => zoomBounds(this.isPhone()));
  protected readonly zoomLabels = ZOOM_LABELS;
  /** The slot a phone shows (none chosen: the one going on now, or the first with reservations). */
  private readonly phoneSlotChoice = signal<string | null>(null);

  protected readonly searching = computed(() => this.query().trim().length >= SEARCH_MIN);
  protected readonly eyebrow = computed(() =>
    this.searching() ? 'Búsqueda en todas las fechas' : relativeDayWord(this.date(), this.today),
  );

  protected readonly services = computed(() =>
    boardServices(this.settings().services, this.reservations()),
  );
  protected readonly service = computed(
    () => this.services().find((s) => s.id === this.serviceId()) ?? this.services()[0],
  );

  /** The board: every service with its slots and their figures, cancelled ones only on request. */
  protected readonly board = computed((): StatBlock[] => {
    const day = this.reservations();
    const shown = this.showCancelled() ? day : day.filter((r) => r.status !== 'cancelled');
    return buildBoard(this.services(), shown).map((block) => ({
      ...block,
      slots: block.slots.map((slot) => ({ ...slot, stats: slotStats(slot, day) })),
    }));
  });
  protected readonly block = computed(
    () => this.board().find((b) => b.id === this.service()?.id) ?? this.board()[0],
  );
  protected readonly phoneSlot = computed(() => {
    const block = this.block();
    if (!block) return undefined;
    const chosen = this.phoneSlotChoice();
    if (chosen && block.slots.some((s) => s.time === chosen)) return chosen;
    return defaultSlot(
      block.slots,
      this.date() === this.today ? nowTimeIn(DEFAULT_TIME_ZONE) : null,
    );
  });
  protected readonly phoneColumn = computed(() =>
    this.block()?.slots.find((s) => s.time === this.phoneSlot()),
  );

  /** A search spans days: one group per day and time. */
  protected readonly searchGroups = computed(() => {
    const found = (this.searchResults() ?? []).filter((r) => matchesQuery(r, this.query()));
    const byKey = new Map<string, { key: string; title: string; items: Reservation[] }>();
    for (const r of [...found].sort((a, b) =>
      `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`),
    )) {
      const key = `${r.date} ${r.time}`;
      const group = byKey.get(key) ?? {
        key,
        title: `${dayLabel(r.date, this.today)} · ${r.time}`,
        items: [],
      };
      group.items.push(r);
      byKey.set(key, group);
    }
    return [...byKey.values()];
  });

  /** A new reservation starts at the slot it was added from, else a usual time of the service. */
  protected readonly newTime = computed(() => {
    const fromSlot = this.slotTime();
    if (fromSlot) return fromSlot;
    const service = this.service();
    if (!service) return '21:00';
    const usual = ['14:00', '21:00'].find((t) => t >= service.start && t <= service.lastSeating);
    return usual ?? service.start;
  });

  protected readonly reservationsLabel = reservationsLabel;
  protected readonly tablesLabel = tablesLabel;

  constructor() {
    void this.init();
    effect(() => {
      const date = this.date();
      untracked(() => {
        this.expandedId.set(null);
        this.phoneSlotChoice.set(null);
        void this.loadDay(date);
      });
    });
    // Searching waits for a pause in the typing.
    let timer: ReturnType<typeof setTimeout> | null = null;
    effect(() => {
      const query = this.query().trim();
      if (timer) clearTimeout(timer);
      if (query.length < SEARCH_MIN) {
        untracked(() => this.searchResults.set(null));
        return;
      }
      timer = setTimeout(() => {
        this.api.reservations({ q: query }).subscribe({
          next: (results) => this.searchResults.set(results),
          error: () => this.searchResults.set([]),
        });
      }, SEARCH_DELAY_MS);
    });
    inject(DestroyRef).onDestroy(() => {
      if (timer) clearTimeout(timer);
    });
    // «Nueva reserva» from the palette: /restauracion/reservas?nueva=1, also while already here.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      if (!params.get('nueva')) return;
      this.openNew();
      void this.router.navigate([], {
        queryParams: { nueva: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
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
      this.noPlan.set(!plans.length);
      const service = currentService(settings.services, nowTimeIn(DEFAULT_TIME_ZONE));
      if (service && !this.serviceId()) this.serviceId.set(service.id);
    } catch (error) {
      this.error.set(apiErrorMessage(error, 'No se han podido cargar los ajustes'));
    }
  }

  private async loadDay(date: string): Promise<void> {
    this.loading.set(true);
    try {
      const list = await firstValueFrom(this.api.reservations({ date }));
      if (date !== this.date()) return;
      this.reservations.set(list);
      this.error.set('');
    } catch (error) {
      this.error.set(apiErrorMessage(error, 'No se han podido cargar las reservas'));
    } finally {
      this.loading.set(false);
    }
  }

  protected setDate(value: string): void {
    if (value) this.date.set(value);
  }

  protected pickService(id: string): void {
    this.serviceId.set(id);
    this.expandedId.set(null);
    this.phoneSlotChoice.set(null);
  }

  protected pickPhoneSlot(time: string): void {
    this.phoneSlotChoice.set(time);
    this.expandedId.set(null);
  }

  // Zoom ----------------------------------------------------------------------------------------

  protected zoomBy(delta: number): void {
    this.setZoom(this.zoom() + delta);
  }

  private setZoom(level: number): void {
    const next = clampZoom(level, this.isPhone());
    this.zoomChoice.set(next);
    writeStored(ZOOM_STORAGE_KEY, String(next));
  }

  /** − and + zoom while the board (or something in it) has the focus. */
  protected onBoardKeydown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      this.zoomBy(-1);
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      this.zoomBy(1);
    }
  }

  /** A slot of the figures (levels 1 and 2): opens its service with the cards, on that slot. */
  protected openSlot(serviceId: string, time: string): void {
    this.pickService(serviceId);
    this.phoneSlotChoice.set(time);
    this.setZoom(3);
    afterNextRender(
      () => {
        const column = this.host.nativeElement.querySelector<HTMLElement>(
          `.col[data-slot="${time}"]`,
        );
        column?.scrollIntoView?.({ block: 'nearest', inline: 'start' });
        column?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }

  /** «3 reservas, 10 personas, 4 mesas»: what a slot of figures reads aloud. */
  protected statsLabel(serviceName: string, time: string, stats: SlotStats): string {
    return `${serviceName} ${time}: ${reservationsLabel(stats.reservations)}, ${partyLabel(stats.covers)}, ${tablesLabel(stats.tables)} ocupadas. Ver reservas`;
  }

  // Cards ---------------------------------------------------------------------------------------

  protected tableText(r: Reservation): string {
    return tableLabels(this.plan(), r.tableIds);
  }

  protected offSlot(r: Reservation): boolean {
    return slotOf(r.time) !== r.time;
  }

  protected toggleCard(r: Reservation): void {
    this.expandedId.update((id) => (id === r.id ? null : r.id));
  }

  protected openNew(): void {
    this.slotTime.set(null);
    this.editing.set(null);
    this.dialogOpen.set(true);
  }

  protected addAt(time: string): void {
    this.slotTime.set(slotNewTime(time, this.service()));
    this.editing.set(null);
    this.dialogOpen.set(true);
  }

  protected openEdit(r: Reservation): void {
    this.editing.set(r);
    this.dialogOpen.set(true);
  }

  protected onSaved(saved: Reservation): void {
    const wasNew = !this.editing();
    this.dialogOpen.set(false);
    this.replace(saved);
    if (saved.date !== this.date()) this.date.set(saved.date);
    this.show(wasNew ? `Reserva de ${saved.name} creada.` : `Reserva de ${saved.name} guardada.`);
  }

  private replace(saved: Reservation): void {
    const upsert = (list: Reservation[]) =>
      list.some((r) => r.id === saved.id)
        ? list.map((r) => (r.id === saved.id ? saved : r))
        : [...list, saved];
    if (saved.date === this.date()) this.reservations.update(upsert);
    else this.reservations.update((list) => list.filter((r) => r.id !== saved.id));
    if (this.searchResults())
      this.searchResults.update((list) =>
        list ? list.map((r) => (r.id === saved.id ? saved : r)) : list,
      );
  }

  protected show(text: string, icon: IconName = 'check'): void {
    this.noticeIcon.set(icon);
    this.notice.set(text);
  }

  protected setStatus(r: Reservation, status: ReservationStatus | 'undo'): void {
    if (this.busyId()) return;
    this.busyId.set(r.id);
    this.api.setReservationStatus(r.id, status).subscribe({
      next: (result) => {
        this.busyId.set(null);
        const { warning, ...reservation } = result;
        this.replace(reservation);
        if (warning) this.show(warning, 'alert-circle');
        else this.show(statusDoneMessage(r.name, status));
      },
      error: (error: unknown) => {
        this.busyId.set(null);
        this.show(apiErrorMessage(error, 'No se ha podido cambiar el estado'), 'alert-circle');
      },
    });
  }

  protected confirmDelete(r: Reservation): void {
    this.confirmation.confirm(
      dangerQuestion({
        header: 'Eliminar reserva',
        message: `Se eliminará la reserva de ${r.name} (${r.time}, ${partyLabel(r.partySize)}). No se puede deshacer.`,
        acceptLabel: 'Eliminar',
        accept: () =>
          this.api.deleteReservation(r.id).subscribe({
            next: () => {
              this.dialogOpen.set(false);
              this.expandedId.set(null);
              this.reservations.update((list) => list.filter((x) => x.id !== r.id));
              this.searchResults.update((list) =>
                list ? list.filter((x) => x.id !== r.id) : list,
              );
              this.show(`Reserva de ${r.name} eliminada.`);
            },
            error: (error: unknown) => this.show(apiErrorMessage(error), 'alert-circle'),
          }),
      }),
    );
  }
}
