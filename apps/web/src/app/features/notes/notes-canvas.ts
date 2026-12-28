import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  CARD_ESTIMATED_HEIGHT,
  NOTE_CARD_WIDTH,
  NOTE_EDGE,
  arrangeInGrid,
  boundingBox,
  freeMover,
  nextFreePosition,
  readingOrder,
  settle,
  stackEndY,
  stackY,
  widthLimit,
  type NoteCard,
  type NoteGroup,
  type Placeable,
  type Placement,
  type Point,
  type Rect,
} from '@rayrecords/shared';
import { DRAG_THRESHOLD, trackPointerDrag } from '../../core/ui/pointer-drag';
import { arrowMove, contains, idsTouchedBy, rectBetween } from './note-board.logic';
import { NoteBoardStore } from './note-board.store';
import { NoteCardComponent } from './note-card';
import { stackMoves, type PlacedCard } from './note-drag';
import { NoteGroupComponent } from './note-group';
import { NotesHints } from './notes-hints';

/** The narrowest a group gets (the least the server takes). */
const MIN_GROUP = 160;
/** Header and padding of a group, and the space between its notes (see `NoteGroupComponent`). */
const GROUP_PAD = 8;
const GROUP_HEAD = 48;
/** Canvas left beyond the farthest and the lowest item, so there is room to scroll past them. */
const SPARE = 24;

export type NewNotePlace = Point & { groupId?: string };

/** What a press that became a drag does, from the first move to the release. */
interface Gesture {
  /** How far the pointer is from where it was pressed, and where it is on the canvas. */
  move(delta: Point, pointer: Point): void;
  end(commit: boolean): void;
}

function sameRects(a: ReadonlyMap<string, Rect>, b: ReadonlyMap<string, Rect>): boolean {
  if (a.size !== b.size) return false;
  for (const [id, r] of a) {
    const o = b.get(id);
    if (!o || o.x !== r.x || o.y !== r.y || o.w !== r.w || o.h !== r.h) return false;
  }
  return true;
}

const isAdditive = (event: MouseEvent) => event.shiftKey || event.ctrlKey || event.metaKey;

/** The press is on the group itself (its padding, the space between its notes), not on a note. */
const isGroupGap = (event: Event) =>
  event.target === event.currentTarget || (event.target as HTMLElement).matches('.stack, .none');

/**
 * The canvas: groups and loose notes, each in its own place. Nothing is ever on top of anything:
 * `layout` settles what is stored with the sizes things really have, and what is dragged goes to
 * the free place nearest to the pointer. A press with no movement opens the note.
 *
 * While something is dragged only its element moves, by its style: no signal changes and nothing
 * is measured until it is dropped (or it gets over another group).
 */
