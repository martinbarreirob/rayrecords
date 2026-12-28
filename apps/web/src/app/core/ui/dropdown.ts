import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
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
const GAP = 6;
const EDGE = 8;
/** The least a menu shrinks to in a window with no room for it, and the most it grows to. */
const MIN_HEIGHT = 120;
const MAX_HEIGHT = 420;
/** The lists that a field of the menu opens at the end of the page. */
const FIELD_LISTS = '.p-overlay, .p-select-overlay, .p-datepicker-panel';

/**
 * A button that opens a small floating menu under it (above it when there is no room). Project
 * what the button shows with `trigger` and the menu content with `panel`; an element of the menu
 * with a `data-pick` attribute closes it when pressed. The menu is moved to the end of the page
 * so no container (a panel, a dialog) can clip or cover it. Esc, a click outside or a pick closes it.
 * With `block` it is a form field: as wide as its container, painted as an input, the value on the
 * left and a mark on the right, and a menu at least as wide as the button.
 * With `popup="dialog"` it holds fields and not options: it takes the focus and as much height as
 * there is.
 * With `anchor` it has no button: it opens by itself beside that element of the page, and the owner
 * takes it away on `closed`.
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
    @use './surface';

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
      padding: 0 var(--space-4);
      justify-content: center;
      border: 0;
      border-radius: var(--radius-control);
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: var(--text-base);
      cursor: pointer;

      /* No fill: the button reads as the property itself, with a clear hover. */
      &:hover,
      &[aria-expanded='true'] {
        background: var(--control);
      }

      &.compact {
        padding: 0 var(--space-2);
      }
    }

    :host(.block) .trigger {
      justify-content: space-between;
      width: 100%;
      min-width: 0;
      background: var(--control);
      text-align: left;

      &:hover,
      &[aria-expanded='true'] {
        background: var(--control-hover);
      }
    }

    .mark {
      flex: none;
      color: var(--muted);
    }

    .panel {
      @include surface.menu;

      position: fixed;
      z-index: var(--z-menu);
      box-sizing: border-box;
      min-width: 200px;
      max-width: calc(100vw - 16px);
      overflow: auto;
      outline: none;
      --from-y: -6px;
      animation: rise-in var(--motion) var(--ease);

      /* Under the lists its fields open. */
      &.dialog {
        z-index: var(--z-popover);
      }

      /* Next to what it writes, which stays in sight. */
      &.beside {
        box-shadow: var(--float-shadow);
      }
    }

    @include bp.below(tablet) {
      .trigger {
        min-height: var(--touch-target);
      }
    }
  `,
  template: `
    @if (!anchor()) {
      <button
        #trigger
        type="button"
        [class]="buttonClass() || 'trigger'"
        [class.compact]="compact()"
        [attr.aria-haspopup]="popup()"
        [attr.aria-label]="label() || null"
        [attr.aria-expanded]="open()"
        (click)="toggle()"
      >
        <ng-content select="[trigger]" />
        @if (block()) {
          <app-icon class="mark" name="chevron-down" />
        }
      </button>
    }
    @if (open()) {
      <div
        #panel
        class="panel"
        [class.dialog]="popup() === 'dialog'"
        [class.beside]="anchor() !== null"
        [attr.role]="popup() === 'dialog' ? 'dialog' : null"
        [attr.aria-label]="popupLabel() || null"
        [attr.tabindex]="popup() === 'dialog' ? -1 : null"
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
  /** A form field: full width, with a menu as wide as the button. */
  readonly block = input(false, { transform: booleanAttribute });

  /**
   * The button's own classes in place of the bare trigger look, e.g. "btn ghost icon" for the
   * menu of a table row.
   */
  readonly buttonClass = input('');
  /** Which edge of the button the menu lines up with: its start, or its end (a button at the right). */
  readonly align = input<'start' | 'end'>('start');

  /** What opens: a menu of options, or a small dialog with fields. */
  readonly popup = input<'menu' | 'dialog'>('menu');
  /** Accessible name of that dialog. */
  readonly popupLabel = input('');

  /** What to open beside, in place of a button of its own. */
  readonly anchor = input<HTMLElement | null>(null);

  /** Emitted when the menu opens (its content may want to read something first). */
  readonly opened = output<void>();
  readonly closed = output<void>();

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
    afterNextRender(() => {
      if (this.anchor()) this.show();
    });
    // The menu lives at the end of the body, out of the way of any clipping container.
    effect((onCleanup) => {
      const panel = this.panel()?.nativeElement;
      if (!panel) return;
      if (panel.parentElement !== document.body) document.body.append(panel);
      untracked(() => {
        this.place(panel);
        if (this.popup() === 'dialog') setTimeout(() => panel.focus({ preventScroll: true }));
      });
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
      const escape = (event: KeyboardEvent) => {
        // One a field of the menu took for itself (its own list was open) is not for the menu.
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        const inside = this.panel()?.nativeElement.contains(document.activeElement);
        close();
        if (inside) this.focus();
      };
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
    this.minWidth.set(this.block() ? this.trigger()!.nativeElement.offsetWidth : null);
    this.open.set(true);
    this.opened.emit();
  }

  /**
   * Puts the menu, measured as drawn, against its button: under it, or over it when it only fits
   * there, never past the edges of the window. A menu taller than its room scrolls inside it.
   */
  private place(panel: HTMLElement): void {
    const anchor = this.anchor();
    const rect = (anchor ?? this.trigger()!.nativeElement).getBoundingClientRect();
    if (anchor && this.placeBeside(panel, rect)) return;
    const below = window.innerHeight - rect.bottom - GAP - EDGE;
    const above = rect.top - GAP - EDGE;
    // What its content asks for, whatever height it was given before, up to the most a menu takes.
    const frame = panel.offsetHeight - panel.clientHeight;
    const most =
      this.popup() === 'dialog' ? Infinity : Math.min(MAX_HEIGHT, window.innerHeight * 0.6);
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

  /** Beside an anchor, on the side with room, level with its top; `false` when there is none. */
  private placeBeside(panel: HTMLElement, rect: DOMRect): boolean {
    const right = rect.right + GAP;
    const left = rect.left - GAP - panel.offsetWidth;
    const fitsRight = right + panel.offsetWidth + EDGE <= window.innerWidth;
    if (!fitsRight && left < EDGE) return false;
    const height = window.innerHeight - 2 * EDGE;
    const wanted = Math.min(panel.scrollHeight, height);
    this.position.set({
      top: Math.max(EDGE, Math.min(rect.top, window.innerHeight - wanted - EDGE)),
      bottom: null,
      left: fitsRight ? right : left,
      height,
    });
    return true;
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
    if (!this.open()) return;
    this.open.set(false);
    this.position.set(null);
    this.closed.emit();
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
    // The list of a field of the menu (a select, a calendar) is drawn at the end of the page too.
    if (target instanceof Element && target.closest(FIELD_LISTS)) {
      return;
    }
    this.close();
  };

  protected picked(event: Event): void {
    if ((event.target as HTMLElement).closest('[data-pick]')) this.close();
  }
}
