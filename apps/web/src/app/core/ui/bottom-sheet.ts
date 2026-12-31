import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  booleanAttribute,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Icon } from './icon';
import { GLIDE } from './smooth-height';
import { prefersReducedMotion } from './viewport';

/** Closed (out of sight), peek (only its head shows) and expanded (open over a dimmed page). */
export type SheetState = 'closed' | 'peek' | 'expanded';

/** Pixels the finger must travel before a press on the head counts as a drag. */
const DRAG_SLOP = 6;
/** Pixels of drag that are enough to change state. */
const DRAG_COMMIT = 60;
/** Used for the peek height until the head has been measured. */
const PEEK_FALLBACK = 140;
/** Pixels per millisecond that make a short drag a flick, which changes state too. */
const FLICK = 0.5;
/** How far ahead a flick is followed to know where it was going, in milliseconds. */
const FLICK_MS = 160;
/** What the sheet is dragged by: its grip, its summary and the bar at the top of its body. */
const HANDLES = '.toggle, .peek, .sheet-bar';
/** Controls that need the finger for themselves: a press on them never starts a drag. */
const OWN_CONTROLS = 'input, select, textarea';
/** How much a sheet that may not close gives to a drag down. */
const RUBBER = 0.3;
/** A change of height smaller than this (a line more in a text) is not animated. */
const GLIDE_MIN = 24;
/** Less than this out of sight at the bottom is a bar of the browser, not the keyboard. */
const KEYBOARD_MIN = 80;

/** How far to the side what comes in starts, when it goes a step in or back. */
export const STEP_PX = 24;

let nextId = 0;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * A sheet that rises from the bottom edge of a phone ("bottom sheet"; a "sheet" with detents in
 * iOS). At its top there is a grip with the content projected as `[sheetHeader]` (inside the toggle
 * button). Under it, one over the other, the summary (`[sheetPeek]`), as tall as its content, and
 * the body, which fills the screen: as the sheet is pulled up one fades into the other, following
 * the finger.
 *
 * The state is a two-way `state`. A tap on the toggle goes between peek and expanded; dragging the
 * grip, the summary or a `.sheet-bar` of the body moves it, a flick is enough; a tap outside or
 * Escape close it. With `collapsible` off there is no peek: the sheet is as tall as its body, and
 * the toggle and a drag down close it. Closed, it is `inert`. With `bare` it has no header of its
 * own, only the grip, for a content that starts with its own title.
 *
 * While `guarded` nothing here closes it: a drag gives a little and goes back, and `refused` tells
 * that somebody tried. When what it holds changes, it grows or shrinks to it.
 *
 * It stays over the keyboard of the phone, which iOS draws on top of the page without resizing it.
 */
/** The sheets open, the last one over the rest. */
const stack: BottomSheet[] = [];

