import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import type {
  GenerateLayoutResult,
  InventoryItem,
  ObstacleKind,
  TableShape,
} from '@rayrecords/shared';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialog } from '../../core/ui/confirm-dialog';
import { SelectModule } from 'primeng/select';
import { apiErrorMessage } from '../../core/api/errors';
import { FitViewport } from '../../core/ui/fit-viewport';
import { Icon } from '../../core/ui/icon';
import type { IconName } from '../../core/ui/tabler-icons.generated';
import { PageHeader } from '../../core/ui/page-header';
import { Toast } from '../../core/ui/toast';
import { injectIsPhone } from '../../core/ui/viewport';
import { PlanCanvas, type CanvasGesture } from './plan-canvas';
import {
  NUDGE_BIG_M,
  NUDGE_M,
  OBSTACLE_LABELS,
  ROTATE_STEP,
  SNAP_M,
  TABLE_PRESETS,
  angleTo,
  clearanceLines,
  cycleTable,
  elementFrame,
  moveElements,
  popoverPlacement,
  resizeElement,
  selectionScreenBox,
  setRotation,
  type ElementKind,
  type Insets,
  type PopoverPlacement,
  type TablePreset,
} from './plan-canvas-logic';
import { PlanEditorStore } from './plan-editor.store';
import { PlanGenerateDialog, countsFromTables } from './plan-generate-dialog';
import { PlanNameDialog } from './plan-name-dialog';
import { PlanProperties } from './plan-properties';
import type { HasUnsavedChanges } from './unsaved-changes.guard';
import { dangerQuestion } from '../../core/ui/confirmations';

type Sheet = 'room' | 'issues' | 'combos';
type ToolMenu = TableShape | 'obstacle';
type NameAction = 'new' | 'duplicate' | 'rename';

const SHEET_TITLES: Record<Sheet, string> = {
  room: 'Sala',
  issues: 'Avisos',
  combos: 'Juntas',
};

const TABLE_TOOLS: readonly { shape: TableShape; label: string; icon: IconName }[] = [
  { shape: 'round', label: 'Mesa redonda', icon: 'circle' },
  { shape: 'square', label: 'Mesa cuadrada', icon: 'square' },
  { shape: 'rect', label: 'Mesa rectangular', icon: 'rectangle' },
];

/**
 * Room the popover keeps free on the canvas: the toolbar on the left, the pills on top, the zoom
 * buttons and the ruler at the bottom. An open sheet takes the right (its width is in the SCSS).
 */
const POPOVER_INSETS: Insets = { top: 56, right: 8, bottom: 56, left: 72 };
const SHEET_WIDTH_PX = 352;
const DEFAULT_POPOVER_SIZE = { width: 320, height: 240 };

const metres = (n: number) => String(n).replace('.', ',');

const NAME_DIALOG: Record<NameAction, { title: string; action: string }> = {
  new: { title: 'Nuevo plano', action: 'Crear' },
  duplicate: { title: 'Duplicar plano', action: 'Duplicar' },
  rename: { title: 'Renombrar plano', action: 'Renombrar' },
};

/** Whether a key press comes from a place where typing goes (fields, selects, dialogs). */
function typingTarget(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  return !!target?.closest(
    'input, textarea, select, [contenteditable="true"], .p-select, [role="dialog"], [role="menu"]',
  );
}

/**
 * «Plano»: the floor plan editor, canvas first. The room in metres takes the whole width (see
 * `PlanCanvas`); a slim floating toolbar on it adds tables (a menu of sizes per shape), obstacles
 * and zones, distributes automatically and undoes. Selecting something opens a popover next to it
 * with the essentials (see `PlanProperties`), placed by `popoverPlacement` so it stays on the
 * canvas, follows pans and zooms and hides while dragging. The room, the combinations and the live
 * checks open as sheets from the pills in the top-right corner. Changes are explicit: «Guardar»
 * (Ctrl+S), with undo and redo of the session and a question before leaving with unsaved changes.
 * On a phone the plan is shown read only.
 */
