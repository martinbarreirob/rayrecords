import { CdkScrollable } from '@angular/cdk/scrolling';
import {
  CdkDrag,
  CdkDropList,
  CdkDropListGroup,
  type CdkDragDrop,
  type CdkDragStart,
} from '@angular/cdk/drag-drop';
import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import {
  columnIcon,
  type BoardColumn,
  type Extra,
  type FieldDef,
  type Item,
  type ListLabel,
  type MoveItem,
} from '@rayrecords/shared';
import {
  columnHue,
  hueStyle,
  dropRequest,
  isOverdue,
  itemsInColumn,
  neighbourId,
  shiftRequest,
  shortDate,
  stepRequest,
  todayLocal,
  touchedOn,
} from './board-logic';
import { formatField } from './field-format';
import { labelDot } from './label-logic';
import { Icon } from '../../core/ui/icon';
import { FitViewport } from '../../core/ui/fit-viewport';
import { injectMediaQuery } from '../../core/ui/viewport';
import { ScrollFade } from '../../core/ui/scroll-fade';
import { PriorityIcon } from './priority-icon';
import { StatusIcon } from './status-icon';
import { LEGACY_PRIORITY_KEY, priorityOf, type Priority } from './priority-logic';

/**
 * The second line of a card: when it was last touched, priority, a badge, up to two labels (and the
 * rest), and extra fields.
 */
interface CardMeta {
  touched: ReturnType<typeof touchedOn>;
  priority: Priority | null;
  badge: string | null;
  tags: string[];
  more: string[];
  extras: string;
}

/** Move a card: which card and where it ends up. Run (and saved) by whoever uses the board. */
export interface BoardMove {
  id: string;
  request: MoveItem;
}

/** Extras text of a card (priority, amount…), only those with a value. */
function extras(defs: readonly FieldDef[], extra: Extra): string {
  return defs
    .map((def) => formatField(def, extra[def.key]))
    .filter(Boolean)
    .join(' · ');
}

/**
 * Kanban board. Dragging uses `@angular/cdk/drag-drop` (mouse, pen and touch with an insertion gap)
 * and everything draggable can also be done with the keyboard or the buttons of the selected card:
 * J/K traverse, ←/→ change column, Alt+↑/↓ reorder, Space opens.
 */