@Component({
  selector: 'app-bottom-sheet',
  imports: [Icon],
  host: { class: 'sheet-host' },
  styles: `
    @use './surface';

    .backdrop {
      position: fixed;
      inset: 0;
      z-index: calc(var(--z-popover) + var(--layer, 0) - 1);
      background: transparent;
      pointer-events: none;
      transition: background-color var(--motion-slow) var(--ease);

      &.dim {
        background: var(--overlay);
        pointer-events: auto;
      }

      &.off {
        visibility: hidden;
        pointer-events: none;
        transition: none;
        background: transparent;
      }
    }

    .sheet {
      @include surface.on-card;

      --sheet-drag: 0px;
      --sheet-peek: 140px;
      /* Almost all of what is in sight: a little of the page shows behind, as in iOS. */
      --sheet-max: calc(var(--sheet-room, 100dvh) - var(--safe-top) - 12px);
      position: fixed;
      right: 0;
      bottom: var(--sheet-keyboard, 0px);
      left: 0;
      z-index: calc(var(--z-popover) + var(--layer, 0));
      display: flex;
      flex-direction: column;
      max-height: var(--sheet-max);
      border-radius: var(--radius-xl) var(--radius-xl) 0 0;
      background: var(--surface);
      outline: none;
      transform: translateY(calc(100% - var(--sheet-peek) + var(--sheet-drag)));
      transition:
        transform var(--motion-slow) cubic-bezier(0.2, 0.8, 0.2, 1),
        visibility 0s;

      &.collapsible {
        height: var(--sheet-max);
      }

      &.is-expanded {
        transform: translateY(var(--sheet-drag));
      }

      &.is-closed {
        visibility: hidden;
        transform: translateY(calc(100% + var(--sheet-drag)));
        transition:
          transform var(--motion-slow) cubic-bezier(0.2, 0.8, 0.2, 1),
          visibility 0s var(--motion-slow);
      }

      &.is-dragging {
        will-change: transform;
        transition: none;
      }

      /* A step in from another one comes and goes in its place; meanwhile, that one is not there. */
      &.stacked.is-closed,
      &.covered {
        visibility: hidden;
        transition: none;
      }
    }

    .backdrop.stacked {
      background: transparent;
      transition: none;
    }

    /* What shows under it while it grows or shrinks. */
    .sheet::after {
      content: '';
      position: absolute;
      top: 100%;
      right: 0;
      left: 0;
      height: 100dvh;
      background: var(--surface);
    }

    /* A sheet made already open (its screen draws it the first time it is asked for) rises too. */
    @starting-style {
      .backdrop.dim {
        background: transparent;
      }

      .sheet:not(.is-closed, .stacked) {
        transform: translateY(100%);
      }
    }

    .toggle {
      position: relative;
      display: block;
      flex: none;
      width: 100%;
      padding: calc(var(--space-5) + var(--space-1)) var(--space-4) var(--space-2);
      border: 0;
      background: none;
      color: var(--text);
      font: inherit;
      text-align: left;
      cursor: pointer;
      /* The vertical drag is for the sheet, not for scrolling the page. */
      touch-action: none;
      user-select: none;
    }

    .grip {
      position: absolute;
      top: var(--space-3);
      left: 50%;
      width: 36px;
      height: 4px;
      border-radius: 2px;
      background: var(--faint);
      transform: translateX(-50%);
    }

    /* Over the header: that one is a button itself, so the cross cannot be in it. */
    .cross {
      position: absolute;
      z-index: 1;
      top: calc(var(--space-5) + var(--space-1));
      right: var(--space-4);
    }

    .crossed .toggle {
      padding-right: calc(var(--touch-target) + 2 * var(--space-4));
    }

    /* The summary and the body share the place under the grip. */
    .stage {
      display: grid;
      flex: 1 1 auto;
      grid-template: minmax(0, 1fr) / minmax(0, 1fr);
      min-height: 0;

      > * {
        grid-area: 1 / 1;
        min-height: 0;
        transition:
          opacity var(--motion-slow) var(--ease),
          visibility var(--motion-slow);
      }
    }

    .is-dragging .stage > * {
      transition: none;
    }

    .peek {
      align-self: start;
      max-height: 100%;
      padding: 0 var(--space-4) var(--foot-gap);
      touch-action: none;
      user-select: none;
    }

    /* A summary taller than the sheet (a short phone) scrolls; the grip still drags it. */
    .peek.scrolls {
      overflow-y: auto;
      overscroll-behavior: contain;
      touch-action: pan-y;
    }

    .body {
      display: flex;
      flex-direction: column;
      border-top: 1px solid var(--line);
    }

    .out {
      visibility: hidden;
    }

    .bare .toggle {
      padding-bottom: 0;
    }

    .bare .body {
      border-top: 0;
    }

    /* The options of a sheet, as the rows of its forms: one block split by hairlines. */
    .sheet ::ng-deep .dd-menu {
      @include surface.rule-between(var(--space-4), var(--space-4));

      @include surface.form-block;

      margin-inline: 0;
      overflow: hidden;
      border-top: 0;

      .dd-opt.dd-opt {
        min-height: var(--form-row);
        margin-top: 0;
        padding-inline: var(--space-4);
        border-radius: 0;
        font-size: var(--text-lg);
      }
    }
  `,
  template: `
    <div
      class="backdrop"
      aria-hidden="true"
      [class.dim]="state() !== 'closed'"
      [class.off]="state() === 'closed'"
      [class.stacked]="stacked()"
      (click)="tryClose()"
    ></div>
    <div
      #sheet
      class="sheet"
      role="dialog"
      tabindex="-1"
      [attr.aria-modal]="state() === 'closed' ? null : 'true'"
      [attr.aria-label]="label()"
      [attr.inert]="state() === 'closed' ? '' : null"
      [class.is-closed]="state() === 'closed'"
      [class.is-expanded]="state() === 'expanded'"
      [class.is-dragging]="dragging()"
      [class.stacked]="stacked()"
      [class.covered]="covered()"
      [class.bare]="bare()"
      [class.crossed]="crossed()"
      [class.collapsible]="collapsible()"
      [style.--sheet-drag]="dragOffset() + 'px'"
      [style.--sheet-peek]="peekHeight() + 'px'"
      [style.--sheet-keyboard]="keyboard() + 'px'"
      [style.--foot-gap]="keyboard() ? 'var(--space-4)' : null"
      [style.--sheet-room]="room()"
      (pointerdown)="onDown($event)"
      (dragstart)="$event.preventDefault()"
      (keydown.escape)="onEscape()"
    >
      <button
        #toggle
        type="button"
        class="toggle"
        [attr.aria-label]="bare() ? toggleLabel() : null"
        [attr.aria-controls]="bodyId"
        [attr.aria-expanded]="state() === 'expanded'"
        (click)="onToggleClick()"
      >
        <span class="grip" aria-hidden="true"></span>
        <ng-content select="[sheetHeader]" />
      </button>
      @if (crossed()) {
        <button type="button" class="btn icon cross" aria-label="Cerrar" (click)="tryClose()">
          <app-icon name="x" />
        </button>
      }
      <div class="stage">
        <div
          class="body"
          [id]="bodyId"
          [attr.inert]="state() === 'expanded' ? null : ''"
          [class.out]="open() === 0"
          [style.opacity]="bodyOpacity()"
        >
          @if (heading(); as title) {
            <header class="sheet-bar">
              <span></span>
              <h2>{{ title }}</h2>
              <button type="button" class="btn icon" aria-label="Cerrar" (click)="tryClose()">
                <app-icon name="x" />
              </button>
            </header>
          }
          <ng-content />
        </div>
        @if (collapsible()) {
          <div
            #peek
            class="peek"
            [attr.inert]="state() === 'expanded' ? '' : null"
            [class.scrolls]="peekScrolls()"
            [class.out]="open() === 1"
            [style.opacity]="peekOpacity()"
          >
            <ng-content select="[sheetPeek]" />
          </div>
        }
      </div>
    </div>
  `,
})
export class BottomSheet {
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  readonly state = model<SheetState>('closed');
  /** Name of the dialog, for assistive technology. */
  readonly label = input.required<string>();
  /** With `false` there is no peek: the sheet is either expanded or closed. */
  readonly collapsible = input(true);
  /** No header: only the grip, and the body right under it. */
  readonly bare = input(false, { transform: booleanAttribute });

