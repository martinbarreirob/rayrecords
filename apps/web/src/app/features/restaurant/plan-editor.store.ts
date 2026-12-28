import { Injectable, computed, inject, signal } from '@angular/core';
import {
  CATEGORY_COLOR_PAIRS,
  DEFAULT_RESTAURANT_SETTINGS,
  deriveCombos,
  generateLayout,
  hardErrors,
  planModel,
  tableSetKey,
  validatePlan,
  type Combo,
  type DerivedCombo,
  type GenerateLayoutResult,
  type InventoryItem,
  type Obstacle,
  type ObstacleKind,
  type Plan,
  type PlanData,
  type PlanInput,
  type PlanPoint,
  type RestaurantSettings,
  type Table,
  type Zone,
} from '@rayrecords/shared';
import { firstValueFrom } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage, apiErrorSummary } from '../../core/api/errors';
import {
  canRedo,
  canUndo,
  deleteElements,
  duplicateElements,
  historyOf,
  moveElements,
  newObstacle,
  newTable,
  newZone,
  normalizeTable,
  pushHistory,
  randomId,
  redoHistory,
  rotateElements,
  toggleSelection,
  undoHistory,
  type History,
  type IdMaker,
  type TablePreset,
} from './plan-canvas-logic';

/** The content of a plan without its identity, as the editor keeps it. */
export function planDataOf(plan: Plan): PlanData {
  return {
    name: plan.name,
    widthM: plan.widthM,
    depthM: plan.depthM,
    chairsInventory: plan.chairsInventory,
    zones: plan.zones,
    obstacles: plan.obstacles,
    tables: plan.tables,
    combos: plan.combos,
  };
}

/** What `PUT /restaurant/plans/:id` takes: the plan's content (the server rounds to centimetres). */
export function planInputOf(data: PlanData): PlanInput {
  return {
    name: data.name,
    widthM: data.widthM,
    depthM: data.depthM,
    chairsInventory: data.chairsInventory,
    zones: data.zones,
    obstacles: data.obstacles,
    tables: data.tables,
    combos: data.combos,
  };
}

/** An empty room for a new plan. */
export function emptyPlan(name: string, widthM = 12, depthM = 8): PlanInput {
  return {
    name,
    widthM,
    depthM,
    chairsInventory: 0,
    zones: [],
    obstacles: [],
    tables: [],
    combos: [],
  };
}

/**
 * Turns an automatic combination on or off, or changes its covers: a manual entry with the same
 * tables overrides it (`deriveCombos`). Turning an override back to what the automatic one says
 * (enabled, same covers) drops the entry, so the plan does not keep entries that change nothing.
 */
export function setComboOverride(
  plan: PlanData,
  combo: DerivedCombo,
  patch: Partial<Pick<Combo, 'enabled' | 'minCovers' | 'maxCovers'>>,
  makeId: IdMaker = randomId,
  settings: Pick<RestaurantSettings, 'joinGapM' | 'maxComboTables'> = DEFAULT_RESTAURANT_SETTINGS,
): PlanData {
  const key = tableSetKey(combo.tableIds);
  const existing = plan.combos.find((c) => tableSetKey(c.tableIds) === key);
  const next: Combo = {
    id: existing?.id ?? makeId('c'),
    tableIds: combo.tableIds,
    minCovers: patch.minCovers ?? combo.minCovers,
    maxCovers: patch.maxCovers ?? combo.maxCovers,
    enabled: patch.enabled ?? combo.enabled,
  };
  if (next.minCovers > next.maxCovers) next.minCovers = next.maxCovers;
  const others = plan.combos.filter((c) => tableSetKey(c.tableIds) !== key);
  const auto = deriveCombos({ ...plan, combos: others }, settings).find(
    (c) => c.source === 'auto' && tableSetKey(c.tableIds) === key,
  );
  const unchanged =
    auto && next.enabled && next.minCovers === auto.minCovers && next.maxCovers === auto.maxCovers;
  return { ...plan, combos: unchanged ? others : [...others, next] };
}