@Component({
  selector: 'app-list-board',
  imports: [
    Icon,
    PriorityIcon,
    StatusIcon,
    ScrollFade,
    CdkScrollable,
    CdkDrag,
    CdkDropList,
    CdkDropListGroup,
  ],
  hostDirectives: [FitViewport],
  styles: `
    @use '../../core/ui/breakpoints' as bp;
    @use '../../core/ui/fit-viewport';
    @use './board';

    /*
     * The board is exactly as tall as the window under the header, at every size. The columns fill
     * it and only the list of cards scrolls inside each one, so the column header, the add button
     * and the shortcut bar never move. Only a window too low for a single card (see the minimum)
     * scrolls the page again.
     */
    :host {
      @include fit-viewport.screen(240px, 0px, $in-page: true);
    }

    .board {
      @include board.lanes;

      flex: 1 1 0;
      min-height: 0;
      overflow-x: auto;
      overscroll-behavior-x: contain;
    }

    .column {
      @include board.lane;
      position: relative;
    }

    .col-head {
      display: flex;
      flex: none;
      align-items: center;
      gap: var(--space-2);
      min-height: var(--control-height-sm);
      margin-bottom: var(--space-1);
      padding-left: var(--space-2);
    }

    .col-head h2 {
      display: flex;
      flex: 1 1 auto;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
      font-size: var(--text-base);
    }

    .count {
      margin-left: auto;
      color: var(--muted);
      font-size: var(--text-sm);
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }

    .krow {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      gap: var(--space-1) var(--space-2);
    }

    .cards {
      @include fit-viewport.scroll-region;
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-height: 48px;
      margin: 0;
      padding: 0;
      list-style: none;
      /* Keeps a card that is scrolled into view clear of the fading edges. */
      scroll-padding-block: 32px;
    }

    .kcard {
      @include board.lane-card;

      /* The pointing hand says the card can be opened; the grabbing one shows while it is held to drag. */
      cursor: pointer;

      &:active {
        cursor: grab;
      }

      @media (hover: hover) {
        &:hover:not(.selected, .cdk-drag-placeholder, .cdk-drag-preview) {
          background: color-mix(in srgb, var(--text) 5%, var(--note));
        }
      }

      &.selected {
        background: var(--accent-soft);
      }

      &:has(.kbody:focus-visible) {
        box-shadow: inset 0 0 0 2px var(--accent-text);
      }
    }

    /* Done: unobtrusive. Everything coloured turns neutral grey (contrast kept). */
    .done .label-dot {
      --label: var(--label-grey);
    }

    .kbody {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: var(--space-2);
      width: 100%;
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      text-align: left;
      cursor: inherit;

      &:focus-visible {
        outline: none;
      }
    }

    .ktitle {
      overflow-wrap: anywhere;
    }

    .done .ktitle {
      color: var(--muted);
      text-decoration: line-through;
    }

    .kmeta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      /* At the foot, however short the title is. */
      margin-top: auto;
      color: var(--muted);
      font-size: var(--text-xs);
    }

    .overdue {
      color: var(--danger);
    }

    /* While dragging, the card's slot stays open as an empty plate of the same size. */
    .slot,
    .cards .kcard.cdk-drag-placeholder {
      border-radius: var(--radius-sm);
      background: color-mix(in srgb, var(--note) 45%, transparent);
      box-shadow: none;
      list-style: none;
      opacity: 1;

      > * {
        visibility: hidden;
      }
    }

    /* The card in the hand keeps its size and content (it is a clone), a little larger and ringed in the accent. */
    .kcard.cdk-drag-preview {
      box-shadow: 0 0 0 2px var(--accent);
      scale: 1.02;
      cursor: grabbing;
    }

    .cards .kcard:not(.cdk-drag-placeholder) {
      transition: transform var(--motion-slow) var(--ease);
    }

    /* The list of cards: the drop area covers this and not the header. */
    .lane {
      position: relative;
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      min-height: 0;
    }

    /* The column the card would go to: veiled, with the invitation to drop it. */
    .drop-zone {
      position: absolute;
      inset: 0;
      z-index: 3;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--space-1);
      padding: var(--space-4);
      border: 1.5px dashed var(--hue, var(--line-strong));
      border-radius: var(--radius-sm);
      background: color-mix(in srgb, var(--well) 90%, transparent);
      color: var(--muted);
      font-size: var(--text-sm);
      text-align: center;
      pointer-events: none;

      strong {
        color: var(--text);
        font-size: var(--text-base);
      }
    }

    .column.receiving .cdk-drag-placeholder {
      display: none;
    }

    .more {
      position: relative;
      cursor: default;
    }

    .more .pop {
      --control: color-mix(in srgb, currentcolor 16%, transparent);

      position: absolute;
      bottom: calc(100% + 6px);
      left: 0;
      z-index: 5;
      display: none;
      flex-wrap: wrap;
      gap: var(--space-1);
      width: max-content;
      max-width: 220px;
      padding: var(--space-2);
      border-radius: var(--radius-md);
      background: var(--text);
      color: var(--bg);

      .tag-chip {
        color: inherit;
      }
    }

    .more:hover .pop {
      display: flex;
    }

    .hints {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) 20px;
      flex: none;
      padding: var(--space-3) var(--space-3) var(--space-4);
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .hints .end {
      margin-left: auto;
    }

    /* The keyboard hints are of no use on a touch screen, of any size. */
    @media (pointer: coarse) {
      .hints {
        display: none;
      }
    }

    @include bp.below(tablet) {
      .hints {
        display: none;
      }

      :host {
        padding-bottom: var(--space-3);
      }

      .board {
        scroll-padding-inline: var(--space-2);
        scroll-snap-type: x mandatory;
      }

      .column {
        scroll-snap-align: start;
      }

      .col-head .btn {
        min-width: var(--touch-target);
        min-height: var(--touch-target);
      }

      .kcard {
        cursor: default;
      }
    }
  `,
  template: `
    <div
      class="board"
      [class.dragging]="drag() !== null"
      cdkScrollable
      cdkDropListGroup
      role="group"
      aria-label="Tablero"
      (keydown)="onKeydown($event)"
    >
      @for (column of columns(); track column.key; let ci = $index) {
        @let view = views()[ci]!;
        <section
          class="column"
          [class]="'column hue-' + view.hue"
          [style]="view.style"
          [class.receiving]="receiving(column.key)"
          [attr.aria-labelledby]="'col-' + column.key"
        >
          <header class="col-head">
            <h2 [id]="'col-' + column.key">
              <app-status-icon [kind]="view.icon" />
              {{ column.label }}
              <span class="count">{{ cardsOf(column.key).length }}</span>
            </h2>
            <button
              type="button"
              class="btn ghost icon sm add"
              [attr.aria-label]="'Añadir tarjeta en ' + column.label"
              (click)="create.emit(column.key)"
            >
              <app-icon name="plus" />
            </button>
          </header>

          <div class="lane">
            <ul
              class="cards"
              appScrollFade
              cdkDropList
              [cdkDropListData]="column.key"
              [cdkDropListDisabled]="dragOff()"
              [attr.aria-label]="'Tarjetas de ' + column.label"
              (cdkDropListDropped)="drop($event)"
              [cdkDropListSortingDisabled]="sortingOff(column.key)"
              (cdkDropListEntered)="enter(column.key)"
            >
              @for (item of cardsOf(column.key); track item.id; let i = $index; let last = $last) {
                <li
                  class="kcard"
                  cdkDrag
                  [cdkDragData]="item"
                  [cdkDragDisabled]="dragOff()"
                  [class.selected]="item.id === openId()"
                  [class.done]="item.doneAt"
                  (cdkDragStarted)="onDragStart($event, column.key, item.id)"
                  (cdkDragEnded)="drag.set(null)"
                >
                  <button
                    type="button"
                    class="kbody"
                    [attr.data-card]="item.id"
                    [tabindex]="item.id === rovingId() ? 0 : -1"
                    [attr.aria-label]="item.title"
                    (focus)="selectedId.set(item.id)"
                    (click)="open.emit(item)"
                  >
                    <span class="krow">
                      <span class="ktitle">{{ item.title }}</span>
                    </span>
                    @if (metaOf(item.id); as meta) {
                      <span class="kmeta">
                        @if (meta.touched; as touched) {
                          <span class="touched" [title]="touched.tip">{{ touched.date }}</span>
                        }
                        @if (meta.priority; as priority) {
                          <app-priority-icon [priority]="priority" />
                        }
                        @if (meta.badge; as badge) {
                          <span class="tag-chip">{{ badge }}</span>
                        }
                        @for (tag of meta.tags; track tag) {
                          <span class="tag-chip"><span [class]="dot(tag)"></span>{{ tag }}</span>
                        }
                        @if (meta.more.length > 0) {
                          <span class="tag-chip more" [attr.aria-label]="meta.more.join(', ')"
                            >+{{ meta.more.length }}
                            <span class="pop" aria-hidden="true">
                              @for (tag of meta.more; track tag) {
                                <span class="tag-chip"
                                  ><span [class]="dot(tag)"></span>{{ tag }}</span
                                >
                              }
                            </span>
                          </span>
                        }
                        @if (meta.touched?.done; as done) {
                          <span>hecha {{ done }}</span>
                        } @else if (item.dueDate && !item.doneAt) {
                          <span [class.overdue]="overdue(item)"
                            >vence {{ date(item.dueDate) }}</span
                          >
                        }
                        @if (meta.extras; as text) {
                          <span>{{ text }}</span>
                        }
                      </span>
                    }
                  </button>
                </li>
                @if (item.id === drag()?.id && leaving()) {
                  <li class="slot" aria-hidden="true" [style.height.px]="drag()?.height"></li>
                }
              }
            </ul>

            @if (receiving(column.key)) {
              <div class="drop-zone" aria-hidden="true">
                <strong>Suelta la tarea aquí</strong>
                <span>para cambiar su estado a «{{ column.label }}»</span>
              </div>
            }
          </div>
        </section>
      }
    </div>

    <p class="hints">
      <span><span class="kbd">J</span> / <span class="kbd">K</span> moverse</span>
      <span><span class="kbd">←</span> / <span class="kbd">→</span> mover tarjeta de columna</span>
      <span
        ><span class="kbd">Alt</span> + <span class="kbd">↑</span> /
        <span class="kbd">↓</span> ordenar</span
      >
      <span><span class="kbd">Espacio</span> abrir</span>
      <span><span class="kbd">N</span> nueva tarjeta</span>
      <span class="end">Todo se guarda solo</span>
    </p>
  `,
})
export class ListBoard {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly columns = input.required<BoardColumn[]>();
  readonly items = input.required<Item[]>();
  readonly fieldDefs = input<FieldDef[]>([]);
  /** The labels kept in the list: the colour of the dot of each one. */
  readonly labels = input<readonly ListLabel[]>([]);
  protected readonly dot = (tag: string) => labelDot(this.labels(), tag);
  /** The card whose detail is open: it is the one shown as selected. */
  readonly openId = input<string | null>(null);

