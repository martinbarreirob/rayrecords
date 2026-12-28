import { NgTemplateOutlet } from '@angular/common';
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
import { BottomSheet, type SheetState } from './bottom-sheet';
import { Icon } from './icon';
import { ScrollFade } from './scroll-fade';
import { ScrollMore } from './scroll-more';
import { injectIsPhone, prefersReducedMotion } from './viewport';

/** What Tab stops at inside the modal. */
const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select, a[href], [tabindex]:not([tabindex="-1"])';
/** How long it takes to fade out: `--motion`. */
const LEAVE_MS = 200;
/** How long the sheet takes to go down: `--motion-slow`. */
const SHEET_LEAVE_MS = 300;

/**
 * The frame of something opened to be read or edited: a modal in the middle of the screen on a
 * desktop and a sheet that rises from the bottom on a phone, with the same projected content.
 * Escape, a click outside or dragging the sheet down close it, and so does `close()`. It takes the
 * focus (or the first `[data-autofocus]` inside does), keeps Tab inside and gives the focus back.
 * The owner draws it while it is open: `closing` says it starts to leave, `closed` that it is gone.
 *
 * `--modal-width` and `--modal-height` set its size; with no height it is as tall as its content.
 * With `heading` it draws the title and its cross, pads the content, which scrolls between them and
 * the foot, and puts at the foot what is projected with `foot`.
 */
@Component({
  selector: 'app-card-modal',
  imports: [NgTemplateOutlet, BottomSheet, Icon, ScrollFade, ScrollMore],
  host: { '(document:keydown.escape)': 'escape($event)' },
  styles: `
    @use './modal';

    .backdrop {
      @include modal.backdrop(var(--z-overlay));

      align-items: center;
      padding: var(--space-6);
      animation: fade-in var(--motion) var(--ease);
    }

    .panel {
      @include modal.panel(var(--modal-width, 640px));

      height: var(--modal-height, auto);
      max-height: 100%;
      overflow: hidden;
      outline: 0;
      animation: pop-in var(--motion) var(--ease);
    }

    .leaving {
      pointer-events: none;
      animation: fade-out var(--motion) var(--ease) forwards;

      .panel {
        animation: pop-out var(--motion) var(--ease) forwards;
      }
    }

    .modal-body {
      display: contents;
    }

    .head {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      padding: 24px 18px 8px 28px;

      h2 {
        font-size: var(--text-xl);
        line-height: 28px;
      }
    }

    .framed {
      display: block;
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 8px 28px 28px;
    }

    .foot {
      flex: none;
      padding: 16px 28px 24px;
      border-top: 1px solid var(--line);

      &:not(:has(*)) {
        display: none;
      }
    }

    /* The sheet has a maximum height: its content scrolls whole. */
    .sheet-body {
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      scroll-padding-block: var(--space-6);
      /* The line being written is never dimmed. */
      mask-image: none;

      .head {
        padding: 0 var(--space-4) var(--space-2);
      }

      .framed {
        overflow: visible;
        padding: var(--space-1) var(--space-4) var(--space-4);
      }

      .foot {
        padding: 0 var(--space-4) var(--space-4);
        border-top: 0;
      }
    }

    .sheet-body.short {
      padding-bottom: env(safe-area-inset-bottom, 0px);
    }

    .sheet-more {
      padding-block: var(--space-1) calc(var(--space-2) + env(safe-area-inset-bottom, 0px));
    }
  `,
  template: `
    <ng-template #content>
      @if (heading()) {
        <header class="head">
          <h2>{{ heading() }}</h2>
          @if (!phone()) {
            <button
              type="button"
              class="btn ghost icon sm"
              aria-label="Cerrar"
              title="Cerrar (Esc)"
              (click)="close()"
            >
              <app-icon name="x" />
            </button>
          }
        </header>
      }
      <div class="modal-body" [class.framed]="heading()"><ng-content /></div>
      @if (heading()) {
        <footer class="foot"><ng-content select="[foot]" /></footer>
      }
    </ng-template>

    @if (phone()) {
      <app-bottom-sheet [label]="label()" [collapsible]="false" bare [(state)]="sheet">
        <div class="sheet-body" [class.short]="short()" appScrollFade #fade="scrollFade">
          <ng-container *ngTemplateOutlet="content" />
        </div>
        <!-- A question or a short form leaves no room for what tells there is more. -->
        @if (role() === 'dialog' && !short()) {
          <app-scroll-more class="sheet-more" [of]="fade" />
        }
      </app-bottom-sheet>
    } @else {
      <div
        class="backdrop"
        [class.leaving]="leaving()"
        (mousedown)="pressBackdrop($event)"
        (click)="clickBackdrop($event)"
      >
        <div
          #panel
          class="panel"
          aria-modal="true"
          tabindex="-1"
          [attr.role]="role()"
          [attr.aria-label]="label()"
          (keydown.tab)="keepTab($event)"
          (keydown.shift.tab)="keepTab($event)"
        >
          <ng-container *ngTemplateOutlet="content" />
        </div>
      </div>
    }
  `,
})
export class CardModal {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Its accessible name. */
  readonly label = input.required<string>();
  /** Its title, when it is drawn here and not by the content. */
  readonly heading = input('');
  /** `alertdialog` for a question that has to be answered. */
  readonly role = input<'dialog' | 'alertdialog'>('dialog');

