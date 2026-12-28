import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  CHAIR_SIZE_M,
  chairPositions,
  planModel,
  type ObstacleKind,
  type PlanData,
  type PlanPoint,
} from '@rayrecords/shared';
import { DRAG_THRESHOLD, trackPointerDrag } from '../../core/ui/pointer-drag';
import { Icon } from '../../core/ui/icon';
import {
  EDIT_INSETS,
  FLOOR_JOINTS_MIN_SCALE,
  OBSTACLE_LABELS,
  PLANK_LENGTH_M,
  PLANK_WIDTH_M,
  VIEW_INSETS,
  ZOOM_STEP,
  fitNote,
  fitView,
  handlePositions,
  panBy,
  rulerLength,
  screenToPlan,
  toggleSelection,
  viewBox,
  zoomAt,
  type CanvasGhost,
  type ElementKind,
  type PlanView,
  type TableState,
} from './plan-canvas-logic';

export type { CanvasGhost, TableState } from './plan-canvas-logic';

/** A gesture of the editor, in room metres; the page turns it into a change of the plan. */
export interface CanvasGesture {
  kind: 'move' | 'rotate' | 'resize';
  phase: 'move' | 'end' | 'cancel';
  ids: string[];
  /** Total displacement since the press (move). */
  dx: number;
  dy: number;
  /** The pointer, in metres (rotate, resize). */
  point: PlanPoint;
  /** Alt held: no snapping. */
  free: boolean;
}

export interface CanvasLine {
  from: PlanPoint;
  to: PlanPoint;
  label: string;
}

/**
 * The floor plan drawn in metres: an SVG whose `viewBox` is the part of the room on screen, so
 * every shape is written in metres and the zoom is just the view (see `plan-canvas-logic.ts`).
 * Draws the floor (a quiet parquet of straight planks, plain when zoomed far out), a faint 1 m grid
 * while editing, zones (a dashed outline over a light tint), obstacles, tables with their standing
 * chairs, the selection with its handles, clearance lines, the states of the service and the
 * ghosts of a layout suggestion. In `edit` mode a press selects and drags (the page applies the
 * gestures) and every element takes the focus with Tab, which selects it; in `view` mode a drag
 * pans, also one that starts on a table. In the editor the wheel zooms; in view mode a plain wheel
 * scrolls the page (the plan fills most of it) and Ctrl+wheel zooms. The buttons always zoom;
 * space or the middle button pans. The page may lay its own controls over the canvas.
 */
