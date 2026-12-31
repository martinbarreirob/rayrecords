import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  viewChildren,
} from '@angular/core';
import { formatTime, parseTime, shiftTime } from './date-time-logic';
import { trackPointerDrag } from './pointer-drag';
import { prefersReducedMotion } from './viewport';

/** How far a list goes on either side of the copy it goes back to, so that no end is in sight. */
const RUN = 24;
/** Without a scroll for this long, in milliseconds, a list has stopped. */
const STILL_MS = 110;
/** What a notch of a mouse wheel scrolls at least, in pixels; a trackpad goes by less. */
const NOTCH = 40;
/** The least time between two notches, in milliseconds. */
const NOTCH_MS = 45;
/** Pixels a mouse must travel before a press is a drag. */
const DRAG_SLOP = 4;

interface Column {
  name: string;
  items: readonly number[];
  /** The place of the one that is chosen. */
  at: number;
  /** The list is written several times, to go round without an end; it goes back to `middle`. */
  copies: readonly number[];
  middle: number;
}

function column(name: string, items: readonly number[], at: number): Column {
  const middle = Math.ceil(RUN / items.length);
  return { name, items, at, middle, copies: Array.from({ length: 2 * middle + 1 }, (_, i) => i) };
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);
/** Every five. */
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

let nextId = 0;

/**
 * The hour and the minutes in two lists that turn and stop at a row, as those of an iPhone. They are
 * turned with a finger, the wheel or a drag of the mouse, a press on a row or the arrows. The minutes
 * go by five; a time off them keeps its own among them. Without a time it shows 9:00 and says
 * nothing until it is turned.
 */
@Component({
  selector: 'app-time-wheel',
  host: { role: 'group', 'aria-label': 'Hora y minutos' },
  styles: `
    :host {
      --row: 40px;

      position: relative;
      display: flex;
      justify-content: center;
      height: calc(5 * var(--row));
    }

    /* The row where it stops. */
    :host::before {
      content: '';
      position: absolute;
      inset: calc(2 * var(--row)) 0;
      border-radius: var(--radius-md);
      background: var(--control);
    }

    .column {
      position: relative;
      flex: 1 1 0;
      box-sizing: border-box;
      padding-block: calc(2 * var(--row));
      overflow: hidden auto;
      overscroll-behavior: contain;
      outline: none;
      scroll-snap-type: y mandatory;
      scrollbar-width: none;
      touch-action: pan-y;
      cursor: grab;
      user-select: none;
      -webkit-user-select: none;
      mask-image: linear-gradient(transparent, #000 38% 62%, transparent);

      &::-webkit-scrollbar {
        display: none;
      }

      &.dragging {
        scroll-snap-type: none;
        cursor: grabbing;
      }

      &:focus-visible .on {
        color: var(--accent-text);
      }
    }

    .item {
      display: grid;
      place-items: center;
      height: var(--row);
      scroll-snap-align: center;
      font-size: 21px;
      font-variant-numeric: tabular-nums;
      line-height: 1;
    }

    /* The drum: the rows turn away from the one in the middle. */
    @supports (animation-timeline: view()) {
      .item {
        animation: drum linear both;
        animation-timeline: view();
      }
    }

    @keyframes drum {
      from {
        transform: perspective(400px) rotateX(-64deg);
      }

      50% {
        transform: none;
      }

      to {
        transform: perspective(400px) rotateX(64deg);
      }
    }
  `,
  template: `
    @for (column of columns(); track column.name; let c = $index) {
      <div
        #box
        class="column"
        role="listbox"
        tabindex="0"
        [attr.aria-label]="column.name"
        [attr.aria-activedescendant]="id + '-' + c + '-' + column.at"
        (keydown)="key(c, $event)"
        (pointerdown)="press(c, $event)"
      >
        @for (copy of column.copies; track copy) {
          @for (item of column.items; track item; let i = $index) {
            <div
              class="item"
              [class.on]="i === column.at"
              [attr.id]="copy === column.middle ? id + '-' + c + '-' + i : null"
              [attr.role]="copy === column.middle ? 'option' : null"
              [attr.aria-selected]="copy === column.middle ? i === column.at : null"
              [attr.aria-hidden]="copy === column.middle ? null : 'true'"
              (click)="go(c, copy * column.items.length + i)"
            >
              {{ item < 10 ? '0' + item : item }}
            </div>
          }
        }
      </div>
    }
  `,
})
export class TimeWheel {
  /** Time as HH:mm; empty if there is none. */
  readonly value = input.required<string>();
  readonly valueChange = output<string>();

  protected readonly id = `time-wheel-${nextId++}`;

  /** The time it shows, also with no value. */
  readonly shown = computed(() => shiftTime(this.value(), 0));
  protected readonly columns = computed<Column[]>(() => {
    const { hours, minutes } = parseTime(this.shown())!;
    const list = MINUTES.includes(minutes) ? MINUTES : [...MINUTES, minutes].sort((a, b) => a - b);
    return [column('Hora', HOURS, hours), column('Minutos', list, list.indexOf(minutes))];
  });

  private readonly boxes = viewChildren<ElementRef<HTMLElement>>('box');
  /** Where each list is going, counting the rows of all its copies. */
  private readonly aims = [-1, -1];
  /** The list goes to its aim by itself: where it is meanwhile was not chosen. */
  private readonly rolling = [false, false];
  private readonly timers: (ReturnType<typeof setTimeout> | undefined)[] = [];
  private lastNotch = 0;
  private stopDrag: (() => void) | undefined;