  /** A few fields that always fit on a phone: the sheet is only as tall as them. */
  readonly short = input(false, { transform: booleanAttribute });
  /** Something is typed in it: a click outside, on a computer, no longer closes it. */
  readonly guarded = input(false);

  readonly closing = output<void>();
  readonly closed = output<void>();

  protected readonly phone = injectIsPhone();
  protected readonly sheet = signal<SheetState>('expanded');
  protected readonly leaving = signal(false);
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private leaveTimer: ReturnType<typeof setTimeout> | undefined;
  /** The press that ends in a click on the backdrop started on it too (not a selection dragged out). */
  private pressedOutside = false;

  constructor() {
    // The sheet closes by itself with a drag, its backdrop or Escape.
    effect(() => {
      if (this.sheet() !== 'closed') return;
      untracked(() => this.leave(SHEET_LEAVE_MS));
    });
    const opener = document.activeElement;
    afterNextRender(() => {
      const first = this.host.nativeElement.querySelector<HTMLElement>('[data-autofocus]');
      // The sheet takes the focus for itself as it opens: a field inside asks for it afterwards.
      if (this.phone()) setTimeout(() => first?.focus());
      else (first ?? this.panel()?.nativeElement)?.focus({ preventScroll: true });
    });
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.leaveTimer);
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    });
  }

  close(): void {
    if (this.leaving() || this.sheet() === 'closed') return;
    if (this.phone()) {
      this.sheet.set('closed');
      return;
    }
    this.leaving.set(true);
    this.leave(LEAVE_MS);
  }

  /** Says that it starts to leave and, once it is out of sight, that it is gone. */
  private leave(duration: number): void {
    this.closing.emit();
    if (prefersReducedMotion()) this.closed.emit();
    else this.leaveTimer = setTimeout(() => this.closed.emit(), duration);
  }

  /** With the focus inside, or lost to the page; a menu inside that uses the key stops it first. */
  protected escape(event: Event): void {
    const target = event.target as Node;
    if (event.defaultPrevented) return;
    if (target !== document.body && !this.host.nativeElement.contains(target)) return;
    event.preventDefault();
    this.close();
  }

  /** Tab goes round the modal and never reaches the page behind it. */
  protected keepTab(event: Event): void {
    const panel = this.panel()?.nativeElement;
    const stops = [...(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(
      (element) => !element.closest('[hidden]'),
    );
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last) return;
    const back = (event as KeyboardEvent).shiftKey;
    const active = document.activeElement;
    if (back ? active === first || active === panel : active === last) {
      event.preventDefault();
      (back ? last : first).focus();
    }
  }

  protected pressBackdrop(event: Event): void {
    this.pressedOutside = event.target === event.currentTarget;
  }

  /** The second click of a double click that opened it does not close it. */
  protected clickBackdrop(event: MouseEvent): void {
    if (this.guarded()) return;
    if (this.pressedOutside && event.target === event.currentTarget && event.detail < 2) {
      this.close();
    }
  }
}
