import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  Injector,
  TemplateRef,
  afterNextRender,
  booleanAttribute,
  computed,
  contentChild,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
  type OnDestroy,
} from '@angular/core';
import { Icon } from '../icon';
import { DRAG_THRESHOLD, trackPointerDrag } from '../pointer-drag';
import { prefersReducedMotion } from '../viewport';
import { injectGridColumns } from './grid-columns';
import {
  cellNear,
  cellOrigin,
  gridMetrics,
  moveTile,
  packTiles,
  resizeTile,
  sameTiles,
  shiftTile,
  sizeAfterDrag,
  sizeLabel,
  type GridMetrics,
  type GridTile,
  type MaxSpan,
  type Placed,
  type TileSize,
} from './tile-layout';

/** How long the tiles take to glide to their new place, and how. */
const GLIDE_MS = 320;
const GLIDE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
/** Name of the glide animations, to tell them from any other. */
const GLIDE = 'tile-glide';

/** A gesture in progress: a tile being moved or resized. */
interface Gesture<T extends GridTile> {
  kind: 'move' | 'resize';
  id: string;
  /** The arrangement when it started: what Escape goes back to. */
  from: T[];
  size: TileSize;
  /** The grid when it started; its measures do not change while a tile is held. */
  metrics: GridMetrics;
  /** Corner of the grid in the window; it moves when the page scrolls. */
  left: number;
  top: number;
  /** Pointer at the start, from the corner of the grid. */
  startX: number;
  startY: number;
  /** Pointer at the start, from the corner of the tile. */
  grabX: number;
  grabY: number;
  moved: boolean;
  /** What the pointer last asked for (a cell or a size): the arrangement is only worked out again when it changes. */
  asked: string;
  stop: () => void;
}

/**
 * Tiles the user arranges: a grid of two to four columns (one on a phone) and equal rows where each
 * tile takes some cells per axis. While `editing`, a tile is dragged to another place, resized from
 * its corner or, if they are `removable`, taken off with its cross; the rest flow into the room there
 * is (see `tile-layout.ts`) and glide to their new place. With the keyboard, the arrows change the
 * order of the focused tile, Shift + arrows its size and Supr takes it off. What a tile shows is the
 * host's: it is drawn with the template projected into the grid, which receives the tile.
 * With the class `content-rows`, on a phone each tile is as tall as what it holds.
 */
@Component({
  selector: 'app-tile-grid',
  imports: [NgTemplateOutlet, Icon],
  styleUrl: './tile-grid.scss',
  template: `
    <ul
      #grid
      class="grid"
      [attr.aria-label]="label()"
      [class.editing]="editing()"
      [class.dragging]="lifted() !== null"
      [style.--cols]="columns()"
      [style.--tile-row.px]="rowHeight()"
    >
      @if (slot(); as at) {
        <li
          class="slot"
          aria-hidden="true"
          [style.grid-column]="at.column"
          [style.grid-row]="at.row"
        ></li>
      }
      @for (cell of cells(); track cell.tile.id) {
        <li
          class="cell"
          [attr.data-tile]="cell.tile.id"
          [style.grid-column]="cell.column"
          [style.--row]="cell.row"
          [style.--order]="cell.order"
          [style.transform]="lifted() === cell.tile.id ? liftTransform() : null"
          [class.lifted]="lifted() === cell.tile.id"
          [class.landing]="landing() === cell.tile.id"
          [class.sizing]="sizing() === cell.tile.id"
          [attr.tabindex]="editing() ? 0 : null"
          [attr.aria-label]="editing() ? cell.help : null"
          (pointerdown)="onPress($event, cell.tile, 'move')"
          (keydown)="onKey($event, cell.tile)"
        >
          <div class="content">
            <ng-container *ngTemplateOutlet="content(); context: { $implicit: cell.tile }" />
          </div>
          @if (editing()) {
            @if (removable()) {
              <button
                type="button"
                class="btn icon sm remove"
                [attr.aria-label]="'Quitar ' + cell.name"
                (pointerdown)="$event.stopPropagation()"
                (click)="remove(cell.tile)"
              >
                <app-icon name="x" />
              </button>
            }
            <span class="size" aria-hidden="true">{{ cell.size }}</span>
            <span
              class="resize"
              aria-hidden="true"
              (pointerdown)="onPress($event, cell.tile, 'resize')"
            ></span>
          }
        </li>
      }
    </ul>
    <span class="sr-only" aria-live="polite">{{ announcement() }}</span>
  `,
})
export class TileGrid<T extends GridTile> implements OnDestroy {
  /** What the grid holds, for the screen reader. */
  readonly label = input.required<string>();
  /** The arrangement: every tile to show, in order, with its size. */
  readonly tiles = input.required<readonly T[]>();
  /** The name of each tile, by its id. */
  readonly names = input.required<Readonly<Record<string, string>>>();
  /** The most cells a tile takes on each axis. */
  readonly max = input.required<MaxSpan>();
  /** Height of a row, in px. */
  readonly rowHeight = input.required<number>();
  /** Tiles can be moved and resized; their links do nothing meanwhile. */
  readonly editing = input(false);
  /** While editing, tiles can be taken off too. */
  readonly removable = input(false, { transform: booleanAttribute });
  /** The user arranged the tiles: the new arrangement, whole. */
  readonly tilesChange = output<T[]>();

