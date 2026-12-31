import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { Icon } from './icon';

let nextId = 0;
/** Room left between the bubble and its icon, and between the bubble and the window's edges. */
const GAP = 6;
const MARGIN = 8;

/**
 * A small "i" next to a label that explains it. The text shows in a bubble while the pointer is
 * over the icon or over the label's own text (the tip's parent element, which should be no wider
 * than its text), never over the field; a click or a tap toggles it (touch screens have no hover).
 *
 * The bubble goes to the browser's top layer (a manual popover) and is placed by hand next to the
 * icon, above it or, without room, below: that way no dialog header and no scrolling box can cover
 * or clip it. `class="start"` or `class="end"` line it up with the icon's left or right edge.
 *
 * The icon is not a button on purpose: inside a label a button would be the control the label
 * stands for, so hovering or clicking anywhere on the field would reach it. It is left out of the
 * tab order, so Tab goes from one field straight to the next. The bubble is its description, so a
 * screen reader reads it with the icon.
 */
@Component({
  selector: 'app-info-tip',
  imports: [Icon],
  host: { '(keydown.escape)': 'close()' },
  styles: `
    :host {
      display: inline-flex;
      vertical-align: middle;
    }

    .trigger {
      display: inline-flex;
      padding: 2px;
      border-radius: var(--radius-pill);
      color: var(--muted);
      font-size: var(--text-base);
      cursor: help;
    }

    /* As wide as a finger, without taking more room. */
    @media (pointer: coarse) {
      .trigger {
        position: relative;

        &::after {
          content: '';
          position: absolute;
          inset: -10px;
        }
      }
    }

    .trigger:hover,
    .trigger.on {
      color: var(--text);
    }

    .bubble {
      position: fixed;
      z-index: var(--z-menu);
      inset: auto;
      width: max-content;
      max-width: min(260px, calc(100vw - 16px));
      margin: 0;
      padding: var(--space-2) var(--space-3);
      overflow: visible;
      border: 0;
      border-radius: var(--radius-sm);
      background: var(--text);
      color: var(--bg);
      font-size: var(--text-xs);
      font-weight: 400;
      line-height: 1.4;
      text-align: left;
      white-space: normal;
      visibility: hidden;
      pointer-events: none;
    }

    .bubble.open {
      visibility: visible;
    }
  `,
  template: `
    <span
      #trigger
      class="trigger"
      role="button"
      tabindex="-1"
      [class.on]="shown()"
      [attr.aria-label]="'Qué es: ' + label()"
      [attr.aria-describedby]="id"
      [attr.aria-expanded]="shown()"
      (click)="toggle($event)"
      (blur)="close()"
    >
      <app-icon name="info-circle" />
    </span>
    <span #bubble class="bubble" popover="manual" role="tooltip" [id]="id" [class.open]="shown()">{{
      text()
    }}</span>
  `,
})
export class InfoTip {
  /** What is being explained, for the name of the icon ("Qué es: Mínimo"). */
  readonly label = input.required<string>();
  /** The explanation. */
  readonly text = input.required<string>();

  protected readonly id = `info-tip-${nextId++}`;
  /** Pointer over the label's text or the icon. */
  private readonly hovered = signal(false);
  /** Opened by a click or a tap; it stays until another one, Escape or leaving the icon. */
  protected readonly pinned = signal(false);
  protected readonly shown = computed(() => this.hovered() || this.pinned());

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly trigger = viewChild.required<ElementRef<HTMLElement>>('trigger');
  private readonly bubble = viewChild.required<ElementRef<HTMLElement>>('bubble');

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const area = this.host.parentElement ?? this.host;
      const enter = () => this.hover(true);
      const leave = () => this.hover(false);
      area.addEventListener('mouseenter', enter);
      area.addEventListener('mouseleave', leave);
      destroyRef.onDestroy(() => {
        area.removeEventListener('mouseenter', enter);
        area.removeEventListener('mouseleave', leave);
        this.hide();
      });
    });
  }

  protected hover(over: boolean): void {
    this.hovered.set(over);
    this.sync();
  }

  /** Inside a label a click would also go to its field: the tip keeps it. */
  protected toggle(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.pinned.update((pinned) => !pinned);
    this.sync();
  }

  protected close(): void {
    this.pinned.set(false);
    this.sync();
  }

  /** Puts the bubble up or takes it down to match `shown`. */
  protected sync(): void {
    if (this.shown()) this.show();
    else this.hide();
  }

  private show(): void {
    const bubble = this.bubble().nativeElement;
    try {
      if (!bubble.matches(':popover-open')) bubble.showPopover();
    } catch {
      // A browser without popovers still shows it, fixed over the page.
    }
    this.place(bubble);
  }

  private hide(): void {
    const bubble = this.bubble().nativeElement;
    try {
      if (bubble.matches(':popover-open')) bubble.hidePopover();
    } catch {
      // Nothing to take down.
    }
  }

  /** Next to the icon, above it if there is room and below if not, and always inside the window. */
  private place(bubble: HTMLElement): void {
    const icon = this.trigger().nativeElement.getBoundingClientRect();
    const width = bubble.offsetWidth;
    const height = bubble.offsetHeight;
    const classes = this.host.classList;
    let left = classes.contains('start')
      ? icon.left
      : classes.contains('end')
        ? icon.right - width
        : icon.left + icon.width / 2 - width / 2;
    left = Math.max(MARGIN, Math.min(left, window.innerWidth - width - MARGIN));
    const above = icon.top - GAP - height;
    const top = above >= MARGIN ? above : icon.bottom + GAP;
    bubble.style.left = `${left}px`;
    bubble.style.top = `${top}px`;
  }
}