  readonly move = output<BoardMove>();
  /** A new card was asked for in a column (its key): whoever uses the board opens it. */
  readonly create = output<string>();
  readonly open = output<Item>();
  readonly remove = output<Item>();

  protected readonly selectedId = signal<string | null>(null);
  /** The card being dragged: where it comes from, the column it is over and its height. */
  protected readonly drag = signal<{
    id: string;
    from: string;
    over: string;
    height: number;
  } | null>(null);

  /** The dragged card is over a column that is not its own: its slot here stays open. */
  protected leaving(): boolean {
    const drag = this.drag();
    return !!drag && drag.over !== drag.from;
  }

  /** Only the column the card comes from sorts: the others show the drop invitation. */
  protected sortingOff(column: string): boolean {
    const drag = this.drag();
    return !!drag && drag.from !== column;
  }

  protected enter(column: string): void {
    this.drag.update((drag) => drag && { ...drag, over: column });
  }

  protected onDragStart(event: CdkDragStart<Item>, column: string, id: string): void {
    const element = event.source.getPlaceholderElement() ?? event.source.element.nativeElement;
    this.drag.set({
      id,
      from: column,
      over: column,
      height: element.getBoundingClientRect().height,
    });
  }

  /** The column a dragged card would change to: it shows the drop invitation. */
  protected receiving(column: string): boolean {
    const drag = this.drag();
    return !!drag && drag.over === column && column !== drag.from;
  }

