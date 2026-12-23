import { Component, effect, input, output, signal } from '@angular/core';
import { Icon } from './icon';
import type { IconName } from './tabler-icons.generated';

/** How long a notice stays on screen. */
export const TOAST_MS = 8_000;

/**
 * A notice that floats at the bottom of the screen, centred, and goes away by itself: a dark pill
 * with a check, the projected text and an X. The count waits while the pointer or the focus is on
 * it, and starts again when they leave. The host is always in the page as a live region, so a screen
 * reader announces the notice when it appears. Closing (the X or the count) emits `closed`; the page
 * then clears `notice`. A page can place it elsewhere by styling the host.
 */
@Component({
  selector: 'app-toast',
  imports: [Icon],
  host: {
    role: 'status',
    '(mouseenter)': 'held.set(true)',
    '(mouseleave)': 'held.set(false)',
    '(focusin)': 'held.set(true)',
    '(focusout)': 'held.set(false)',
  },
  styles: `
    :host {
      position: fixed;
      bottom: calc(var(--space-4) + env(safe-area-inset-bottom, 0px));
      left: 50%;
      z-index: var(--z-toast);
      width: max-content;
      max-width: calc(100% - 2 * var(--page-gutter));
      translate: -50% 0;
    }

    .toast {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
      border-radius: var(--radius-pill);
      background: var(--text);
      color: var(--bg);
      box-shadow: var(--shadow-lg);
      font-size: var(--text-sm);
      animation: toast-in 0.2s ease-out;
    }

    @keyframes toast-in {
      from {
        opacity: 0;
        translate: 0 8px;
      }
    }

    .check {
      flex: none;
      font-size: var(--text-lg);
    }

    .body {
      display: flex;
      flex: 1 1 auto;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1) var(--space-3);
      min-width: 0;
    }

    .close {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      padding: 0;
      border: 0;
      border-radius: var(--radius-pill);
      background: transparent;
      color: inherit;
      font-size: 16px;
      cursor: pointer;

      &:hover {
        background: color-mix(in srgb, var(--bg) 18%, transparent);
      }

      &:focus-visible {
        outline: 2px solid var(--bg);
        outline-offset: 1px;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .toast {
        animation: none;
      }
    }

    /* A phone: across the width, with a target a finger can hit. */
    @media (width <= 767px) {
      :host {
        right: var(--page-gutter);
        left: var(--page-gutter);
        width: auto;
        max-width: none;
        translate: none;
      }

      .toast {
        border-radius: var(--radius-lg);
      }

      .close {
        width: var(--touch-target);
        height: var(--touch-target);
      }
    }
  `,
  template: `
    @if (notice()) {
      <div class="toast">
        <app-icon [name]="icon()" class="check" />
        <div class="body"><ng-content /></div>
        <button type="button" class="close" aria-label="Cerrar aviso" (click)="close()">
          <app-icon name="x" />
        </button>
      </div>
    }
  `,
})
export class Toast {
  /** What the notice is about: it shows while set, and a new value starts the count again. */
  readonly notice = input<unknown>(null);
  readonly duration = input(TOAST_MS);
  /** The icon before the text: a check by default; a refusal shows another. */
  readonly icon = input<IconName>('check');
  /** The X was pressed (`'button'`: the page may move the focus) or the time ran out. */
  readonly closed = output<'button' | 'time'>();

  protected readonly held = signal(false);

  constructor() {
    effect((onCleanup) => {
      if (!this.notice() || this.held()) return;
      const timer = setTimeout(() => this.closed.emit('time'), this.duration());
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected close(): void {
    this.held.set(false);
    this.closed.emit('button');
  }
}