  protected readonly content = contentChild.required(TemplateRef);

  private readonly injector = inject(Injector);
  private readonly grid = viewChild.required<ElementRef<HTMLElement>>('grid');

  protected readonly columns = injectGridColumns(this.grid);

  /** The arrangement on screen: the saved one, or the one a gesture is trying out. */
  private readonly working = linkedSignal<T[]>(() => [...this.tiles()]);
  private readonly placed = computed(() => packTiles(this.working(), this.columns()));

  /** Each tile with what the template shows of it; worked out once per arrangement, not per frame of a drag. */
  protected readonly cells = computed(() =>
    this.placed().map((tile) => {
      const size = sizeLabel(tile);
      const name = this.names()[tile.id]!;
      return {
        tile,
        size,
        name,
        column: `${tile.col + 1} / span ${tile.w}`,
        row: `${tile.row + 1} / span ${tile.h}`,
        // From the top left corner on: what a screen may bring its tiles in by.
        order: tile.row + tile.col,
        help: `${name}, tamaño ${size}. Flechas para cambiar el orden, Mayúsculas y flechas para cambiar el tamaño${this.removable() ? ', Suprimir para quitarlo' : ''}.`,
      };
    }),
  );

  /** The tile following the pointer, and where its corner is (from the corner of the grid). */
  protected readonly lifted = signal<string | null>(null);
  private readonly liftAt = signal({ x: 0, y: 0 });
  /** The tile that has just been dropped: it stays above the rest while it settles. */
  protected readonly landing = signal<string | null>(null);
  protected readonly sizing = signal<string | null>(null);
  private readonly metrics = signal<GridMetrics | null>(null);
  protected readonly announcement = signal('');

  /** The gap the lifted tile will drop into. */
  protected readonly slot = computed(() => {
    const id = this.lifted();
    return this.cells().find((cell) => cell.tile.id === id) ?? null;
  });

  /** The lifted tile stays in its gap of the grid and is carried to the pointer from there. */
  protected readonly liftTransform = computed(() => {
    const cell = this.slot();
    const metrics = this.metrics();
    if (!cell || !metrics) return null;
    const origin = cellOrigin(cell.tile, metrics);
    const at = this.liftAt();
    return `translate3d(${at.x - origin.x}px, ${at.y - origin.y}px, 0)`;
  });

  private gesture: Gesture<T> | null = null;
  private lastPointer: { clientX: number; clientY: number } | null = null;
  private landingTimer: ReturnType<typeof setTimeout> | undefined;

  ngOnDestroy(): void {
    this.gesture?.stop();
    clearTimeout(this.landingTimer);
  }

  // ---------- Pointer ----------

  protected onPress(event: PointerEvent, tile: Placed<T>, kind: Gesture<T>['kind']): void {
    if (!this.editing() || event.button !== 0 || !event.isPrimary) return;
    // The corner belongs to the tile: its press must not start a move too.
    event.stopPropagation();
    this.gesture?.stop();
    const el = this.grid().nativeElement;
    const grid = el.getBoundingClientRect();
    const cell = (event.currentTarget as HTMLElement).closest('.cell')!.getBoundingClientRect();
    this.lastPointer = event;
    this.gesture = {
      kind,
      id: tile.id,
      from: this.working(),
      size: { w: tile.w, h: tile.h },
      metrics: gridMetrics(
        grid.width,
        this.columns(),
        parseFloat(getComputedStyle(el).columnGap) || 0,
        this.rowHeight(),
      ),
      left: grid.left,
      top: grid.top,
      startX: event.clientX - grid.left,
      startY: event.clientY - grid.top,
      grabX: event.clientX - cell.left,
      grabY: event.clientY - cell.top,
      moved: false,
      asked: '',
      stop: trackPointerDrag({
        move: (e) => {
          this.lastPointer = e;
          this.advance();
        },
        // The page scrolled under the pointer: the grid is somewhere else in the window.
        reflow: () => {
          const box = el.getBoundingClientRect();
          if (this.gesture) Object.assign(this.gesture, { left: box.left, top: box.top });
          this.advance();
        },
        end: (commit) => this.finish(commit),
      }),
    };
  }

  private advance(): void {
    const gesture = this.gesture;
    const pointer = this.lastPointer;
    if (!gesture || !pointer) return;
    const { metrics } = gesture;
    const x = pointer.clientX - gesture.left;
    const y = pointer.clientY - gesture.top;
    const dx = x - gesture.startX;
    const dy = y - gesture.startY;
    if (!gesture.moved && Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD) return;
    if (!gesture.moved) {
      gesture.moved = true;
      this.metrics.set(metrics);
    }

    if (gesture.kind === 'resize') {
      this.sizing.set(gesture.id);
      const size = sizeAfterDrag(gesture.size, dx, dy, metrics, this.max());
      if (this.asks(gesture, `${size.w}x${size.h}`)) {
        this.rearrange(resizeTile(this.working(), gesture.id, size, this.max()));
      }
      return;
    }

    const corner = { x: x - gesture.grabX, y: y - gesture.grabY };
    this.liftAt.set(corner);
    this.lifted.set(gesture.id);
    const target = cellNear(corner, gesture.size.w, metrics);
    if (this.asks(gesture, `${target.col},${target.row}`)) {
      this.rearrange(moveTile(this.working(), gesture.id, target, metrics.columns));
    }
  }