  /** With `bare`, the title of one that only closes: a bar with it and a cross. */
  readonly heading = input('');

  /** Opened from another sheet, it is a step in: it takes its place, and gives it back. */
  readonly step = input(false);
  /** It took the place of another one. */
  readonly stacked = signal(false);
  protected readonly covered = signal(false);
  private under: BottomSheet | undefined;

  /** It may not be closed from here: something would be lost. */
  readonly guarded = input(false);
  /** Somebody tried to close it while it is `guarded`. */
  readonly refused = output<void>();
  /** Escape closes it; with `false`, whoever draws it takes care of the key. */
  readonly ownEscape = input(true);

  protected readonly bodyId = `sheet-body-${nextId++}`;
  protected readonly dragOffset = signal(0);
  protected readonly dragging = signal(false);
  protected readonly peekHeight = signal(PEEK_FALLBACK);
  /** What shows while peeking is taller than the sheet can be. */
  protected readonly peekScrolls = signal(false);

  /** How much of the way from the summary (0) to the body (1) the sheet has gone. */
  protected readonly open = signal(0);
  /** One is gone before the other is halfway in, so their texts are never read together. */
  protected readonly peekOpacity = computed(() => clamp(1 - this.open() * 2, 0, 1));
  protected readonly bodyOpacity = computed(() => clamp(this.open() * 2 - 0.6, 0, 1));
  /** One that only opens and closes has a cross; one with a form (`bare`) brings its own. */
  protected readonly crossed = computed(() => !this.bare() && !this.collapsible());
  protected readonly toggleLabel = computed(() => {
    if (!this.collapsible()) return 'Cerrar';
    return this.state() === 'expanded' ? 'Reducir' : 'Ampliar';
  });
  /** What the keyboard covers of the page, and the height that is left in sight while it does. */
  protected readonly keyboard = signal(0);
  protected readonly room = signal<string | null>(null);