@Component({
  selector: 'app-plan-page',
  imports: [
    ConfirmDialog,
    FitViewport,
    FormsModule,
    Icon,
    PageHeader,
    PlanCanvas,
    PlanGenerateDialog,
    PlanNameDialog,
    PlanProperties,
    SelectModule,
    Toast,
  ],
  providers: [PlanEditorStore, ConfirmationService],
  host: {
    class: 'page',
    '(document:keydown)': 'onKeydown($event)',
    '(document:pointerdown)': 'onDocumentPointer($event)',
    '(window:beforeunload)': 'onBeforeUnload($event)',
  },
  styleUrl: './plan-page.scss',
  templateUrl: './plan-page.html',
})
export class PlanPage implements HasUnsavedChanges {
  protected readonly store = inject(PlanEditorStore);
  private readonly confirmation = inject(ConfirmationService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly phone = injectIsPhone();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly canvas = viewChild(PlanCanvas);
  private readonly popoverEl = viewChild<ElementRef<HTMLElement>>('popover');

  protected readonly tableTools = TABLE_TOOLS.map((tool) => ({
    ...tool,
    presets: TABLE_PRESETS.filter((p) => p.shape === tool.shape),
  }));
  protected readonly sheetTitles = SHEET_TITLES;
  protected readonly obstacleKinds: readonly ObstacleKind[] = [
    'bar',
    'column',
    'wall',
    'door',
    'other',
  ];
  protected readonly obstacleLabels = OBSTACLE_LABELS;

  protected readonly sheet = signal<Sheet | null>(null);
  protected readonly menu = signal<ToolMenu | null>(null);
  protected readonly notice = signal('');

  /** A drag in progress: the popover hides and comes back where the selection lands. */
  private readonly dragging = signal(false);
  /** The selection whose popover was closed (Escape, its X): it stays closed until it changes. */
  private readonly closedFor = signal<string | null>(null);
  private readonly popoverSize = signal(DEFAULT_POPOVER_SIZE);

  /** Where the popover of the selection is, or `null` when it is not shown. */
  protected readonly popover = computed<(PopoverPlacement & { maxHeight: number | null }) | null>(
    () => {
      const selection = this.store.selection();
      const plan = this.store.plan();
      const canvas = this.canvas();
      if (this.phone() || !plan || !canvas || selection.length === 0 || this.dragging()) {
        return null;
      }
      if (this.closedFor() === selection.join(',')) return null;
      const size = canvas.currentSize();
      // Not measured yet (or no layout at all): the top-left corner, clear of the toolbar.
      if (size.width === 0 || size.height === 0) {
        return {
          left: POPOVER_INSETS.left,
          top: POPOVER_INSETS.top,
          side: 'right',
          caret: 24,
          maxHeight: null,
        };
      }
      const anchor = selectionScreenBox(plan, selection, canvas.currentView());
      if (!anchor) return null;
      const insets = {
        ...POPOVER_INSETS,
        right: this.sheet() ? SHEET_WIDTH_PX + 2 * POPOVER_INSETS.right + 4 : POPOVER_INSETS.right,
      };
      const placement = popoverPlacement(anchor, this.popoverSize(), size, { insets });
      return placement ? { ...placement, maxHeight: size.height - 16 } : null;
    },
  );

  protected readonly nameAction = signal<NameAction | null>(null);
  protected readonly nameBusy = signal(false);
  protected readonly nameError = signal('');
  protected readonly nameDialog = computed(() => {
    const action = this.nameAction();
    return action ? NAME_DIALOG[action] : NAME_DIALOG.new;
  });
  protected readonly nameInitial = computed(() => {
    const action = this.nameAction();
    const name = this.store.plan()?.name ?? '';
    if (action === 'duplicate') return `${name} (copia)`.slice(0, 60);
    if (action === 'rename') return name;
    return '';
  });

  protected readonly generateOpen = signal(false);
  protected readonly generateResult = signal<GenerateLayoutResult | null>(null);
  protected readonly generateCounts = computed(() =>
    countsFromTables(this.store.plan()?.tables ?? []),
  );

  protected readonly planOptions = computed(() =>
    this.store
      .plans()
      .map((p) => ({ id: p.id, label: p.isDefault ? `${p.name} · predeterminado` : p.name })),
  );
  protected readonly lines = computed(() => clearanceLines(this.store.issues()));
  protected readonly warnings = computed(
    () => this.store.issues().length - this.store.errors().length,
  );
  protected readonly comboLabel = (ids: readonly string[]) => {
    const labels = new Map((this.store.plan()?.tables ?? []).map((t) => [t.id, t.label]));
    return ids.map((id) => labels.get(id) ?? id).join('+');
  };
  protected readonly canCombine = computed(() => {
    const n = this.store.selectedTables().length;
    return n >= 2 && n <= 4;
  });
  protected readonly saveLabel = computed(() => {
    switch (this.store.saveState()) {
      case 'saving':
        return 'Guardando…';
      case 'saved':
        return this.store.dirty() ? 'Cambios sin guardar' : 'Guardado';
      default:
        return this.store.dirty() ? 'Cambios sin guardar' : 'Sin cambios';
    }
  });

  constructor() {
    void this.store.load(this.route.snapshot.queryParamMap.get('plan'));
    // The popover's real size («Más opciones» makes it taller) feeds its placement.
    effect((onCleanup) => {
      const el = this.popoverEl()?.nativeElement;
      if (!el || typeof ResizeObserver !== 'function') return;
      const observer = new ResizeObserver(() => {
        const width = el.offsetWidth;
        const height = el.offsetHeight;
        const old = this.popoverSize();
        if (width > 0 && (width !== old.width || height !== old.height)) {
          this.popoverSize.set({ width, height });
        }
      });
      observer.observe(el);
      onCleanup(() => observer.disconnect());
    });
  }

  /** Whether the changes of the plan may be lost. */
  askToLeave(): Promise<boolean> {
    return new Promise((answer) =>
      this.confirmation.confirm(
        dangerQuestion({
          header: 'Hay cambios sin guardar',
          message: 'Se perderán los cambios hechos en el plano.',
          acceptLabel: 'Descartar los cambios',
          rejectLabel: 'Seguir editando',
          accept: () => answer(true),
          reject: () => answer(false),
        }),
      ),
    );
  }

  hasUnsavedChanges(): boolean {
    return this.store.dirty();
  }

  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.store.dirty()) event.preventDefault();
  }

  // --- Canvas ----------------------------------------------------------------------------------

  protected onPicked(event: { id: string; kind: ElementKind; ids: string[] }): void {
    this.store.selectMany(event.ids);
    // A click on what is already selected brings its popover back.
    this.closedFor.set(null);
    this.menu.set(null);
  }

  protected onBackground(): void {
    this.store.clearSelection();
    this.menu.set(null);
  }

  protected onGesture(g: CanvasGesture): void {
    if (this.phone()) return;
    if (g.phase === 'cancel') {
      this.dragging.set(false);
      this.store.cancelPreview();
      return;
    }
    if (g.phase === 'end') {
      this.dragging.set(false);
      this.store.commitPreview();
      return;
    }
    this.dragging.set(true);
    const base = this.store.base();
    if (!base) return;
    const snapStep = g.free ? 0 : SNAP_M;
    if (g.kind === 'move') {
      this.store.preview(moveElements(base, g.ids, g.dx, g.dy, snapStep));
    } else if (g.kind === 'rotate') {
      const id = g.ids[0];
      const frame = id ? elementFrame(base, id) : null;
      if (id && frame)
        this.store.preview(setRotation(base, id, angleTo(frame.center, g.point), g.free));
    } else if (g.ids[0]) {
      this.store.preview(resizeElement(base, g.ids[0], g.point, snapStep));
    }
  }

  private center() {
    return this.canvas()?.visibleCenter() ?? { x: 1, y: 1 };
  }

  protected addTable(presetId: string): void {
    const preset = TABLE_PRESETS.find((p) => p.id === presetId);
    if (preset) this.store.addTable(preset, this.center());
    this.afterAdd();
  }

  protected addObstacle(kind: ObstacleKind): void {
    this.store.addObstacle(kind, this.center());
    this.afterAdd();
  }

  protected addZone(): void {
    this.store.addZone(this.center());
    this.afterAdd();
  }

  /** A new element is selected: its popover opens and the menu closes. */
  private afterAdd(): void {
    this.closedFor.set(null);
    this.menu.set(null);
  }

  /** The toolbar's arrow: selects the next table and puts the focus on it. */
  protected selectNext(): void {
    const plan = this.store.plan();
    const id = plan ? cycleTable(plan, this.store.selection()) : null;
    if (!id) return;
    this.store.selectMany([id]);
    this.closedFor.set(null);
    this.canvas()?.focusElement(id);
  }

  protected presetSize(preset: TablePreset): string {
    return preset.shape === 'round'
      ? `Ø ${metres(preset.widthM)} m`
      : `${metres(preset.widthM)} × ${metres(preset.depthM)} m`;
  }

  // --- Floating pieces -------------------------------------------------------------------------

  protected toggleMenu(menu: ToolMenu): void {
    if (this.menu() === menu) {
      this.menu.set(null);
      return;
    }
    this.menu.set(menu);
    // The keyboard lands on the first choice.
    afterNextRender(
      () => this.host.querySelector<HTMLElement>('.menu [role="menuitem"]')?.focus(),
      { injector: this.injector },
    );
  }

  /** Up and down walk the open menu, going round. */
  protected onMenuKey(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = [...this.host.querySelectorAll<HTMLElement>('.menu [role="menuitem"]')];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    items[(index + step + items.length) % items.length]?.focus();
  }

  /** A press outside the toolbar closes its menu. */
  protected onDocumentPointer(event: PointerEvent): void {
    if (!this.menu()) return;
    const target = event.target as HTMLElement | null;
    if (!target?.closest('.tool')) this.menu.set(null);
  }

  protected toggleSheet(sheet: Sheet): void {
    this.sheet.set(this.sheet() === sheet ? null : sheet);
  }

  /** Closes the open sheet; `refocus` gives the focus back to its pill. */
  protected closeSheet(refocus: boolean): void {
    const open = this.sheet();
    this.sheet.set(null);
    if (refocus && open) {
      this.host.querySelector<HTMLElement>(`[data-sheet="${open}"]`)?.focus();
    }
  }

  /** Closes the popover (the selection stays); `refocus` puts the focus back on the element. */
  protected closePopover(refocus: boolean): void {
    const selection = this.store.selection();
    this.closedFor.set(selection.join(','));
    if (refocus && selection.length === 1) this.canvas()?.focusElement(selection[0]!);
  }

  /** Puts the focus on the popover's first field (Enter on a focused element of the plan). */
  private focusPopover(): boolean {
    const el = this.popoverEl()?.nativeElement;
    const field =
      el?.querySelector<HTMLElement>('input:not([disabled])') ??
      el?.querySelector<HTMLElement>('button:not([disabled])');
    field?.focus();
    return !!field;
  }

  /**
   * Escape closes the innermost floating piece: a menu, the sheet or popover holding the focus,
   * the popover, the sheet; with nothing open it clears the selection.
   */
  private onEscape(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    // An open dropdown closes its own list first, and a dialog itself.
    if (target?.closest('.p-select')?.querySelector('[aria-expanded="true"]')) return;
    if (target?.closest('[role="dialog"], [role="alertdialog"]')) return;
    const menu = this.menu();
    if (menu) {
      this.menu.set(null);
      this.host.querySelector<HTMLElement>(`[data-menu="${menu}"]`)?.focus();
      return;
    }
    if (target?.closest('.sheet')) {
      this.closeSheet(true);
      return;
    }
    if (this.popover()) {
      this.closePopover(!!target?.closest('.popover'));
      return;
    }
    if (this.sheet()) {
      this.closeSheet(false);
      return;
    }
    this.store.clearSelection();
  }

  protected selectIssue(ids: readonly string[]): void {
    const plan = this.store.plan();
    if (!plan) return;
    const known = new Set([...plan.tables, ...plan.obstacles, ...plan.zones].map((e) => e.id));
    this.store.selectMany(ids.filter((id) => known.has(id)));
  }

  // --- Keyboard --------------------------------------------------------------------------------

  protected onKeydown(event: KeyboardEvent): void {
    if (this.phone() || !this.store.plan()) return;
    const ctrl = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    // Saving works from anywhere on the screen, a field included.
    if (ctrl && key === 's') {
      event.preventDefault();
      void this.save();
      return;
    }
    if (this.nameAction() || this.generateOpen()) return;
    if (key === 'escape' && !ctrl && !event.altKey) {
      this.onEscape(event);
      return;
    }
    if (typingTarget(event)) return;
    if (key === 'enter' && (event.target as HTMLElement | null)?.closest?.('[data-el]')) {
      if (this.focusPopover()) event.preventDefault();
      return;
    }
    if (ctrl && key === 'z' && !event.shiftKey) {
      event.preventDefault();
      this.store.undo();
    } else if (ctrl && (key === 'y' || (key === 'z' && event.shiftKey))) {
      event.preventDefault();
      this.store.redo();
    } else if (ctrl && key === 'd') {
      event.preventDefault();
      this.store.duplicateSelection();
    } else if (event.altKey || ctrl) {
      return;
    } else if (key === 'delete' || key === 'backspace') {
      if (this.store.selection().length === 0) return;
      event.preventDefault();
      this.store.deleteSelection();
    } else if (key === 'r') {
      if (this.store.selection().length === 0) return;
      event.preventDefault();
      this.store.rotateSelection(event.shiftKey ? -ROTATE_STEP : ROTATE_STEP);
    } else if (key.startsWith('arrow')) {
      if (this.store.selection().length === 0) return;
      event.preventDefault();
      const step = event.shiftKey ? NUDGE_BIG_M : NUDGE_M;
      const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0;
      const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0;
      this.store.nudge(dx, dy);
    }
  }

  // --- Plans -----------------------------------------------------------------------------------

  protected async save(): Promise<void> {
    if (!this.store.dirty() && this.store.saveState() !== 'error') return;
    if (await this.store.save()) this.notice.set('Plano guardado.');
  }

  /** Changing plan with unsaved changes asks first. */
  protected async switchPlan(id: string): Promise<void> {
    if (id === this.store.currentId()) return;
    if (this.store.dirty() && !(await this.askToLeave())) {
      // Put the picker back on the plan being edited.
      const current = this.store.currentId();
      this.store.currentId.set(null);
      queueMicrotask(() => this.store.currentId.set(current));
      return;
    }
    this.store.openById(id);
    void this.router.navigate([], { queryParams: { plan: id }, replaceUrl: true });
  }

  protected async openName(action: NameAction): Promise<void> {
    if (action !== 'rename' && this.store.dirty() && !(await this.askToLeave())) return;
    this.nameError.set('');
    this.nameAction.set(action);
  }

  protected async confirmName(name: string): Promise<void> {
    const action = this.nameAction();
    if (!action) return;
    this.nameBusy.set(true);
    this.nameError.set('');
    try {
      if (action === 'new') {
        await this.store.create(name);
        this.notice.set(`Plano «${name}» creado.`);
      } else if (action === 'duplicate') {
        await this.store.duplicate(name);
        this.notice.set(`Copia «${name}» creada.`);
      } else if (!(await this.store.rename(name))) {
        this.nameError.set(this.store.saveError() || 'No se ha podido renombrar');
        return;
      }
      this.nameAction.set(null);
    } catch (error) {
      this.nameError.set(apiErrorMessage(error));
    } finally {
      this.nameBusy.set(false);
    }
  }

  protected async makeDefault(): Promise<void> {
    try {
      await this.store.makeDefault();
      this.notice.set('Es el plano predeterminado: el servicio y las reservas lo usan.');
    } catch (error) {
      this.notice.set(apiErrorMessage(error));
    }
  }

  protected confirmDelete(): void {
    const plan = this.store.current();
    if (!plan) return;
    this.confirmation.confirm(
      dangerQuestion({
        header: 'Eliminar plano',
        message: `Se eliminará «${plan.name}». Las reservas no cambian.`,
        acceptLabel: 'Eliminar',
        accept: async () => {
          try {
            await this.store.remove();
            this.notice.set(`Plano «${plan.name}» eliminado.`);
          } catch (error) {
            this.notice.set(apiErrorMessage(error));
          }
        },
      }),
    );
  }

  protected distribute(inventory: InventoryItem[]): void {
    this.generateResult.set(this.store.distribute(inventory));
  }

  protected openGenerate(): void {
    this.generateResult.set(null);
    this.generateOpen.set(true);
  }

  protected setComboEnabled(comboId: string, enabled: boolean): void {
    const combo = this.store.combos().find((c) => c.id === comboId);
    if (combo) this.store.setCombo(combo, { enabled });
  }

  protected setComboCovers(comboId: string, field: 'minCovers' | 'maxCovers', value: string): void {
    const combo = this.store.combos().find((c) => c.id === comboId);
    const n = Math.round(Number(value));
    if (combo && Number.isFinite(n) && n >= 1) this.store.setCombo(combo, { [field]: n });
  }
}