@Component({
  selector: 'app-notes-canvas',
  imports: [NoteCardComponent, NoteGroupComponent, NotesHints],
  host: { '(document:keydown)': 'onKeydown($event)' },
  styleUrl: './notes-canvas.scss',
  template: `
    <div
      #board
      class="board"
      role="application"
      aria-label="Lienzo de notas"
      [class.active]="held().size > 0"
      [style.--board-bottom.px]="extent().h"
      [style.--board-right.px]="extent().w"
      (pointerdown)="startMarquee($event)"
      (dblclick)="createAt($event)"
    >
      @if (store.empty()) {
        <p class="empty board-empty">
          Un folio en blanco.<br />Haz doble clic para crear la primera nota.
        </p>
      }

      @for (plate of plates(); track $index) {
        <div
          class="plate"
          [style.left.px]="plate.x"
          [style.top.px]="plate.y"
          [style.width.px]="plate.w"
          [style.height.px]="plate.h"
        ></div>
      }

      @for (group of store.groups(); track group.id) {
        <app-note-group
          [group]="group"
          [at]="layout().get(group.id)!"
          [empty]="store.cardsIn(group.id).length === 0"
          [fresh]="freshGroup() === group.id"
          [target]="over() === group.id"
          [held]="held().has(group.id)"
          [locked]="locked()"
          (pointerdown)="onGroupPress($event)"
          (dblclick)="createIn($event, group)"
          (headerPressed)="press($event, group.id, 'group')"
          (sidePressed)="press($event, group.id, 'side')"
          (dissolved)="dissolve(group)"
          (removed)="groupRemoved.emit(group)"
        >
          @for (card of store.cardsIn(group.id); track card.id) {
            <app-note-card
              [card]="card"
              [selected]="selected().has(card.id)"
              [held]="held().has(card.id)"
              (pointerdown)="press($event, card.id, 'card')"
              (dblclick)="$event.stopPropagation()"
              (keyup)="reach($event, card)"
            />
          }
        </app-note-group>
      }

      @for (card of store.looseCards(); track card.id) {
        <app-note-card
          [card]="card"
          [at]="layout().get(card.id)"
          [selected]="selected().has(card.id)"
          [held]="held().has(card.id)"
          (pointerdown)="press($event, card.id, 'card')"
          (dblclick)="$event.stopPropagation()"
          (keyup)="reach($event, card)"
        />
      }

      <div #marquee class="marquee" hidden></div>
    </div>

    <app-notes-hints
      [selectedCount]="chosen().length"
      [allDone]="allDone()"
      [locked]="locked()"
      (grouped)="groupSelection()"
      (toggled)="toggleDone()"
      (removed)="removeSelection()"
    />
  `,
})
export class NotesCanvas {
  protected readonly store = inject(NoteBoardStore);
  private readonly injector = inject(Injector);
  private readonly board = viewChild.required<ElementRef<HTMLElement>>('board');
  private readonly marquee = viewChild.required<ElementRef<HTMLElement>>('marquee');

  /** Notes and groups cannot be moved nor resized. */
  readonly locked = input(false);
  /** Something is open over the canvas: its shortcuts wait. */
  readonly paused = input(false);

  /** A note was pressed. */
  readonly opened = output<NoteCard>();
  /** A new note was asked for, at a place or wherever it fits. */
  readonly created = output<NewNotePlace>();
  /** Something was dragged with the layout locked. */
  readonly refused = output<void>();
  readonly groupRemoved = output<NoteGroup>();

  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  /** What is in the hand, the places it left, and the group it would drop into. */
  protected readonly held = signal<ReadonlySet<string>>(new Set());
  protected readonly plates = signal<readonly Rect[]>([]);
  protected readonly over = signal<string | null>(null);
  protected readonly freshGroup = signal<string | null>(null);

  /** Sizes as drawn (a grouped note with its place inside its group); empty until the first paint. */
  private readonly sizes = signal<ReadonlyMap<string, Rect>>(new Map(), { equal: sameRects });
  private stopGesture: (() => void) | null = null;

  /** Where each loose note and each group is. Overlaps are settled here and saved with the next move. */
  protected readonly layout = computed(() => {
    const sizes = this.sizes();
    return settle([
      ...this.store.groups().map(({ id, x, y, w, h }) => ({
        id,
        x,
        y,
        w,
        h: sizes.get(id)?.h ?? h,
      })),
      ...this.store.looseCards().map(({ id, x, y, w }) => ({
        id,
        x,
        y,
        w,
        h: sizes.get(id)?.h ?? CARD_ESTIMATED_HEIGHT,
      })),
    ]);
  });

  /** How far the canvas scrolls: the farthest item plus a margin. */
  protected readonly extent = computed(() => {
    const box = boundingBox([...this.layout().values()]);
    return box ? { w: box.x + box.w + SPARE, h: box.y + box.h + SPARE } : { w: 0, h: 0 };
  });

  /** The selected notes that are still on the canvas. */
  protected readonly chosen = computed(() => {
    const ids = this.selected();
    return this.store.visibleCards().filter((card) => ids.has(card.id));
  });
  protected readonly allDone = computed(() => this.chosen().every((card) => card.doneAt));