@Component({
  selector: 'app-plan-canvas',
  imports: [Icon],
  host: {
    '[class.editing]': "mode() === 'edit'",
    '[class.panning]': 'panning()',
    '[class.tools-bottom]': "toolsAt() === 'bottom'",
    '(document:keydown.space)': 'onSpace($event, true)',
    '(document:keyup.space)': 'onSpace($event, false)',
  },
  styles: `
    /* What floats on the plan is one tone above it, whether it lies on the floor or beside it. */
    :host {
      --control: var(--menu);
      --control-hover: var(--menu-hover);
      --control-press: var(--menu-fill);

      position: relative;
      display: block;
      overflow: hidden;
      min-height: 12rem;
      border-radius: var(--radius-container);
      background: var(--canvas);
      touch-action: none;
      user-select: none;
    }

    :host(.panning) svg {
      cursor: grab;
      will-change: translate;
    }

    /* The texts are measured in metres: the letter spacing of the page, in pixels, would pile them up. */
    svg {
      display: block;
      width: 100%;
      height: 100%;
      /* The rest of the room is drawn too, for a pan to bring it in. */
      overflow: visible;
      letter-spacing: 0;
    }

    .room {
      fill: var(--floor);
      stroke: var(--line-strong);
    }

    .floor-plank {
      fill: var(--floor);
    }

    .floor-joint {
      fill: var(--floor-joint);
    }

    .grid {
      stroke: var(--line-strong);
      stroke-width: 0.5;
      opacity: 0.3;
    }

    .zone rect {
      fill-opacity: 0.1;
      stroke: var(--muted);
      stroke-opacity: 0.7;
      stroke-dasharray: 4 3;
    }

    .zone text {
      fill: var(--muted);
      font-size: 0.3px;
      font-weight: 600;
    }

    .obstacle {
      fill: var(--line-strong);
      stroke: var(--muted);
    }

    .obstacle.door {
      fill: var(--surface);
      stroke-dasharray: 3 2;
    }

    .obstacle.wall,
    .obstacle.column {
      fill: var(--muted);
    }

    .chair {
      fill: var(--surface-2);
      stroke: var(--line-strong);
    }

    .top {
      fill: var(--surface);
      stroke: var(--text);
      stroke-width: 1.25;
    }

    .table text {
      fill: var(--text);
      font-size: 0.3px;
      font-weight: 600;
      text-anchor: middle;
      dominant-baseline: central;
      pointer-events: none;
    }

    .table text.note {
      fill: var(--muted);
      font-size: 0.2px;
      font-weight: 500;
    }

    :is(.st-reserved, .st-seated, .st-releasing) .top {
      stroke-width: 2;
    }

    .st-reserved .top {
      fill: var(--warning-soft);
      stroke: var(--warning-solid);
    }

    .st-seated .top {
      fill: var(--accent-soft);
      stroke: var(--accent-text);
    }

    .st-releasing .top {
      fill: var(--success-soft);
      stroke: var(--success-solid);
    }

    .moved .top {
      stroke: var(--accent-text);
      stroke-width: 2.5;
    }

    .ghost {
      fill: none;
      stroke: var(--muted);
      stroke-dasharray: 4 3;
    }

    .drop-target .top {
      stroke: var(--accent-text);
      stroke-width: 3;
    }

    .selected {
      fill: none;
      stroke: var(--accent-text);
      stroke-width: 2;
      pointer-events: none;
    }

    .handle {
      fill: var(--surface);
      stroke: var(--accent-text);
      stroke-width: 1.5;
      cursor: pointer;
    }

    .handle.resize {
      cursor: nwse-resize;
    }

    .issue-line {
      stroke: var(--danger);
      stroke-width: 1.5;
      pointer-events: none;
    }

    .issue-label {
      fill: var(--danger);
      font-size: 0.2px;
      font-weight: 600;
      text-anchor: middle;
      pointer-events: none;
    }

    .el {
      cursor: default;
    }

    :host(.editing) .el {
      cursor: move;
    }

    .el:focus {
      outline: none;
    }

    .el:focus-visible {
      outline: 2px solid var(--accent-text);
      outline-offset: 2px;
    }

    .tools {
      position: absolute;
      top: var(--space-3);
      right: var(--space-3);
      display: flex;
      gap: 6px;
    }

    :host(.tools-bottom) .tools {
      top: auto;
      bottom: var(--space-3);
    }

    .ruler {
      position: absolute;
      bottom: var(--space-3);
      left: var(--space-3);
      padding: 6px 14px 10px;
      border-radius: var(--radius-lg);
      background: var(--menu);
      display: flex;
      flex-direction: column;
      gap: 2px;
      color: var(--muted);
      font-size: var(--text-xs);
      white-space: nowrap;
      pointer-events: none;
    }

    @media (hover: none) {
      .wheel-hint {
        display: none;
      }
    }

    .ruler > span:last-child {
      height: 6px;
      border: 1px solid var(--muted);
      border-top: 0;
    }

    @media (width <= 767px) {
      .tools .btn {
        min-width: var(--touch-target);
        min-height: var(--touch-target);
      }
    }
  `,
  template: `
    <svg
      #svg
      [attr.viewBox]="box()"
      [style.translate]="shift()"
      [attr.role]="focusable() ? 'group' : 'img'"
      [attr.aria-label]="ariaLabel()"
      (pointerdown)="onBackground($event)"
    >
      <defs>
        <!-- Two rows of planks, the second shifted by half a plank; the joints are thin strips
          inside the tile so none is cut in half at its edge. -->
        <pattern
          id="plan-floor"
          [attr.width]="plank.length"
          [attr.height]="plank.width * 2"
          patternUnits="userSpaceOnUse"
        >
          <rect class="floor-plank" [attr.width]="plank.length" [attr.height]="plank.width * 2" />
          <rect class="floor-joint" [attr.width]="plank.length" [attr.height]="plank.joint" />
          <rect
            class="floor-joint"
            [attr.y]="plank.width"
            [attr.width]="plank.length"
            [attr.height]="plank.joint"
          />
          <rect class="floor-joint" [attr.width]="plank.joint" [attr.height]="plank.width" />
          <rect
            class="floor-joint"
            [attr.x]="plank.length / 2"
            [attr.y]="plank.width"
            [attr.width]="plank.joint"
            [attr.height]="plank.width"
          />
        </pattern>
        <pattern id="plan-grid" width="1" height="1" patternUnits="userSpaceOnUse">
          <path class="grid" d="M 1 0 L 0 0 0 1" fill="none" vector-effect="non-scaling-stroke" />
        </pattern>
      </defs>

      <rect
        class="room"
        x="0"
        y="0"
        [attr.width]="plan().widthM"
        [attr.height]="plan().depthM"
        vector-effect="non-scaling-stroke"
      />
      @if (jointed()) {
        <rect
          class="floor"
          x="0"
          y="0"
          [attr.width]="plan().widthM"
          [attr.height]="plan().depthM"
          fill="url(#plan-floor)"
          pointer-events="none"
        />
      }
      @if (mode() === 'edit') {
        <rect
          class="grid-overlay"
          x="0"
          y="0"
          [attr.width]="plan().widthM"
          [attr.height]="plan().depthM"
          fill="url(#plan-grid)"
          pointer-events="none"
        />
      }

      @for (zone of plan().zones; track zone.id) {
        <g
          class="zone el"
          [attr.data-el]="zone.id"
          [attr.tabindex]="focusable() ? 0 : null"
          [attr.role]="focusable() ? 'button' : null"
          [attr.aria-label]="focusable() ? 'Zona ' + zone.name : null"
          [attr.aria-pressed]="focusable() ? selection().includes(zone.id) : null"
          (pointerdown)="onElement($event, zone.id, 'zone')"
          (focus)="onFocus(zone.id, 'zone')"
        >
          <rect
            [attr.x]="zone.rect.x"
            [attr.y]="zone.rect.y"
            [attr.width]="zone.rect.w"
            [attr.height]="zone.rect.h"
            [attr.fill]="zone.color"
            vector-effect="non-scaling-stroke"
          />
          <text [attr.x]="zone.rect.x + 0.12" [attr.y]="zone.rect.y + 0.35">{{ zone.name }}</text>
        </g>
      }

      @for (o of plan().obstacles; track o.id) {
        <rect
          [attr.class]="'obstacle el ' + o.kind"
          [attr.x]="o.rect.x"
          [attr.y]="o.rect.y"
          [attr.width]="o.rect.w"
          [attr.height]="o.rect.h"
          [attr.transform]="
            'rotate(' +
            o.rotation +
            ' ' +
            (o.rect.x + o.rect.w / 2) +
            ' ' +
            (o.rect.y + o.rect.h / 2) +
            ')'
          "
          vector-effect="non-scaling-stroke"
          [attr.data-el]="o.id"
          [attr.tabindex]="focusable() ? 0 : null"
          [attr.role]="focusable() ? 'button' : null"
          [attr.aria-label]="focusable() ? obstacleTitle(o.kind) : null"
          [attr.aria-pressed]="focusable() ? selection().includes(o.id) : null"
          (pointerdown)="onElement($event, o.id, 'obstacle')"
          (focus)="onFocus(o.id, 'obstacle')"
        >
          <title>{{ obstacleTitle(o.kind) }}</title>
        </rect>
      }

      @for (ghost of ghostShapes(); track ghost.id) {
        @if (ghost.round) {
          <circle
            class="ghost"
            [attr.cx]="ghost.x"
            [attr.cy]="ghost.y"
            [attr.r]="ghost.w / 2"
            vector-effect="non-scaling-stroke"
          />
        } @else {
          <rect
            class="ghost"
            [attr.x]="-ghost.w / 2"
            [attr.y]="-ghost.d / 2"
            [attr.width]="ghost.w"
            [attr.height]="ghost.d"
            [attr.transform]="
              'translate(' + ghost.x + ' ' + ghost.y + ') rotate(' + ghost.rotation + ')'
            "
            vector-effect="non-scaling-stroke"
          />
        }
      }

      @for (item of tables(); track item.table.id) {
        <g
          class="table el"
          [class.st-reserved]="item.state === 'reserved'"
          [class.st-seated]="item.state === 'seated'"
          [class.st-releasing]="item.state === 'releasing'"
          [class.moved]="item.moved"
          [class.drop-target]="dropOver() === item.table.id"
          [attr.data-table]="item.table.id"
          [attr.data-el]="item.table.id"
          [attr.tabindex]="focusable() ? 0 : null"
          [attr.role]="focusable() ? 'button' : null"
          [attr.aria-label]="focusable() ? item.title : null"
          [attr.aria-pressed]="focusable() ? selection().includes(item.table.id) : null"
          (focus)="onFocus(item.table.id, 'table')"
          (pointerdown)="onElement($event, item.table.id, 'table')"
          (dragover)="onDragOver($event, item.table.id)"
          (dragleave)="dropOver.set(null)"
          (drop)="onDrop($event, item.table.id)"
        >
          @for (chair of item.chairs; track chair.index) {
            <rect
              class="chair"
              [attr.x]="-chairHalf"
              [attr.y]="-chairHalf"
              [attr.width]="chairSize"
              [attr.height]="chairSize"
              rx="0.08"
              [attr.transform]="
                'translate(' + chair.x + ' ' + chair.y + ') rotate(' + chair.rotation + ')'
              "
              vector-effect="non-scaling-stroke"
            />
          }
          @if (item.table.shape === 'round') {
            <circle
              class="top"
              [attr.cx]="item.table.x"
              [attr.cy]="item.table.y"
              [attr.r]="item.table.widthM / 2"
              vector-effect="non-scaling-stroke"
            />
          } @else {
            <rect
              class="top"
              [attr.x]="-item.table.widthM / 2"
              [attr.y]="-item.table.depthM / 2"
              [attr.width]="item.table.widthM"
              [attr.height]="item.table.depthM"
              rx="0.04"
              [attr.transform]="
                'translate(' +
                item.table.x +
                ' ' +
                item.table.y +
                ') rotate(' +
                item.table.rotation +
                ')'
              "
              vector-effect="non-scaling-stroke"
            />
          }
          <text [attr.x]="item.table.x" [attr.y]="item.note ? item.table.y - 0.1 : item.table.y">
            {{ item.table.label }}
          </text>
          @if (item.note) {
            <text class="note" [attr.x]="item.table.x" [attr.y]="item.table.y + 0.17">
              {{ item.note }}
            </text>
          }
          <title>{{ item.title }}</title>
        </g>
      }

      @for (shape of selectedShapes(); track shape.id) {
        @if (shape.round) {
          <circle
            class="selected"
            [attr.cx]="shape.x"
            [attr.cy]="shape.y"
            [attr.r]="shape.w / 2 + pad()"
            vector-effect="non-scaling-stroke"
          />
        } @else {
          <rect
            class="selected"
            [attr.x]="-shape.w / 2 - pad()"
            [attr.y]="-shape.d / 2 - pad()"
            [attr.width]="shape.w + 2 * pad()"
            [attr.height]="shape.d + 2 * pad()"
            [attr.transform]="
              'translate(' + shape.x + ' ' + shape.y + ') rotate(' + shape.rotation + ')'
            "
            vector-effect="non-scaling-stroke"
          />
        }
      }

      @for (line of lines(); track $index) {
        <line
          class="issue-line"
          [attr.x1]="line.from.x"
          [attr.y1]="line.from.y"
          [attr.x2]="line.to.x"
          [attr.y2]="line.to.y"
          vector-effect="non-scaling-stroke"
        />
        <text
          class="issue-label"
          [attr.x]="(line.from.x + line.to.x) / 2"
          [attr.y]="(line.from.y + line.to.y) / 2 - 0.06"
        >
          {{ line.label }}
        </text>
      }

      @if (handles(); as h) {
        @if (h.rotate; as r) {
          <circle
            class="handle rotate"
            [attr.cx]="r.x"
            [attr.cy]="r.y"
            [attr.r]="handleRadius()"
            vector-effect="non-scaling-stroke"
            (pointerdown)="onHandle($event, 'rotate')"
          >
            <title>Girar (R)</title>
          </circle>
        }
        <rect
          class="handle resize"
          [attr.x]="h.resize.x - handleRadius()"
          [attr.y]="h.resize.y - handleRadius()"
          [attr.width]="handleRadius() * 2"
          [attr.height]="handleRadius() * 2"
          vector-effect="non-scaling-stroke"
          (pointerdown)="onHandle($event, 'resize')"
        >
          <title>Cambiar el tamaño</title>
        </rect>
      }
    </svg>

    <div class="tools">
      <button
        type="button"
        class="btn sm icon"
        title="Acercar"
        aria-label="Acercar"
        (click)="zoom(zoomStep)"
      >
        <app-icon name="zoom-in" />
      </button>
      <button
        type="button"
        class="btn sm icon"
        title="Alejar"
        aria-label="Alejar"
        (click)="zoom(1 / zoomStep)"
      >
        <app-icon name="zoom-out" />
      </button>
      <button type="button" class="btn sm" title="Ver la sala entera" (click)="fit()">
        <app-icon name="maximize" />
        Ajustar
      </button>
    </div>

    <div class="ruler" aria-hidden="true">
      <span
        >{{ ruler().label
        }}<span class="wheel-hint">
          · {{ mode() === 'edit' ? 'rueda: zoom' : 'Ctrl + rueda: zoom' }}</span
        ></span
      >
      <span [style.width.px]="ruler().px"></span>
    </div>
  `,
})
export class PlanCanvas {
  readonly plan = input.required<PlanData>();
  readonly mode = input<'edit' | 'view'>('view');
  readonly selection = input<readonly string[]>([]);
  /** Clearance lines to draw (from the issues). */
  readonly lines = input<readonly CanvasLine[]>([]);
  readonly joinGapM = input(0.3);
  readonly states = input<Readonly<Record<string, TableState>>>({});
  /** A short text under each table's label (the party sitting there). */
  readonly notes = input<Readonly<Record<string, string>>>({});
  readonly ghosts = input<readonly CanvasGhost[]>([]);
  /** Accepts reservations dropped on its tables (the service screen). */
  readonly droppable = input(false);
  /** Changing it fits the view again (a different plan). */
  readonly fitKey = input<unknown>(null);
  readonly ariaLabel = input('Plano de la sala');
  /** Where the zoom buttons sit: the top-right corner, or the bottom-right one. */
  readonly toolsAt = input<'top' | 'bottom'>('top');