  private readonly sheet = viewChild.required<ElementRef<HTMLElement>>('sheet');
  private readonly toggle = viewChild.required<ElementRef<HTMLElement>>('toggle');
  private readonly peek = viewChild<ElementRef<HTMLElement>>('peek');
  private gesture: { y: number; from: SheetState } | null = null;
  /** The last move of the finger and how fast it was going, in pixels per millisecond. */
  private pace = { y: 0, at: 0, speed: 0 };
  /** What had the focus when it opened, to give it back when it closes. */
  private opener: HTMLElement | null = null;
  private previous: SheetState = 'closed';

  constructor() {
    // Focus goes into the sheet when it opens and back to what opened it when it closes.
    effect(() => {
      const state = this.state();
      untracked(() => this.onStateChange(state));
    });
    this.destroyRef.onDestroy(() => {
      this.stopListening();
      this.leaveStack();
    });
    // The peek height is that of the grip, the header and the summary.
    afterRenderEffect((onCleanup) => {
      const peek = this.peek()?.nativeElement;
      if (!peek || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => this.measure());
      for (const box of [peek, this.toggle().nativeElement, this.sheet().nativeElement]) {
        observer.observe(box);
      }
      onCleanup(() => observer.disconnect());
    });
    // A sheet as tall as its body follows it: its top edge travels to the new height.
    afterRenderEffect((onCleanup) => {
      if (this.collapsible() || typeof ResizeObserver === 'undefined') return;
      const sheet = this.sheet().nativeElement;
      let size = { width: 0, height: 0 };
      let room: string | null = null;
      let move: Animation | undefined;
      const observer = new ResizeObserver(() => {
        const next = { width: sheet.offsetWidth, height: sheet.offsetHeight };
        const change = next.height - size.height;
        // Not when it opens, the phone turns or the keyboard comes: those move it by themselves.
        const still = size.height > 0 && next.width === size.width && room === this.room();
        if (still && Math.abs(change) > GLIDE_MIN && !this.dragging() && !prefersReducedMotion()) {
          move?.cancel();
          move = sheet.animate(
            [{ transform: `translateY(${change}px)` }, { transform: 'none' }],
            GLIDE,
          );
        }
        size = next;
        room = this.room();
      });
      observer.observe(sheet);
      onCleanup(() => observer.disconnect());
    });
    // iOS lays the keyboard over the page and moves what is in sight; this tells where that is.
    effect((onCleanup) => {
      const viewport = typeof window === 'undefined' ? null : window.visualViewport;
      if (this.state() === 'closed' || !viewport) return;
      const follow = () => this.followKeyboard(viewport);
      viewport.addEventListener('resize', follow);
      viewport.addEventListener('scroll', follow);
      untracked(follow);
      onCleanup(() => {
        viewport.removeEventListener('resize', follow);
        viewport.removeEventListener('scroll', follow);
        this.keyboard.set(0);
        this.room.set(null);
      });
    });
  }

  private followKeyboard(viewport: VisualViewport): void {
    // Zoomed in with two fingers there is less in sight too, and no keyboard.
    const up = viewport.scale <= 1.01 && window.innerHeight - viewport.height > KEYBOARD_MIN;
    const covered = window.innerHeight - viewport.height - viewport.offsetTop;
    this.keyboard.set(up ? Math.max(0, Math.round(covered)) : 0);
    const room = up ? `${Math.round(viewport.height)}px` : null;
    if (room === this.room()) return;
    this.room.set(room);
    if (!room) return;
    // The sheet is shorter now: the field being written stays in sight.
    afterNextRender(
      () => {
        const field = document.activeElement;
        if (!field || !this.sheet().nativeElement.contains(field)) return;
        field.scrollIntoView?.({ block: 'nearest' });
      },
      { injector: this.injector },
    );
  }