  constructor() {
    // Sizes change with the notes, the groups and the names of the lists; read once, after drawing.
    afterRenderEffect(() => {
      this.store.visibleCards();
      this.store.groups();
      this.store.lists();
      untracked(() => this.measure());
    });
    // The web font arrives later and changes how the text wraps.
    void document.fonts?.ready.then(() => this.measure());
    inject(DestroyRef).onDestroy(() => this.stopGesture?.());
  }

  private get boardEl(): HTMLElement {
    return this.board().nativeElement;
  }

  private element(id: string): HTMLElement | null {
    return this.boardEl.querySelector(`[data-note-id="${id}"]`);
  }

  private measure(): void {
    const sizes = new Map<string, Rect>();
    for (const el of this.boardEl.querySelectorAll<HTMLElement>('[data-note-id]')) {
      const { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h } = el;
      // The place of a loose item is known; keeping it out avoids measuring again for a move.
      const inGroup = el.classList.contains('stacked');
      sizes.set(el.dataset['noteId']!, { x: inGroup ? x : 0, y: inGroup ? y : 0, w, h });
    }
    this.sizes.set(sizes);
  }

  /** Where a note or a group is on the canvas. */
  private rectOf(id: string, groupId: string | null = null): Rect {
    const at = this.layout().get(id);
    if (at) return at;
    const slot = this.sizes().get(id) ?? { x: 0, y: 0, w: 0, h: 0 };
    const group = groupId === null ? undefined : this.layout().get(groupId);
    return group ? { ...slot, x: group.x + slot.x, y: group.y + slot.y } : slot;
  }

  private placed(cards: readonly NoteCard[]): PlacedCard[] {
    return cards.map((card) => ({ card, rect: this.rectOf(card.id, card.groupId) }));
  }

  /** Everything on the canvas but `ids`. */
  private others(ids: ReadonlySet<string>): Placeable[] {
    return [...this.layout()].flatMap(([id, rect]) => (ids.has(id) ? [] : [{ id, ...rect }]));
  }

  /** The part of the canvas things can be moved in: what is seen, or as far as they already are. */
  private area(rects: readonly Rect[]): { w: number; h: number } {
    const el = this.boardEl;
    const box = boundingBox(rects)!;
    return {
      w: Math.max(el.scrollLeft + el.clientWidth, box.x + box.w + NOTE_EDGE),
      h: Math.max(el.scrollTop + el.clientHeight, box.y + box.h + NOTE_EDGE),
    };
  }

  /** Saves where things were left, with everything the drawing had settled. */
  private save(moved: readonly Placeable[]): void {
    const all = [...this.others(new Set(moved.map((item) => item.id))), ...moved];
    this.store.place([...settle(all)].map(([id, { x, y }]): Placement => ({ id, x, y })));
  }

  // ---------- Used by the page ----------

  /** «Ordenar»: a clean grid in reading order. It also works with the layout locked. */
  arrange(): void {
    const grid = arrangeInGrid(this.others(new Set()), this.boardEl.clientWidth);
    if (this.store.place(grid, 'Notas ordenadas')) this.boardEl.scrollLeft = 0;
  }

  /** First free place for a new note at the real width of the canvas. */
  freeSpot(): Point {
    return nextFreePosition([...this.layout().values()], undefined, this.boardEl.clientWidth);
  }

  // ---------- Create, group, finish, delete ----------

  protected createAt(event: MouseEvent): void {
    if (event.target !== event.currentTarget) return;
    const origin = this.origin();
    const wanted = { x: event.clientX - origin.x, y: event.clientY - origin.y };
    const note = { ...wanted, w: NOTE_CARD_WIDTH, h: CARD_ESTIMATED_HEIGHT };
    const move = freeMover([note], [...this.layout().values()], this.area([note]));
    const { x, y } = move({ x: 0, y: 0 });
    this.created.emit({ x: Math.round(wanted.x + x), y: Math.round(wanted.y + y) });
  }