/** Takes a combination's manual entry away: an override goes back to the automatic values. */
export function removeComboEntry(plan: PlanData, comboId: string): PlanData {
  return { ...plan, combos: plan.combos.filter((c) => c.id !== comboId) };
}

/**
 * A combination entered by hand for 2 to 4 tables (tables pushed together in practice though they
 * are not adjacent on the plan): from one more than the smallest table to the sum of their seats.
 */
export function addManualCombo(
  plan: PlanData,
  tableIds: readonly string[],
  makeId: IdMaker = randomId,
): PlanData {
  const tables = plan.tables.filter((t) => tableIds.includes(t.id));
  if (tables.length < 2 || tables.length > 4) return plan;
  const key = tableSetKey(tables.map((t) => t.id));
  if (plan.combos.some((c) => tableSetKey(c.tableIds) === key)) return plan;
  const max = tables.reduce((sum, t) => sum + t.maxCovers, 0);
  const min = Math.min(max, Math.min(...tables.map((t) => t.maxCovers)) + 1);
  return {
    ...plan,
    combos: [
      ...plan.combos,
      {
        id: makeId('c'),
        tableIds: tables.map((t) => t.id),
        minCovers: min,
        maxCovers: max,
        enabled: true,
      },
    ],
  };
}

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

/**
 * The floor plan editor's state: the plans, the one being edited (with its undo stack), the
 * selection, the live checks (`validatePlan`) and combinations (`deriveCombos`), and the save. The
 * page and the canvas only call these operations; everything that changes the plan goes through
 * `apply`, so each one is a single undo step (a drag previews with `preview` and commits once).
 */
@Injectable()
export class PlanEditorStore {
  private readonly api = inject(ApiClient);
  /** Ids of new elements; tests replace it with a counter. */
  makeId: IdMaker = randomId;

  readonly plans = signal<Plan[]>([]);
  readonly settings = signal<RestaurantSettings>(DEFAULT_RESTAURANT_SETTINGS);
  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly currentId = signal<string | null>(null);
  readonly current = computed(() => this.plans().find((p) => p.id === this.currentId()) ?? null);