  /** On mobile and touch screens dragging is disabled: the board scrolls there and buttons are used. */
  protected readonly dragOff = injectMediaQuery('(max-width: 767px), (pointer: coarse)');

  private readonly today = todayLocal();

  protected readonly cards = computed(() => {
    const items = this.items();
    return new Map(this.columns().map((c) => [c.key, itemsInColumn(items, c.key)]));
  });

  /** Card that receives focus with Tab: the selected one or, if none, the first. */
  protected readonly rovingId = computed(() => {
    const selected = this.selectedId();
    if (selected && this.items().some((i) => i.id === selected)) return selected;
    return neighbourId(this.items(), this.columns(), null, 1);
  });

  protected cardsOf(column: string): Item[] {
    return this.cards().get(column) ?? [];
  }

  /** What a column looks like: its colour, its style when the colour is RGB and its state icon. */
  protected readonly views = computed(() =>
    this.columns().map((column, index) => ({
      hue: columnHue(column.label, index, column.color),
      style: hueStyle(column.color),
      icon: columnIcon(column, index, this.columns().length),
    })),
  );

  /**
   * The second line of each card (dates, priority, badge, labels, extras), worked out once per change
   * and not once per card on every pass.
   */
  private readonly metas = computed(() => {
    const defs = this.fieldDefs().filter((def) => def.key !== LEGACY_PRIORITY_KEY);
    // The first «select» field acts as a grey badge on the card.
    const badge = defs.find((def) => def.type === 'select');
    const rest = defs.filter((def) => def !== badge);
    const metas = new Map<string, CardMeta>();
    for (const item of this.items()) {
      const value = badge ? item.extra[badge.key] : undefined;
      metas.set(item.id, {
        touched: touchedOn(item, this.today),
        priority: priorityOf(item),
        badge: typeof value === 'string' && value !== '' ? value : null,
        tags: item.tags.slice(0, 2),
        more: item.tags.slice(2),
        extras: extras(rest, item.extra),
      });
    }
    return metas;
  });