  /** True when the pointer asks for something new; most moves stay inside the same cell. */
  private asks(gesture: Gesture<T>, what: string): boolean {
    if (gesture.asked === what) return false;
    gesture.asked = what;
    return true;
  }

  private finish(commit: boolean): void {
    const gesture = this.gesture;
    this.gesture = null;
    this.lastPointer = null;
    if (!gesture?.moved) return;
    // The dropped tile glides from where the pointer left it to its gap, like the rest.
    const before = this.measureCells();
    if (!commit) this.working.set(gesture.from);
    this.lifted.set(null);
    this.sizing.set(null);
    clearTimeout(this.landingTimer);
    this.landing.set(gesture.id);
    this.landingTimer = setTimeout(() => this.landing.set(null), GLIDE_MS);
    this.glideFrom(before);
    if (commit && !sameTiles(this.working(), gesture.from)) this.save(gesture.id);
  }

  // ---------- Keyboard ----------

  protected onKey(event: KeyboardEvent, tile: Placed<T>): void {
    if (!this.editing() || event.target !== event.currentTarget) return;
    if (event.key === 'Delete' && this.removable()) {
      event.preventDefault();
      this.remove(tile);
      return;
    }
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const step = arrows[event.key];
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const [dx, dy] = step;
    // The size as it is now, not as it was last drawn: keys can come faster than renders.
    const now = this.working().find((t) => t.id === tile.id) ?? tile;
    const next = event.shiftKey
      ? resizeTile(this.working(), tile.id, { w: now.w + dx, h: now.h + dy }, this.max())
      : shiftTile(this.working(), tile.id, dx + dy < 0 ? -1 : 1);
    if (sameTiles(next, this.working())) return;
    this.rearrange(next);
    this.save(tile.id);
    // The tile changes place in the document: it keeps the focus.
    afterNextRender(
      () =>
        this.cellElements()
          .find((el) => el.dataset['tile'] === tile.id)
          ?.focus(),
      { injector: this.injector },
    );
  }

  protected remove(tile: T): void {
    const name = this.names()[tile.id];
    this.rearrange(this.working().filter((t) => t.id !== tile.id));
    this.announcement.set(`${name}: quitado`);
    this.tilesChange.emit(this.working());
  }

  // ---------- Arrangement and its animation ----------

  private save(id: string): void {
    const tiles = this.working();
    const index = tiles.findIndex((tile) => tile.id === id);
    const cell = this.cells().find((c) => c.tile.id === id);
    if (cell) {
      this.announcement.set(
        `${cell.name}: posición ${index + 1} de ${tiles.length}, tamaño ${cell.size}`,
      );
    }
    this.tilesChange.emit(tiles);
  }

  private cellElements(): HTMLElement[] {
    return Array.from(this.grid().nativeElement.querySelectorAll<HTMLElement>('.cell'));
  }

  /**
   * Where each tile is on screen right now, a glide in flight included; `null` when nothing is
   * going to glide (reduced motion), so nothing is measured for it.
   */
  private measureCells(): Map<string, DOMRect> | null {
    if (prefersReducedMotion()) return null;
    return new Map(
      this.cellElements().map((el) => [el.dataset['tile']!, el.getBoundingClientRect()]),
    );
  }

  /** Shows another arrangement; every tile glides from where it was. */
  private rearrange(next: T[]): void {
    if (sameTiles(next, this.working())) return;
    const before = this.measureCells();
    this.working.set(next);
    this.glideFrom(before);
  }

  /**
   * Once the new arrangement is drawn, each tile that changed place starts where it was and
   * glides to where it is (the lifted one follows the pointer instead). Everything is read before
   * anything is animated, so the browser lays the grid out once.
   */
  private glideFrom(before: Map<string, DOMRect> | null): void {
    if (!before) return;
    afterNextRender(
      () => {
        const lifted = this.lifted();
        const moving = this.cellElements().filter(
          (el) => typeof el.animate === 'function' && el.dataset['tile'] !== lifted,
        );
        for (const el of moving) {
          for (const running of el.getAnimations()) if (running.id === GLIDE) running.cancel();
        }
        const now = moving.map((el) => el.getBoundingClientRect());
        moving.forEach((el, index) => {
          const from = before.get(el.dataset['tile']!);
          const to = now[index]!;
          if (!from) return;
          const dx = from.left - to.left;
          const dy = from.top - to.top;
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
            el.animate([{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: 'none' }], {
              duration: GLIDE_MS,
              easing: GLIDE_EASING,
              id: GLIDE,
            });
          }
        });
      },
      { injector: this.injector },
    );
  }
}