  /** In the gap of a group: the new note goes at the end of its stack. */
  protected createIn(event: MouseEvent, group: NoteGroup): void {
    if (!isGroupGap(event)) return;
    event.stopPropagation();
    this.created.emit({ x: 0, y: stackEndY(this.store.cardsIn(group.id)), groupId: group.id });
  }

  /** The notes stay where they are seen, one under another. */
  protected dissolve(group: NoteGroup): void {
    const cards = this.placed(this.store.cardsIn(group.id));
    this.store.dissolveGroup(
      group.id,
      settle(cards.map(({ card, rect }) => ({ id: card.id, ...rect, w: card.w }))),
    );
  }

  /** The chosen notes become a group, stacked in the order they are read, where the first one is. */
  protected groupSelection(): void {
    const cards = readingOrder(this.placed(this.chosen()).map((p) => ({ ...p, ...p.rect })));
    const [first] = cards;
    if (!first) return;
    const ids = new Set(cards.map(({ card }) => card.id));
    const box = {
      x: first.x,
      y: first.y,
      w: NOTE_CARD_WIDTH + 2 * GROUP_PAD,
      h: Math.max(
        MIN_GROUP,
        cards.reduce((sum, { h }) => sum + h + GROUP_PAD, GROUP_HEAD),
      ),
    };
    const { x, y } = freeMover([box], this.others(ids), this.area([box]))({ x: 0, y: 0 });
    this.store
      .createGroup({ title: '', x: box.x + x, y: box.y + y, w: box.w, h: Math.min(4_000, box.h) })
      .subscribe((group) => {
        this.freshGroup.set(group.id);
        this.selected.set(new Set());
        this.store.adoptCards(
          group,
          cards.map(({ card }, i) => ({ id: card.id, x: 0, y: stackY(i), groupId: group.id })),
        );
      });
  }

  protected toggleDone(): void {
    this.store.setDone(this.chosen(), !this.allDone());
  }

  protected removeSelection(): void {
    this.store.removeCards([...this.selected()]);
    this.selected.set(new Set());
  }

  // ---------- Selection ----------

  /** Tab chooses the note it gets to; the pointer, only with Shift or the marquee. */
  protected reach(event: KeyboardEvent, card: NoteCard): void {
    if (event.key === 'Tab') this.selected.set(new Set([card.id]));
  }

  /** A press in the gap of a group deselects, as on the canvas. */
  protected onGroupPress(event: PointerEvent): void {
    if (isGroupGap(event) && event.button === 0 && !isAdditive(event)) this.selected.set(new Set());
  }

  /** A press on the canvas deselects; dragging draws a frame that chooses the loose notes it touches. */
  protected startMarquee(event: PointerEvent): void {
    if (event.target !== event.currentTarget || event.button !== 0 || !event.isPrimary) return;
    const base = isAdditive(event) ? this.selected() : new Set<string>();
    this.selected.set(base);
    // A finger on the canvas scrolls it.
    if (event.pointerType === 'touch') return;
    const items = this.store.looseCards().map(({ id }) => ({ id, rect: this.rectOf(id) }));
    const el = this.marquee().nativeElement;
    this.track(event, null, () => ({
      move: (delta, pointer) => {
        const frame = rectBetween({ x: pointer.x - delta.x, y: pointer.y - delta.y }, pointer);
        el.hidden = false;
        el.style.translate = `${frame.x}px ${frame.y}px`;
        el.style.width = `${frame.w}px`;
        el.style.height = `${frame.h}px`;
        const touched = idsTouchedBy(frame, items, base);
        // Most moves touch the same notes: the canvas is drawn again only when they change.
        const before = this.selected();
        if (touched.size !== before.size || [...touched].some((id) => !before.has(id))) {
          this.selected.set(touched);
        }
      },
      end: () => (el.hidden = true),
    }));
  }

  // ---------- Dragging ----------

  /** The corner of the canvas on the screen, however it is scrolled. */
  private origin(): Point {
    const { left, top } = this.boardEl.getBoundingClientRect();
    return { x: left - this.boardEl.scrollLeft, y: top - this.boardEl.scrollTop };
  }