  constructor() {
    // It may be drawn before it is in sight: the lists go to their place once they have a size.
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterRenderEffect((onCleanup) => {
      // Not in the template: there, every step of a scroll would check the screen again.
      this.boxes().forEach(({ nativeElement: box }, c) => {
        const scrolled = () => this.scrolled(c);
        const turn = (event: WheelEvent) => this.turn(c, event);
        box.addEventListener('scroll', scrolled, { passive: true });
        box.addEventListener('wheel', turn, { passive: false });
        onCleanup(() => {
          box.removeEventListener('scroll', scrolled);
          box.removeEventListener('wheel', turn);
        });
      });
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => [0, 1].forEach((c) => this.center(c)));
      observer.observe(host);
      onCleanup(() => observer.disconnect());
    });
    // A time from outside turns them.
    afterRenderEffect(() => {
      this.columns().forEach((column, c) => {
        const count = column.items.length;
        if (this.aims[c]! % count !== column.at && this.row(c)) this.roll(c, this.nearest(c));
      });
    });
    inject(DestroyRef).onDestroy(() => {
      this.timers.forEach(clearTimeout);
      this.stopDrag?.();
    });
  }

  private box(c: number): HTMLElement {
    return this.boxes()[c]!.nativeElement;
  }

  /** The height of a row; 0 while it is not in sight. */
  private row(c: number): number {
    return this.box(c).querySelector<HTMLElement>('.item')?.offsetHeight ?? 0;
  }

  /** The chosen row, in the copy that is closest to where the list is. */
  private nearest(c: number): number {
    const { items, at, copies } = this.columns()[c]!;
    const now = this.box(c).scrollTop / this.row(c);
    const copy = Math.round((now - at) / items.length);
    return Math.min(copies.length - 1, Math.max(0, copy)) * items.length + at;
  }

  private roll(c: number, row: number): void {
    this.aims[c] = row;
    this.rolling[c] = true;
    const behavior = prefersReducedMotion() ? 'instant' : 'smooth';
    this.box(c).scrollTo?.({ top: row * this.row(c), behavior });
  }

  /** To the middle copy, which reads the same. */
  private center(c: number): void {
    const { items, at, middle } = this.columns()[c]!;
    const height = this.row(c);
    if (!height) return;
    this.aims[c] = middle * items.length + at;
    this.rolling[c] = false;
    const top = this.aims[c] * height;
    if (Math.abs(this.box(c).scrollTop - top) > 1) this.box(c).scrollTop = top;
  }

  /** Turns the list to a row and chooses it. */
  protected go(c: number, row: number): void {
    const { items, copies } = this.columns()[c]!;
    const last = copies.length * items.length - 1;
    const to = Math.min(last, Math.max(0, row));
    this.roll(c, to);
    this.choose(c, to);
  }

  private choose(c: number, row: number): void {
    const columns = this.columns();
    const at = row % columns[c]!.items.length;
    const [hours, minutes] = columns.map(({ items, at: was }, i) => items[i === c ? at : was]!);
    const time = formatTime(hours!, minutes!);
    if (time !== this.value()) this.valueChange.emit(time);
  }

  /** The time of the rows it is on, also while they still turn under a finger. */
  settled(): string {
    const [hours, minutes] = this.columns().map(({ items, at }, c) => {
      const height = this.row(c);
      if (!height || this.rolling[c]) return items[at]!;
      return items[Math.round(this.box(c).scrollTop / height) % items.length]!;
    });
    return formatTime(hours!, minutes!);
  }

  private scrolled(c: number): void {
    clearTimeout(this.timers[c]);
    this.timers[c] = setTimeout(() => this.stopped(c), STILL_MS);
  }

  private stopped(c: number): void {
    const height = this.row(c);
    if (!height || this.stopDrag) return;
    this.rolling[c] = false;
    const row = Math.round(this.box(c).scrollTop / height);
    // Put there by `center`, with nothing chosen yet.
    if (row !== this.aims[c]) {
      this.aims[c] = row;
      this.choose(c, row);
    }
    // Once what was chosen has come back as the value.
    this.timers[c] = setTimeout(() => this.center(c));
  }

  /** One row by notch; the small steps of a trackpad scroll by themselves. */
  private turn(c: number, event: WheelEvent): void {
    if (event.deltaMode === 0 && Math.abs(event.deltaY) < NOTCH) {
      this.rolling[c] = false;
      return;
    }
    event.preventDefault();
    if (event.timeStamp - this.lastNotch < NOTCH_MS) return;
    this.lastNotch = event.timeStamp;
    this.go(c, this.from(c) + Math.sign(event.deltaY));
  }

  private from(c: number): number {
    const aim = this.aims[c]!;
    const { items, at, middle } = this.columns()[c]!;
    return aim >= 0 ? aim : middle * items.length + at;
  }

  protected key(c: number, event: KeyboardEvent): void {
    const by = { ArrowUp: -1, ArrowDown: 1, PageUp: -3, PageDown: 3 }[event.key];
    if (!by) return;
    event.preventDefault();
    event.stopPropagation();
    this.go(c, this.from(c) + by);
  }

  /** A mouse drags the list, as a finger does by itself. */
  protected press(c: number, event: PointerEvent): void {
    this.rolling[c] = false;
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    const box = this.box(c);
    const start = { y: event.clientY, top: box.scrollTop };
    let dragging = false;
    this.stopDrag = trackPointerDrag({
      move: (e) => {
        const by = start.y - e.clientY;
        if (!dragging && Math.abs(by) < DRAG_SLOP) return;
        if (!dragging) {
          dragging = true;
          box.classList.add('dragging');
          // The press ends on the list and not on a row, which would choose it.
          box.setPointerCapture?.(e.pointerId);
        }
        box.scrollTop = start.top + by;
      },
      end: () => {
        this.stopDrag = undefined;
        box.classList.remove('dragging');
        if (dragging) this.go(c, Math.round(box.scrollTop / this.row(c)));
      },
    });
  }
}