  private readonly history = signal<History<PlanData> | null>(null);
  /**
   * A change in progress (a drag), drawn but not yet in the history. Most moves of the pointer stay
   * on the same step of the grid: they are no change, so the plan is not checked nor drawn again.
   */
  private readonly transient = signal<PlanData | null>(null, {
    equal: (a, b) => a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b)),
  });
  /** The plan as last loaded or saved: the editor is dirty while the present is another one. */
  private readonly saved = signal<PlanData | null>(null);

  readonly plan = computed(() => this.transient() ?? this.history()?.present ?? null);
  readonly selection = signal<string[]>([]);
  readonly dirty = computed(() => {
    const history = this.history();
    return history !== null && history.present !== this.saved();
  });
  readonly canUndo = computed(() => {
    const history = this.history();
    return history !== null && canUndo(history);
  });
  readonly canRedo = computed(() => {
    const history = this.history();
    return history !== null && canRedo(history);
  });

  readonly saveState = signal<SaveState>('idle');
  readonly saveError = signal('');

  /** Live checks of the plan, errors first. */
  readonly issues = computed(() => {
    const plan = this.plan();
    if (!plan) return [];
    const issues = validatePlan(plan, this.settings());
    return [...issues].sort((a, b) =>
      a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1,
    );
  });
  readonly errors = computed(() => hardErrors(this.issues()));
  readonly combos = computed(() => {
    const plan = this.plan();
    return plan ? deriveCombos(plan, this.settings()) : [];
  });
  /** The chairs standing at each table (blocked ones, under a neighbour, are not drawn). */
  readonly blocked = computed(() => {
    const plan = this.plan();
    if (!plan) return new Map<string, ReadonlySet<number>>();
    const model = planModel(plan, this.settings());
    return new Map(model.models.map((m) => [m.table.id, model.blocked[m.index]!]));
  });

  readonly selectedTables = computed(() => {
    const plan = this.plan();
    const set = new Set(this.selection());
    return plan ? plan.tables.filter((t) => set.has(t.id)) : [];
  });

  /** Loads the plans and the settings, and opens `planId` (or the default plan). */
  async load(planId?: string | null): Promise<void> {
    this.loading.set(true);
    this.loadError.set('');
    try {
      const [plans, settings] = await Promise.all([
        firstValueFrom(this.api.restaurantPlans()),
        firstValueFrom(this.api.restaurantSettings()),
      ]);
      this.plans.set(plans);
      this.settings.set(settings);
      const target =
        plans.find((p) => p.id === planId) ?? plans.find((p) => p.isDefault) ?? plans[0];
      this.open(target ?? null);
    } catch (error) {
      this.loadError.set(apiErrorMessage(error, 'No se han podido cargar los planos'));
    } finally {
      this.loading.set(false);
    }
  }

  /** Starts editing a plan: a fresh history and no selection. */
  open(plan: Plan | null): void {
    this.currentId.set(plan?.id ?? null);
    const data = plan ? planDataOf(plan) : null;
    this.saved.set(data);
    this.history.set(data ? historyOf(data) : null);
    this.transient.set(null);
    this.selection.set([]);
    this.saveState.set('idle');
    this.saveError.set('');
  }

  openById(id: string): void {
    this.open(this.plans().find((p) => p.id === id) ?? null);
  }

  // --- Changes -------------------------------------------------------------------------------

  /** A change to the plan: one undo step (or merged into the last with the same `mergeKey`). */
  apply(next: PlanData, mergeKey?: string): void {
    const history = this.history();
    if (!history) return;
    this.transient.set(null);
    this.history.set(pushHistory(history, next, mergeKey));
    if (this.saveState() === 'saved' || this.saveState() === 'error') this.saveState.set('idle');
  }

  /** Draws a change in progress (a drag) without recording it. */
  preview(next: PlanData): void {
    this.transient.set(next);
  }

  /** Records the change in progress as one undo step. */
  commitPreview(): void {
    const next = this.transient();
    if (next) this.apply(next);
  }

  cancelPreview(): void {
    this.transient.set(null);
  }

  /** The committed plan (what a drag starts from). */
  base(): PlanData | null {
    return this.history()?.present ?? null;
  }

  undo(): void {
    const history = this.history();
    if (!history) return;
    this.transient.set(null);
    this.history.set(undoHistory(history));
    this.pruneSelection();
  }

  redo(): void {
    const history = this.history();
    if (!history) return;
    this.transient.set(null);
    this.history.set(redoHistory(history));
    this.pruneSelection();
  }

  private pruneSelection(): void {
    const plan = this.plan();
    if (!plan) return;
    const ids = new Set([...plan.tables, ...plan.obstacles, ...plan.zones].map((e) => e.id));
    this.selection.update((selection) => selection.filter((id) => ids.has(id)));
  }

  // --- Selection -----------------------------------------------------------------------------

  /**
   * Consecutive nudges merge into one undo step; a save or a new selection starts a new run, so an
   * undo never goes back past a save or moves other elements.
   */
  private nudgeRun = 0;

  select(id: string, additive = false): void {
    this.nudgeRun++;
    this.selection.update((selection) => toggleSelection(selection, id, additive));
  }

  selectMany(ids: readonly string[]): void {
    this.nudgeRun++;
    this.selection.set([...ids]);
  }

  clearSelection(): void {
    this.nudgeRun++;
    this.selection.set([]);
  }

  // --- Editing operations --------------------------------------------------------------------

  addTable(
    preset: Pick<TablePreset, 'shape' | 'widthM' | 'depthM' | 'seats'>,
    at: PlanPoint,
  ): void {
    const plan = this.base();
    if (!plan) return;
    const table = newTable(plan, preset, at, this.makeId);
    this.apply({ ...plan, tables: [...plan.tables, table] });
    this.selection.set([table.id]);
  }

  addObstacle(kind: ObstacleKind, at: PlanPoint): void {
    const plan = this.base();
    if (!plan) return;
    const obstacle = newObstacle(kind, at, this.makeId);
    this.apply({ ...plan, obstacles: [...plan.obstacles, obstacle] });
    this.selection.set([obstacle.id]);
  }

  addZone(at: PlanPoint): void {
    const plan = this.base();
    if (!plan) return;
    const color =
      CATEGORY_COLOR_PAIRS[(plan.zones.length % (CATEGORY_COLOR_PAIRS.length - 2)) + 2]!.color;
    const zone = newZone(plan, at, color, this.makeId);
    this.apply({ ...plan, zones: [...plan.zones, zone] });
    this.selection.set([zone.id]);
  }

  deleteSelection(): void {
    const plan = this.base();
    if (!plan || this.selection().length === 0) return;
    this.apply(deleteElements(plan, this.selection()));
    this.selection.set([]);
  }

  duplicateSelection(): void {
    const plan = this.base();
    if (!plan || this.selection().length === 0) return;
    const copy = duplicateElements(plan, this.selection(), this.makeId);
    this.apply(copy.plan);
    this.selection.set(copy.ids);
  }

  /** Arrow keys: moves the selection without snapping (it may be off the grid on purpose). */
  nudge(dx: number, dy: number): void {
    const plan = this.base();
    if (!plan || this.selection().length === 0) return;
    this.apply(moveElements(plan, this.selection(), dx, dy), `nudge:${this.nudgeRun}`);
  }

  rotateSelection(delta: number): void {
    const plan = this.base();
    if (!plan || this.selection().length === 0) return;
    this.apply(rotateElements(plan, this.selection(), delta));
  }

  updateTable(id: string, patch: Partial<Table>): void {
    const plan = this.base();
    if (!plan) return;
    const tables = plan.tables.map((t) => {
      if (t.id !== id) return t;
      const next = { ...t, ...patch };
      // A new shape brings its defaults: a round table is a circle and does not join.
      if (patch.shape && patch.shape !== t.shape) {
        if (patch.shape === 'round') {
          next.depthM = next.widthM;
          next.joinable = false;
          next.rotation = 0;
        } else if (patch.shape === 'square') {
          next.depthM = next.widthM;
          next.joinable = true;
        } else next.joinable = true;
      }
      // Seats changed: the covers follow when they were the seats.
      if (patch.seats !== undefined && patch.maxCovers === undefined && t.maxCovers === t.seats) {
        next.maxCovers = patch.seats;
      }
      return normalizeTable(next);
    });
    this.apply({ ...plan, tables }, `table:${id}:${Object.keys(patch).join(',')}`);
  }

  updateObstacle(id: string, patch: Partial<Obstacle>): void {
    const plan = this.base();
    if (!plan) return;
    this.apply(
      { ...plan, obstacles: plan.obstacles.map((o) => (o.id === id ? { ...o, ...patch } : o)) },
      `obstacle:${id}:${Object.keys(patch).join(',')}`,
    );
  }

  updateZone(id: string, patch: Partial<Zone>): void {
    const plan = this.base();
    if (!plan) return;
    this.apply(
      { ...plan, zones: plan.zones.map((z) => (z.id === id ? { ...z, ...patch } : z)) },
      `zone:${id}:${Object.keys(patch).join(',')}`,
    );
  }

  updateRoom(
    patch: Partial<Pick<PlanData, 'name' | 'widthM' | 'depthM' | 'chairsInventory'>>,
  ): void {
    const plan = this.base();
    if (!plan) return;
    this.apply({ ...plan, ...patch }, `room:${Object.keys(patch).join(',')}`);
  }

  setCombo(
    combo: DerivedCombo,
    patch: Partial<Pick<Combo, 'enabled' | 'minCovers' | 'maxCovers'>>,
  ): void {
    const plan = this.base();
    if (!plan) return;
    this.apply(setComboOverride(plan, combo, patch, this.makeId, this.settings()));
  }

  removeCombo(comboId: string): void {
    const plan = this.base();
    if (!plan) return;
    this.apply(removeComboEntry(plan, comboId));
  }

  /** A manual combination of the selected tables (2 to 4). */
  addComboFromSelection(): void {
    const plan = this.base();
    if (!plan) return;
    this.apply(
      addManualCombo(
        plan,
        this.selectedTables().map((t) => t.id),
        this.makeId,
      ),
    );
  }

  /**
   * «Distribuir automáticamente»: the room keeps its size, obstacles and zones and gets the tables
   * the generator placed (replacing the current ones). Returns what the generator reported.
   */
  distribute(inventory: readonly InventoryItem[]): GenerateLayoutResult | null {
    const plan = this.base();
    if (!plan) return null;
    const result = generateLayout({
      widthM: plan.widthM,
      depthM: plan.depthM,
      inventory,
      obstacles: plan.obstacles,
      settings: this.settings(),
      chairsInventory: plan.chairsInventory,
      name: plan.name,
    });
    this.apply({ ...plan, tables: result.plan.tables, combos: [] });
    this.selection.set([]);
    return result;
  }

  // --- Plans ---------------------------------------------------------------------------------

  /** Saves the plan being edited. Hard errors are not sent: the issues panel lists them. */
  async save(): Promise<boolean> {
    const id = this.currentId();
    const plan = this.history()?.present;
    if (!id || !plan) return false;
    if (this.errors().length > 0) {
      this.saveState.set('error');
      this.saveError.set('Corrige los errores marcados antes de guardar.');
      return false;
    }
    this.saveState.set('saving');
    this.saveError.set('');
    try {
      const saved = await firstValueFrom(this.api.saveRestaurantPlan(id, planInputOf(plan)));
      this.plans.update((plans) => plans.map((p) => (p.id === saved.id ? saved : p)));
      // The history stays (undo keeps working); what was sent is now the clean state.
      this.saved.set(plan);
      this.nudgeRun++;
      this.saveState.set('saved');
      return true;
    } catch (error) {
      this.saveState.set('error');
      this.saveError.set(apiErrorSummary(error, 'No se ha podido guardar el plano'));
      return false;
    }
  }

  async create(name: string): Promise<Plan> {
    const plan = await firstValueFrom(this.api.createRestaurantPlan(emptyPlan(name)));
    this.plans.update((plans) => [...plans, plan]);
    this.open(plan);
    return plan;
  }

  async duplicate(name: string): Promise<Plan | null> {
    const id = this.currentId();
    if (!id) return null;
    const plan = await firstValueFrom(this.api.duplicateRestaurantPlan(id, { name }));
    this.plans.update((plans) => [...plans, plan]);
    this.open(plan);
    return plan;
  }

  /** Renames the plan and saves it (with any other change pending). */
  async rename(name: string): Promise<boolean> {
    const before = this.history();
    this.updateRoom({ name });
    const saved = await this.save();
    // Refused: the plan keeps its old name (the error stays on show).
    if (!saved) this.history.set(before);
    return saved;
  }

  async makeDefault(): Promise<void> {
    const id = this.currentId();
    if (!id) return;
    const updated = await firstValueFrom(this.api.makeDefaultRestaurantPlan(id));
    this.plans.update((plans) =>
      plans.map((p) =>
        p.id === updated.id ? { ...p, isDefault: true } : { ...p, isDefault: false },
      ),
    );
  }

  /** Deletes the plan being edited and opens the default one. */
  async remove(): Promise<void> {
    const id = this.currentId();
    if (!id) return;
    await firstValueFrom(this.api.deleteRestaurantPlan(id));
    const plans = await firstValueFrom(this.api.restaurantPlans());
    this.plans.set(plans);
    this.open(plans.find((p) => p.isDefault) ?? plans[0] ?? null);
  }
}