  protected metaOf(id: string): CardMeta | undefined {
    return this.metas().get(id);
  }

  protected readonly date = shortDate;

  protected overdue(item: Item): boolean {
    return isOverdue(item.dueDate, this.today);
  }

  protected drop(event: CdkDragDrop<string, string, Item>): void {
    this.drag.set(null);
    const item = event.item.data;
    const column = event.container.data;
    const sameColumn = event.previousContainer === event.container;
    if (sameColumn && event.previousIndex === event.currentIndex) return;
    this.selectedId.set(item.id);
    this.move.emit({
      id: item.id,
      request: dropRequest(
        this.items(),
        item.id,
        column,
        // Into another column the card goes to the end of it.
        sameColumn ? event.currentIndex : this.cardsOf(column).length,
      ),
    });
    this.focusCard(item.id);
  }

  protected shift(item: Item, direction: -1 | 1): void {
    const request = shiftRequest(this.items(), this.columns(), item.id, direction);
    if (!request) return;
    this.move.emit({ id: item.id, request });
    this.focusCard(item.id);
  }

  protected step(item: Item, direction: -1 | 1): void {
    const request = stepRequest(this.items(), item.id, direction);
    if (!request) return;
    this.move.emit({ id: item.id, request });
    this.focusCard(item.id);
  }

  /** Keyboard: only acts with focus on a card (does not interfere with text fields). */
  protected onKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    const id = target.closest<HTMLElement>('[data-card]')?.dataset['card'];
    if (!id || event.ctrlKey || event.metaKey) return;
    const item = this.items().find((i) => i.id === id);
    if (!item) return;

    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const handled = (): void => event.preventDefault();

    if (event.altKey && (key === 'ArrowUp' || key === 'ArrowDown')) {
      handled();
      this.step(item, key === 'ArrowUp' ? -1 : 1);
    } else if (event.altKey) {
      return;
    } else if (key === 'j' || key === 'ArrowDown' || key === 'k' || key === 'ArrowUp') {
      handled();
      const next = neighbourId(
        this.items(),
        this.columns(),
        id,
        key === 'j' || key === 'ArrowDown' ? 1 : -1,
      );
      if (next) this.focusCard(next);
    } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      handled();
      this.shift(item, key === 'ArrowLeft' ? -1 : 1);
    } else if (key === ' ' || key === 'Enter') {
      handled();
      this.open.emit(item);
    } else if (key === 'n') {
      handled();
      this.create.emit(item.column ?? this.columns()[0]?.key ?? '');
    } else if (key === 'Delete') {
      handled();
      this.remove.emit(item);
    }
  }

  /** Gives focus back to a card (after rendering, since changing column recreates it). */
  focusCard(id: string | null = this.selectedId()): void {
    if (!id) return;
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>(`[data-card="${id}"]`)?.focus(),
      { injector: this.injector },
    );
  }
}