  readonly picked = output<{ id: string; kind: ElementKind; additive: boolean; ids: string[] }>();
  readonly backgroundPressed = output<PlanPoint>();
  readonly gesture = output<CanvasGesture>();
  readonly tableDrop = output<{ tableId: string; data: string }>();

  protected readonly zoomStep = ZOOM_STEP;
  protected readonly chairSize = CHAIR_SIZE_M;
  protected readonly chairHalf = CHAIR_SIZE_M / 2;
  /** The parquet in metres; a joint is 8 mm wide. */
  protected readonly plank = { length: PLANK_LENGTH_M, width: PLANK_WIDTH_M, joint: 0.008 };

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly svg = viewChild.required<ElementRef<SVGSVGElement>>('svg');
  private readonly size = signal({ width: 0, height: 0 });
  private readonly view = signal<PlanView>({ x: 0, y: 0, scale: 40 });
  /** The view a pan started from: the plan stays drawn there and only its layer moves. */
  private readonly drawn = signal<PlanView | null>(null);
  protected readonly panning = signal(false);
  protected readonly dropOver = signal<string | null>(null);
  private spaceHeld = false;
  private fitted: unknown = Symbol('none');
  /** The view of the last fit: while it is the one on screen, a change of size fits the room again. */
  private fittedView: PlanView | null = null;