  /** It returns nothing: `false` would cancel the event for whoever takes care of it. */
  protected onEscape(): void {
    if (this.ownEscape()) this.tryClose();
  }

  protected tryClose(): void {
    if (this.state() === 'closed') return;
    if (this.guarded()) this.refused.emit();
    else this.state.set('closed');
  }

  protected onToggleClick(): void {
    const state = this.state();
    if (!this.collapsible()) this.tryClose();
    else this.rest(state === 'expanded' ? 'peek' : 'expanded');
  }

  /** Folding it loses what is written just as closing it does. */
  private rest(state: 'peek' | 'expanded'): void {
    if (state === 'peek' && this.state() === 'expanded' && this.guarded()) this.refused.emit();
    else this.state.set(state);
  }

  private onStateChange(state: SheetState): void {
    const before = this.previous;
    this.previous = state;
    // Closing, it leaves with what it was showing.
    if (state !== 'closed') this.open.set(state === 'expanded' ? 1 : 0);
    if (state === 'closed') {
      this.leaveStack();
      const opener = this.opener;
      this.opener = null;
      const top = stack.at(-1);
      const reachable = !top || top.sheet().nativeElement.contains(opener);
      if (before !== 'closed' && opener?.isConnected && reachable) {
        opener.focus({ preventScroll: true });
      }
      return;
    }
    if (before === 'closed') {
      this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.enterStack();
    }
    afterNextRender(
      () => {
        this.measure();
        // Peek: on the head; expanded: on the sheet itself, so a phone keyboard does not pop up.
        if (this.state() === 'peek') this.toggle().nativeElement.focus({ preventScroll: true });
        else if (before === 'closed' || !this.body().contains(document.activeElement)) {
          this.sheet().nativeElement.focus({ preventScroll: true });
        }
      },
      { injector: this.injector },
    );
  }

  private enterStack(): void {
    const top = stack.at(-1);
    stack.push(this);
    const stacked = this.step() && !!top && top.state() === 'expanded';
    this.stacked.set(stacked);
    if (!stacked) return;
    this.under = top;
    const height = top.sheet().nativeElement.offsetHeight;
    top.covered.set(true);
    afterNextRender(() => this.takePlace(height, STEP_PX), { injector: this.injector });
  }

  private leaveStack(): void {
    const at = stack.indexOf(this);
    if (at < 0) return;
    stack.splice(at, 1);
    const under = this.under;
    this.under = undefined;
    if (!under?.covered()) return;
    const seen = this.sheet().nativeElement.offsetHeight - this.dragOffset();
    under.covered.set(false);
    if (under.state() !== 'closed') under.takePlace(seen, -STEP_PX);
  }

  /** From the height of the one that was there to its own, with its content coming from a side. */
  private takePlace(height: number, side: number): void {
    const sheet = this.sheet().nativeElement;
    if (!height || prefersReducedMotion()) return;
    const change = sheet.offsetHeight - height;
    sheet.animate?.([{ transform: `translateY(${change}px)` }, { transform: 'none' }], GLIDE);
    sheet.querySelector('.stage')?.animate?.(
      [
        { opacity: 0, transform: `translateX(${side}px)` },
        { opacity: 1, transform: 'none' },
      ],
      GLIDE,
    );
  }

  private body(): HTMLElement {
    return this.sheet().nativeElement.querySelector<HTMLElement>('.body')!;
  }

  private measure(): void {
    const peek = this.peek()?.nativeElement;
    if (!peek?.offsetHeight) return;
    const whole = this.toggle().nativeElement.offsetHeight + peek.scrollHeight;
    const most = this.sheet().nativeElement.offsetHeight;
    this.peekHeight.set(Math.min(whole, most));
    this.peekScrolls.set(whole > most + 1);
  }

  // Dragging

  /** Distance from the sheet's top position (expanded) to where it rests in `state`. */
  private restingY(state: SheetState): number {
    const height = this.sheet().nativeElement.offsetHeight;
    if (state === 'expanded') return 0;
    return state === 'peek' ? Math.max(0, height - this.peekHeight()) : height;
  }

