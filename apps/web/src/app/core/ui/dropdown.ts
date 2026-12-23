import {
  Component,
  DestroyRef,
  ElementRef,
  booleanAttribute,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Icon } from './icon';

/** Space between the button and its menu, and between the menu and the edge of the window. */
const GAP = 4;
const EDGE = 8;
/** The least a menu shrinks to in a window with no room for it, and the most it grows to. */
const MIN_HEIGHT = 120;
const MAX_HEIGHT = 420;

/**
 * A button that opens a small floating menu under it (above it when there is no room). Project
 * what the button shows with `trigger` and the menu content with `panel`; an element of the menu
 * with a `data-pick` attribute closes it when pressed. The menu is moved to the end of the page
 * so no container (a panel, a dialog) can clip or cover it. Esc, a click outside or a pick closes it.
 * With `block` it is a form field: as wide as its container, bordered as an input, the value on the
 * left and a mark on the right, and a menu at least as wide as the button.
 */
@Component({
  selector: 'app-dropdown',
  imports: [Icon],
  host: {
    '[class.block]': 'block()',
    '(keydown.escape)': 'escape($event)',
  },
  styles: `
    @use './breakpoints' as bp;

    :host {
      display: inline-flex;
    }

    :host(.block) {
      display: flex;
      min-width: 0;
    }

    .trigger {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-height: var(--control-height);
      max-width: 100%;
      padding: 0 var(--space-3);
      justify-content: center;
      border: 0;
      border-radius: var(--radius-control);
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: var(--text-sm);
      cursor: pointer;

      /* No border: the button reads as the property itself, with a clear hover. */
      &:hover,
      &[aria-expanded='true'] {
        background: var(--row-hover);
      }

      &.compact {
        padding: 0 var(--space-2);
      }
    }

    :host(.block) .trigger {
      justify-content: space-between;
      width: 100%;
      min-width: 0;
      border: 1px solid var(--line);
      background: var(--surface);
      text-align: left;

      &:hover,
      &[aria-expanded='true'] {
        background: var(--row-hover);
      }

      &:focus-visible {
        outline: none;
        border-color: var(--accent);
      }
    }

    .mark {
      flex: none;
      color: var(--muted);
    }

    .panel {
      position: fixed;
      z-index: var(--z-menu);
      box-sizing: border-box;
      min-width: 200px;
      max-width: calc(100vw - 16px);
      padding: var(--space-1);
      overflow: auto;
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      background: var(--surface);
      box-shadow: var(--shadow-lg);
    }

    @include bp.below(tablet) {
      .trigger {
        min-height: var(--touch-target);
      }
    }
  `,
  template: `
    <button
      #trigger
      type="button"
      [class]="buttonClass() || 'trigger'"
      [class.compact]="compact()"
      aria-haspopup="true"
      [attr.aria-label]="label() || null"
      [attr.aria-expanded]="open()"
      (click)="toggle()"
    >
      <ng-content select="[trigger]" />
      @if (block()) {
        <app-icon class="mark" name="chevron-down" />
      }
    </button>
    @if (open()) {
      <div
        #panel
        class="panel"
        [style.visibility]="position() ? null : 'hidden'"
        [style.top.px]="position()?.top"
        [style.bottom.px]="position()?.bottom"
        [style.left.px]="position()?.left"
        [style.min-width.px]="minWidth()"
        [style.max-height.px]="position()?.height"
        (click)="picked($event)"
      >
        <ng-content select="[panel]" />
      </div>
    }
  `,
})
export class Dropdown {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Accessible name of the button (when what it shows is only an icon). */
  readonly label = input('');
  /** Less padding, for a button that only holds an icon or a swatch. */
  readonly compact = input(false);
  /** A form field: full width, bordered, with a menu as wide as the button. */
  readonly block = input(false, { transform: booleanAttribute });

  /**
   * The button's own classes in place of the bare trigger look, e.g. "btn ghost icon" for the
   * menu of a table row.
   */
  readonly buttonClass = input('');
  /** Which edge of the button the menu lines up with: its start, or its end (a button at the right). */
  readonly align = input<'start' | 'end'>('start');