  protected readonly box = computed(() => {
    const size = this.size();
    return size.width > 0
      ? viewBox(this.drawn() ?? this.view(), size)
      : `0 0 ${this.plan().widthM} ${this.plan().depthM}`;
  });
  protected readonly shift = computed(() => {
    const from = this.drawn();
    const { x, y, scale } = this.view();
    return from && `${(from.x - x) * scale}px ${(from.y - y) * scale}px`;
  });

  protected readonly ruler = computed(() => {
    const { metres, px } = rulerLength(this.view().scale);
    return { px, label: `${String(metres).replace('.', ',')} m` };
  });

  /** The planks' joints are drawn only when they are far enough apart on screen. */
  protected readonly jointed = computed(() => this.view().scale >= FLOOR_JOINTS_MIN_SCALE);
  /** In the editor every element is a focusable button: Tab walks the plan. */
  protected readonly focusable = computed(() => this.mode() === 'edit');

  /** A few pixels in metres at the current zoom: the selection outline's gap and the handles. */
  protected readonly pad = computed(() => 4 / this.view().scale);
  protected readonly handleRadius = computed(() => 6 / this.view().scale);

  /** The chairs that stand at each table: worked out with the plan, not with the time of the day. */
  private readonly chairs = computed(() => {
    const { blocked } = planModel(this.plan(), { joinGapM: this.joinGapM() });
    return this.plan().tables.map((table, index) =>
      chairPositions(table).filter((chair) => !blocked[index]?.has(chair.index)),
    );
  });