  /**
   * Follows a press: with no movement it is a click; otherwise `begin` says what the drag does
   * (`null`: nothing). The canvas is only measured when it starts and when something scrolls.
   */
  private track(
    event: PointerEvent,
    click: (() => void) | null,
    begin: () => Gesture | null,
  ): void {
    this.stopGesture?.();
    let origin = this.origin();
    const start = { x: event.clientX - origin.x, y: event.clientY - origin.y };
    let last: { clientX: number; clientY: number } = event;
    let gesture: Gesture | null | undefined;

    const follow = () => {
      const pointer = { x: last.clientX - origin.x, y: last.clientY - origin.y };
      const delta = { x: pointer.x - start.x, y: pointer.y - start.y };
      if (gesture === undefined) {
        if (Math.abs(delta.x) + Math.abs(delta.y) < DRAG_THRESHOLD) return;
        gesture = begin();
      }
      gesture?.move(delta, pointer);
    };
    const stop = trackPointerDrag({
      move: (e) => {
        last = e;
        follow();
      },
      reflow: () => {
        origin = this.origin();
        follow();
      },
      end: (commit) => {
        this.stopGesture = null;
        if (gesture === undefined && commit) click?.();
        gesture?.end(commit);
      },
    });
    this.stopGesture = () => {
      stop();
      this.stopGesture = null;
      gesture?.end(false);
    };
  }

  /** A press on a note or on the header or the side of a group. */
  protected press(event: PointerEvent, id: string, what: 'card' | 'group' | 'side'): void {
    if (event.button !== 0 || !event.isPrimary) return;
    event.stopPropagation();
    const card = what === 'card' ? this.store.cards().find((c) => c.id === id) : undefined;
    if (card && isAdditive(event)) {
      this.selected.update((set) => {
        const next = new Set(set);
        if (!next.delete(id)) next.add(id);
        return next;
      });
      return;
    }
    const open = () => {
      this.selected.set(new Set());
      if (card) this.opened.emit(card);
    };
    this.track(event, open, () => {
      if (this.locked()) {
        this.refused.emit();
        return null;
      }
      if (what === 'side') return this.widen(id);
      return card ? this.carryCards(card) : this.carryGroup(id);
    });
  }

  /** Lifts elements: from here on they follow the pointer by their style alone. */
  private lift(ids: readonly string[], rects: readonly Rect[]) {
    const elements = ids.flatMap((id) => this.element(id) ?? []);
    this.held.set(new Set(ids));
    this.plates.set(rects);
    return {
      to: ({ x, y }: Point) => {
        for (const el of elements) el.style.translate = `${x}px ${y}px`;
      },
      release: () => {
        this.held.set(new Set());
        this.plates.set([]);
        this.over.set(null);
        // In the same frame in which their new place is drawn, so they never jump back.
        afterNextRender(() => elements.forEach((el) => (el.style.translate = '')), {
          injector: this.injector,
        });
      },
    };
  }

  /** The note, or the whole selection if it is in it, among the rest or into a group. */
  private carryCards(card: NoteCard): Gesture {
    const chosen = this.selected().has(card.id) ? this.chosen() : [card];
    if (chosen.length === 1) this.selected.set(new Set());
    const hand = this.placed(chosen);
    const rects = hand.map(({ rect }) => rect);
    const ids = new Set(chosen.map((c) => c.id));
    const area = this.area(rects);
    const others = this.others(ids);
    const groups = others.filter(({ id }) => this.store.groups().some((g) => g.id === id));
    const free = freeMover(rects, others, area);
    const anywhere = freeMover(rects, [], area);
    const grabbed = this.rectOf(card.id, card.groupId);
    const lifted = this.lift([...ids], rects);
    let at: Point = { x: 0, y: 0 };
    let over: string | null = null;

    return {
      move: (delta, pointer) => {
        over = groups.find((group) => contains(group, pointer))?.id ?? null;
        at = over ? anywhere(delta) : free(delta);
        lifted.to(at);
        this.over.set(over);
      },
      end: (commit) => {
        if (commit && over) {
          const members = this.placed(this.store.cardsIn(over).filter((c) => !ids.has(c.id)));
          const moves = stackMoves(over, members, hand, grabbed.y + at.y + grabbed.h / 2);
          if (moves.length > 0) this.store.moveCards({ moves }, { undo: true });
        } else if (commit) {
          this.save(
            hand.map(({ card: { id, w }, rect }) => ({
              id,
              x: rect.x + at.x,
              y: rect.y + at.y,
              w,
              h: rect.h,
            })),
          );
        }
        lifted.release();
      },
    };
  }