  /** Emitted when the menu opens (its content may want to read something first). */
  readonly opened = output<void>();

  protected readonly open = signal(false);
  /** Where the menu goes, once it has been drawn and measured; until then it is not shown. */
  protected readonly position = signal<{
    top: number | null;
    bottom: number | null;
    left: number;
    height: number;
  } | null>(null);
  /** A `block` menu is at least as wide as its button. */
  protected readonly minWidth = signal<number | null>(null);

  private readonly trigger = viewChild<ElementRef<HTMLElement>>('trigger');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');

  constructor() {
    // The menu lives at the end of the body, out of the way of any clipping container.
    effect((onCleanup) => {
      const panel = this.panel()?.nativeElement;
      if (!panel) return;
      if (panel.parentElement !== document.body) document.body.append(panel);
      untracked(() => this.place(panel));
      // Options that arrive with the menu open change its size: it is placed again.
      if (typeof ResizeObserver !== 'function') return;
      const observer = new ResizeObserver(() => this.place(panel));
      observer.observe(panel);
      onCleanup(() => observer.disconnect());
    });
    // The page is listened to only while the menu is open.
    effect((onCleanup) => {
      if (!this.open()) return;
      const close = () => this.close();
      const escape = (event: KeyboardEvent) => event.key === 'Escape' && close();
      document.addEventListener('pointerdown', this.outside);
      document.addEventListener('keydown', escape);
      window.addEventListener('resize', close);
      onCleanup(() => {
        document.removeEventListener('pointerdown', this.outside);
        document.removeEventListener('keydown', escape);
        window.removeEventListener('resize', close);
      });
    });
    // Angular removes the host, not a panel that was moved out of it.
    inject(DestroyRef).onDestroy(() => this.panel()?.nativeElement.remove());
  }

  protected toggle(): void {
    if (this.open()) {
      this.close();
      return;
    }
    const button = this.trigger()!.nativeElement;
    this.minWidth.set(this.block() ? button.offsetWidth : null);
    this.open.set(true);
    this.opened.emit();
  }

  /**
   * Puts the menu, measured as drawn, against its button: under it, or over it when it only fits
   * there, never past the edges of the window. A menu taller than its room scrolls inside it.
   */
  private place(panel: HTMLElement): void {
    const rect = this.trigger()!.nativeElement.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - GAP - EDGE;
    const above = rect.top - GAP - EDGE;
    // What its content asks for, whatever height it was given before, up to the most a menu takes.
    const frame = panel.offsetHeight - panel.clientHeight;
    const most = Math.min(MAX_HEIGHT, window.innerHeight * 0.6);
    const wanted = Math.min(panel.scrollHeight + frame, most);
    const up = wanted > below && above > below;
    this.position.set({
      top: up ? null : rect.bottom + GAP,
      bottom: up ? window.innerHeight - rect.top + GAP : null,
      left: Math.max(
        EDGE,
        Math.min(
          this.align() === 'end' ? rect.right - panel.offsetWidth : rect.left,
          window.innerWidth - panel.offsetWidth - EDGE,
        ),
      ),
      // The room there is, not what the content takes now: it may grow with the menu open.
      height: Math.min(most, Math.max(MIN_HEIGHT, up ? above : below)),
    });
  }

  /** Opens the menu from outside (a keyboard shortcut); already open, it stays. */
  show(): void {
    if (!this.open()) this.toggle();
  }

  /** Gives the focus back to the button, once what had it in the menu is gone. */
  focus(): void {
    this.trigger()?.nativeElement.focus({ preventScroll: true });
  }

  close(): void {
    this.open.set(false);
    this.position.set(null);
  }

  protected escape(event: Event): void {
    if (!this.open()) return;
    // The menu closes and the key goes no further (a side panel around it would close too).
    event.stopPropagation();
    this.close();
  }

  private readonly outside = (event: Event): void => {
    const target = event.target as Node;
    if (this.host.nativeElement.contains(target) || this.panel()?.nativeElement.contains(target)) {
      return;
    }
    this.close();
  };

  protected picked(event: Event): void {
    if ((event.target as HTMLElement).closest('[data-pick]')) this.close();
  }
}