  protected readonly tables = computed(() => {
    const chairs = this.chairs();
    const states = this.states();
    const notes = this.notes();
    const moved = new Set(this.ghosts().map((g) => g.tableId));
    return this.plan().tables.map((table, index) => {
      const note = notes[table.id] ?? '';
      return {
        table,
        chairs: chairs[index]!,
        state: states[table.id] ?? 'free',
        moved: moved.has(table.id),
        note: note && fitNote(note, table),
        title: `Mesa ${table.label} · ${table.seats} sillas${note ? ` · ${note}` : ''}`,
      };
    });
  });

  protected readonly ghostShapes = computed(() => {
    const byId = new Map(this.plan().tables.map((t) => [t.id, t]));
    return this.ghosts().flatMap((g) => {
      const t = byId.get(g.tableId);
      if (!t) return [];
      return [
        {
          id: g.tableId,
          x: g.x,
          y: g.y,
          rotation: g.rotation,
          w: t.widthM,
          d: t.depthM,
          round: t.shape === 'round',
        },
      ];
    });
  });

  protected readonly selectedShapes = computed(() => {
    const plan = this.plan();
    return this.selection().flatMap((id) => {
      const t = plan.tables.find((x) => x.id === id);
      if (t)
        return [
          {
            id,
            x: t.x,
            y: t.y,
            rotation: t.rotation,
            w: t.widthM,
            d: t.depthM,
            round: t.shape === 'round',
          },
        ];
      const o = plan.obstacles.find((x) => x.id === id);
      const z = plan.zones.find((x) => x.id === id);
      const r = o?.rect ?? z?.rect;
      if (!r) return [];
      return [
        {
          id,
          x: r.x + r.w / 2,
          y: r.y + r.h / 2,
          rotation: o?.rotation ?? 0,
          w: r.w,
          d: r.h,
          round: false,
        },
      ];
    });
  });