  private carryGroup(id: string): Gesture {
    const rect = this.rectOf(id);
    const free = freeMover([rect], this.others(new Set([id])), this.area([rect]));
    const lifted = this.lift([id], [rect]);
    let at: Point = { x: 0, y: 0 };
    return {
      move: (delta) => lifted.to((at = free(delta))),
      end: (commit) => {
        if (commit) this.save([{ id, ...rect, x: rect.x + at.x, y: rect.y + at.y }]);
        lifted.release();
      },
    };
  }

  /** The right side of a group: it stops at its neighbour. */
  private widen(id: string): Gesture {
    const rect = this.rectOf(id);
    const most = widthLimit(rect, this.others(new Set([id])), this.area([rect]).w);
    const el = this.element(id)!;
    let w = rect.w;
    this.held.set(new Set([id]));
    return {
      move: (delta) => {
        w = Math.max(MIN_GROUP, Math.min(most, Math.round(rect.w + delta.x)));
        el.style.width = `${w}px`;
      },
      end: (commit) => {
        this.held.set(new Set());
        if (!commit || w === rect.w) {
          el.style.width = `${rect.w}px`;
          return;
        }
        this.store.patchGroup(id, { w });
        this.store.record(() => this.store.patchGroup(id, { w: rect.w }));
      },
    };
  }

  // ---------- Keyboard ----------

  protected onKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    if (this.paused() || this.held().size > 0 || event.defaultPrevented) return;
    if (target.closest('input, textarea, select, [contenteditable="true"], .dd-menu')) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if (key === 'z' && mod && !event.altKey && !event.shiftKey) {
      if (this.store.undo()) event.preventDefault();
      return;
    }
    // Shift+N is the global shortcut to Notes (see go-shortcuts.ts): here a bare «N» creates a note.
    if (key === 'n' && !mod && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) this.created.emit(this.freeSpot());
      return;
    }
    if (key === 'escape') return this.selected.set(new Set());
    if (key === 'enter' || key === ' ') {
      const focused = this.store.cards().find((card) => card.id === target.dataset['noteId']);
      if (!focused) return;
      event.preventDefault();
      return this.opened.emit(focused);
    }

    const cards = this.chosen();
    if (cards.length === 0) return;
    const step = arrowMove(event);
    if (key === 'g' && mod) {
      event.preventDefault();
      if (!event.repeat) this.groupSelection();
    } else if (key === 'x' && !mod) {
      if (!event.repeat) this.toggleDone();
    } else if (key === 'delete' || key === 'backspace') {
      event.preventDefault();
      this.removeSelection();
    } else if (step) {
      event.preventDefault();
      if (this.locked()) this.refused.emit();
      else this.nudge(cards, step);
    }
  }

  /** The arrows move the loose notes of the selection; those in a group have no place of their own. */
  private nudge(cards: readonly NoteCard[], step: Point): void {
    const loose = this.placed(cards.filter((card) => card.groupId === null));
    if (loose.length === 0) return;
    const rects = loose.map(({ rect }) => rect);
    const ids = new Set(loose.map(({ card }) => card.id));
    const { x, y } = freeMover(rects, this.others(ids), this.area(rects))(step);
    this.save(loose.map(({ card, rect: r }) => ({ ...r, id: card.id, x: r.x + x, y: r.y + y })));
  }
}