  protected onDown(event: PointerEvent): void {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    if (this.state() === 'closed') return;
    const target = event.target as Element;
    if (!target.closest(HANDLES) || target.closest(OWN_CONTROLS)) return;
    this.gesture = { y: event.clientY, from: this.state() };
    this.pace = { y: event.clientY, at: event.timeStamp, speed: 0 };
    // The page follows the pointer, not the head: a mouse leaves it as soon as it moves.
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onCancel);
  }

  private stopListening(): void {
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onCancel);
  }

  private readonly onMove = (event: PointerEvent): void => {
    const gesture = this.gesture;
    if (!gesture) return;
    const delta = event.clientY - gesture.y;
    if (!this.dragging()) {
      if (Math.abs(delta) < DRAG_SLOP) return;
      this.dragging.set(true);
    }
    // It can only travel between fully open and fully out of sight.
    const rest = this.restingY(gesture.from);
    const closed = this.restingY('closed');
    const pull = this.guarded() && delta > 0 && gesture.from !== 'peek' ? delta * RUBBER : delta;
    this.dragOffset.set(clamp(pull, -rest, closed - rest));
    const reach = this.restingY('peek');
    if (this.collapsible() && reach > 0) {
      this.open.set(clamp(1 - (rest + this.dragOffset()) / reach, 0, 1));
    }
    const elapsed = event.timeStamp - this.pace.at;
    if (elapsed <= 0) return;
    const speed = (event.clientY - this.pace.y) / elapsed;
    this.pace = { y: event.clientY, at: event.timeStamp, speed };
  };

  private readonly onUp = (event: PointerEvent): void => {
    const gesture = this.gesture;
    this.gesture = null;
    this.stopListening();
    if (!gesture || !this.dragging()) return;
    const pulled = this.dragOffset();
    // What the finger travelled, not the little that a guarded sheet gave.
    const offset =
      this.guarded() && pulled > 0 && gesture.from !== 'peek' ? pulled / RUBBER : pulled;
    const rest = this.restingY(gesture.from);
    const reach = Math.abs(this.restingY('peek') - this.restingY('expanded'));
    let target = gesture.from;
    // Held still before letting go, it was not a flick.
    const speed = event.timeStamp - this.pace.at < FLICK_MS / 2 ? this.pace.speed : 0;
    const flick = Math.abs(speed) > FLICK && speed * offset > 0;
    if (flick || Math.abs(offset) > Math.min(DRAG_COMMIT, reach / 3)) {
      // The resting place in the direction of the drag that is nearest to where it was let go.
      const candidates = (['expanded', 'peek', 'closed'] as const).filter(
        (state) =>
          (state !== 'peek' || this.collapsible()) &&
          (offset > 0 ? this.restingY(state) > rest : this.restingY(state) < rest),
      );
      const y = rest + offset + (flick ? speed * FLICK_MS : 0);
      target = candidates.reduce<SheetState>(
        (best, state) =>
          best === gesture.from ||
          Math.abs(this.restingY(state) - y) < Math.abs(this.restingY(best) - y)
            ? state
            : best,
        gesture.from,
      );
    }
    this.endDrag();
    if (target === 'closed') this.tryClose();
    else if (target !== gesture.from) this.rest(target);
    this.settle();
  };

  private readonly onCancel = (): void => {
    this.gesture = null;
    this.stopListening();
    this.endDrag();
    this.settle();
  };

  /** Back where it was: what it shows goes back too. */
  private settle(): void {
    if (this.state() !== 'closed') this.open.set(this.state() === 'expanded' ? 1 : 0);
  }

  private endDrag(): void {
    if (!this.dragging()) return;
    this.dragging.set(false);
    this.dragOffset.set(0);
    // The click that follows the release, on whatever was under it, comes before any timer.
    const swallow = (event: Event): void => {
      event.stopPropagation();
      event.preventDefault();
    };
    const sheet = this.sheet().nativeElement;
    sheet.addEventListener('click', swallow, { capture: true });
    setTimeout(() => sheet.removeEventListener('click', swallow, { capture: true }));
  }
}