  protected readonly handles = computed(() => {
    const selection = this.selection();
    if (this.mode() !== 'edit' || selection.length !== 1) return null;
    return handlePositions(this.plan(), selection[0]!, 18 / this.view().scale);
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.measure();
      // Not in the template: there every notch would check the screen, also the ones left to the page.
      this.svg().nativeElement.addEventListener('wheel', (e) => this.onWheel(e), {
        passive: false,
      });
      if (typeof ResizeObserver !== 'function') return;
      const observer = new ResizeObserver(() => this.measure());
      observer.observe(this.host);
      destroyRef.onDestroy(() => observer.disconnect());
    });
    // Fit the room when it is first shown and whenever the page asks (another plan).
    effect(() => {
      const key = this.fitKey();
      const size = this.size();
      if (size.width === 0) return;
      if (key === this.fitted) return;
      this.fitted = key;
      untracked(() => this.fit());
    });
  }

  private measure(): void {
    const rect = this.host.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    const old = this.size();
    if (width === old.width && height === old.height) return;
    const untouched = this.view() === this.fittedView;
    // Keep the centre of what was on screen when the canvas changes size.
    if (!untouched && old.width > 0 && width > 0) {
      const v = this.view();
      this.view.set({
        ...v,
        x: v.x + (old.width - width) / 2 / v.scale,
        y: v.y + (old.height - height) / 2 / v.scale,
      });
    }
    this.size.set({ width, height });
    if (untouched) this.fit();
  }

  /** Shows the whole room, clear of what floats over the canvas. */
  fit(): void {
    const size = this.size();
    if (size.width === 0) return;
    this.fittedView = fitView(
      this.plan(),
      size,
      this.mode() === 'edit' ? EDIT_INSETS : VIEW_INSETS,
    );
    this.view.set(this.fittedView);
  }

  /** Zooms round the centre of the canvas. */
  zoom(factor: number): void {
    const { width, height } = this.size();
    this.view.update((v) => zoomAt(v, factor, { x: width / 2, y: height / 2 }));
  }

  /** The view now, for tests and the page (read in a `computed`, it follows pans and zooms). */
  currentView(): PlanView {
    return this.view();
  }

  /** The canvas size in pixels (0 until it is measured). */
  currentSize(): { width: number; height: number } {
    return this.size();
  }

  /** Puts the keyboard focus on an element of the plan (after closing its popover). */
  focusElement(id: string): void {
    const elements = this.host.querySelectorAll<SVGElement>('[data-el]');
    [...elements].find((el) => el.getAttribute('data-el') === id)?.focus();
  }

  /** The centre of what is on screen, in metres: where a new element appears. */
  visibleCenter(): PlanPoint {
    const { width, height } = this.size();
    const point = screenToPlan(this.view(), { x: width / 2, y: height / 2 });
    const plan = this.plan();
    return {
      x: Math.min(plan.widthM, Math.max(0, point.x)),
      y: Math.min(plan.depthM, Math.max(0, point.y)),
    };
  }

  /** A pointer position as a room point; a drag measures the canvas once and passes its `rect`. */
  private toPlan(
    event: { clientX: number; clientY: number },
    rect = this.host.getBoundingClientRect(),
  ): PlanPoint {
    return screenToPlan(this.view(), { x: event.clientX - rect.left, y: event.clientY - rect.top });
  }

  protected obstacleTitle(kind: ObstacleKind): string {
    return kind === 'other' ? 'Obstáculo' : OBSTACLE_LABELS[kind];
  }

  protected onSpace(event: Event, down: boolean): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable="true"], button')) return;
    if (down && !this.host.matches(':hover')) return;
    if (down) event.preventDefault();
    this.spaceHeld = down;
    this.panning.set(down);
  }

  private onWheel(event: WheelEvent): void {
    // Read mode leaves a plain wheel to the page; Ctrl+wheel (and a trackpad pinch) zooms.
    if (this.mode() === 'view' && !event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    if (this.drawn()) return;
    const rect = this.host.getBoundingClientRect();
    const factor = event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
    this.view.update((v) =>
      zoomAt(v, factor, { x: event.clientX - rect.left, y: event.clientY - rect.top }),
    );
  }

  /** A press on the empty room: pans (view mode, space or middle button) or clears the selection. */
  protected onBackground(event: PointerEvent): void {
    if (event.defaultPrevented) return;
    if (this.mode() === 'view' || this.spaceHeld || event.button === 1) {
      event.preventDefault();
      this.startPan(event);
      return;
    }
    if (event.button !== 0) return;
    this.backgroundPressed.emit(this.toPlan(event));
  }

  private startPan(event: PointerEvent): void {
    const from = this.view();
    this.drawn.set(from);
    this.panning.set(true);
    trackPointerDrag({
      move: (e) => this.view.set(panBy(from, e.clientX - event.clientX, e.clientY - event.clientY)),
      end: () => {
        this.drawn.set(null);
        this.panning.set(this.spaceHeld);
      },
    });
  }

  /** Tab onto an element selects it (unless it is already part of the selection). */
  protected onFocus(id: string, kind: ElementKind): void {
    if (this.mode() !== 'edit' || this.selection().includes(id)) return;
    this.picked.emit({ id, kind, additive: false, ids: [id] });
  }

  /** A press on an element: selects it and, in edit mode, starts dragging what is selected. */
  protected onElement(event: PointerEvent, id: string, kind: ElementKind): void {
    if (this.spaceHeld || event.button === 1) return; // the background pans
    event.preventDefault();
    if (event.button !== 0) return;
    const selection = this.selection();
    const additive = event.shiftKey;
    const ids =
      !additive && selection.includes(id)
        ? [...selection]
        : toggleSelection(selection, id, additive);
    this.picked.emit({ id, kind, additive, ids });
    if (this.mode() === 'view') {
      // Read mode: a full room has little empty floor, so a drag from a table pans too.
      this.startPan(event);
      return;
    }
    if (!ids.includes(id)) return;
    this.track(event, 'move', ids);
  }

  protected onHandle(event: PointerEvent, kind: 'rotate' | 'resize'): void {
    event.preventDefault();
    event.stopPropagation();
    this.track(event, kind, [...this.selection()], 0);
  }

  /** Follows a drag, emitting gestures once it passes the click threshold. */
  private track(
    event: PointerEvent,
    kind: CanvasGesture['kind'],
    ids: string[],
    threshold = DRAG_THRESHOLD,
  ): void {
    const rect = this.host.getBoundingClientRect();
    const start = this.toPlan(event, rect);
    const startX = event.clientX;
    const startY = event.clientY;
    let started = threshold === 0;
    let last: CanvasGesture | null = null;
    const emit = (e: PointerEvent, phase: CanvasGesture['phase']) => {
      const point = this.toPlan(e, rect);
      last = {
        kind,
        phase,
        ids,
        dx: point.x - start.x,
        dy: point.y - start.y,
        point,
        free: e.altKey,
      };
      this.gesture.emit(last);
    };
    trackPointerDrag({
      move: (e) => {
        if (!started && Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) < threshold)
          return;
        started = true;
        emit(e, 'move');
      },
      end: (commit) => {
        if (!started || !last) return;
        this.gesture.emit({ ...last, phase: commit ? 'end' : 'cancel' });
      },
    });
  }

  protected onDragOver(event: DragEvent, tableId: string): void {
    if (!this.droppable()) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    this.dropOver.set(tableId);
  }

  protected onDrop(event: DragEvent, tableId: string): void {
    if (!this.droppable()) return;
    event.preventDefault();
    this.dropOver.set(null);
    const data = event.dataTransfer?.getData('text/plain') ?? '';
    if (data) this.tableDrop.emit({ tableId, data });
  }
}
