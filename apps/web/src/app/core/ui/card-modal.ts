import { NgTemplateOutlet } from '@angular/common';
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
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { BottomSheet, STEP_PX, type SheetState } from './bottom-sheet';
import { Icon } from './icon';
import type { IconName } from './tabler-icons.generated';
import { LossQuestion } from './loss-question';
import { ScrollFade } from './scroll-fade';
import { ScrollMore } from './scroll-more';
import { GLIDE } from './smooth-height';
import { injectIsPhone, prefersReducedMotion } from './viewport';

/** What Tab stops at inside the modal. */
const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select, a[href], [tabindex]:not([tabindex="-1"])';
/** How long it takes to fade out: `--motion`. */
const LEAVE_MS = 200;
/** How long the sheet takes to go down: `--motion-slow`. */
const SHEET_LEAVE_MS = 300;

/** The ones open, the last one over the rest. */
const layers = signal<readonly CardModal[]>([]);

/**
 * The frame of everything that is opened to be read or edited, and the only one: a sheet that rises
 * from the bottom on a phone and a dialog in the middle of the screen on a computer, with the same
 * projected content. It shows while `open` (always, when its owner draws it with `@if`): `closing`
 * says it starts to leave and `closed` that it is gone, when it is somebody here who closes it.
 *
 * **Head and buttons.** With `heading` it draws the title, and pads and scrolls the content under it.
 * With `saveLabel` it draws the button that saves, which sends the form `saveForm` (or tells it with
 * `confirmed`): a tick in the bar of the sheet, and «Cancelar» and the button at the foot of the
 * dialog. One that does something else (`saveWide`, or a `danger` one) keeps its words on a phone, at
 * the foot. Any other button is projected with `foot`. `error` shows what went wrong.
 *
 * **A question.** With `role="alertdialog"` it is only its title, a line and two answers.
 *
 * **One sheet, several states.** To go from reading to editing, the owner changes the content, the
 * heading and the buttons, and never opens another one: `back` puts the arrow that goes back
 * (`backed`), and the sheet grows or shrinks to what it holds.
 *
 * One opened from another (a new supplier while a product is written) takes its place on a phone, with
 * the arrow too, and gives it back; on a computer it is a dialog over the other.
 *
 * **What is written is not lost.** Once something is typed in it (or while `guarded`, when the owner
 * knows better) a drag, a press outside, Escape or the cross ask first. `[guarded]="false"` is for
 * what saves itself. While `locked` (something is on its way) nothing closes it.
 *
 * It takes the focus (or the first `[data-autofocus]` inside does, `shown` tells when), keeps Tab
 * inside and gives the focus back. `width` is that of the dialog. One inside another, or with
 * `detached`, moves to the end of the page, so nothing around it clips it.
 */
@Component({
  selector: 'app-card-modal',
  imports: [NgTemplateOutlet, BottomSheet, Icon, LossQuestion, ScrollFade, ScrollMore],
  host: {
    '(document:keydown.escape)': 'escape($event)',
    '(input)': 'touched.set(true)',
    '(change)': 'touched.set(true)',
    '[style.--modal-width]': "width() ? width() + 'px' : null",
    '[style.--layer]': 'layer()',
  },
  styles: `
    @use './modal';

    /* It is only what it opens: closed, it takes no gap of the row it is in. */
    :host {
      display: contents;
    }

    .backdrop {
      @include modal.backdrop(calc(var(--z-overlay) + var(--layer, 0)));

      align-items: center;
      padding: max(var(--space-6), var(--safe-top)) max(var(--space-6), var(--safe-right))
        max(var(--space-6), var(--safe-bottom)) max(var(--space-6), var(--safe-left));
      animation: fade-in var(--motion) var(--ease);
    }

    .panel {
      @include modal.panel(var(--modal-width, 640px));

      position: relative;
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

    /* All but the question over it. */
    .whole {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-height: 0;
    }

    .modal-body {
      display: contents;
    }

    .head {
      display: flex;
      flex: none;
      align-items: center;
      gap: var(--space-2);
      padding: 24px 18px 8px 28px;

      h2,
      .titles {
        flex: 1 1 auto;
        min-width: 0;
      }

      h2 {
        font-size: var(--text-xl);
        line-height: 28px;
      }

      .back {
        margin-left: -10px;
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

      .btn.primary {
        --control-height: var(--control-height-lg);
      }
    }

    .question {
      padding-top: 0;
      border-top: 0;
    }

    /* On a phone. */
    .sheet-bar > h2 {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      line-height: 22px;
      text-wrap: balance;
      white-space: normal;
    }

    .titles p {
      margin: 0;
      color: var(--muted);
      line-height: 20px;
    }

    .titled {
      display: flex;

      .titles {
        flex: 1 1 auto;
        min-width: 0;
      }

      h2 {
        font-size: var(--text-xl);
        line-height: 26px;
        overflow-wrap: anywhere;
      }
    }

    .sheet-body {
      flex: 0 1 auto;
      min-height: 0;
      /* Down only: nothing in a sheet may move it sideways. */
      overflow: hidden auto;
      overscroll-behavior: contain;
      scroll-padding-block: var(--space-6);
      /* The line being written is never dimmed. */
      mask-image: none;

      .framed {
        overflow: visible;
        padding: var(--space-1) var(--space-4) 0;
      }

      /* What scrolls goes on under the home indicator and ends over it, unless a foot is there. */
      padding-bottom: var(--foot-gap);

      ~ .sheet-more {
        bottom: var(--foot-gap);
      }

      &:has(~ .sheet-foot *) {
        padding-bottom: var(--space-4);

        ~ .sheet-more {
          bottom: 0;
        }
      }
    }

    .whole > .alert {
      flex: none;
      margin: 0 var(--space-4) var(--space-3);
    }

    /* Over the end of the content: it takes no room when there is no more. */
    .sheet-more {
      position: relative;
      z-index: 1;
      align-items: flex-end;
      height: 0;
      min-height: 0;
      padding-bottom: 0;
    }

    /* Nor over what is being written, or what is suggested for it. */
    .whole:has(:is(input:not([type='checkbox'], [readonly]), textarea):focus) > .sheet-more {
      display: none;
    }

    .sheet-title {
      padding: 0 var(--space-4) var(--space-2);
      font-size: var(--text-xl);
      line-height: 28px;
    }

    .sheet-foot {
      display: flex;
      flex: none;
      flex-direction: column;
      gap: var(--space-2);
      padding: var(--space-2) var(--space-4) var(--foot-gap);

      &:not(:has(*)) {
        display: none;
      }

      /* Also the projected ones. */
      --control-height: 50px;
    }
  `,
  template: `
    <ng-template #content><ng-content /></ng-template>
    <ng-template #foot><ng-content select="[foot]" /></ng-template>
    <ng-template #titles>
      @if (subheading()) {
        <div class="titles">
          <h2>{{ heading() }}</h2>
          <p class="num">{{ subheading() }}</p>
        </div>
      } @else {
        <h2>{{ heading() }}</h2>
      }
    </ng-template>
    <ng-template #ask>
      <app-loss-question
        [loss]="loss()"
        [discardLabel]="discardLabel()"
        [stayLabel]="stayLabel()"
        (discarded)="discard()"
        (stayed)="asking.set('')"
      />
    </ng-template>
    <ng-template #save>
      <button
        [type]="saveForm() ? 'submit' : 'button'"
        class="btn"
        [class.primary]="saveTone() === 'primary'"
        [class.danger]="saveTone() === 'danger'"
        [class.icon]="tick()"
        [attr.form]="saveForm() || null"
        [attr.aria-label]="tick() ? saveLabel() : null"
        [attr.data-autofocus]="focused() === 'save' ? '' : null"
        [disabled]="saveDisabled()"
        (click)="saveForm() || confirmed.emit()"
      >
        @if (tick()) {
          <app-icon name="check" />
        } @else {
          @if (saveIcon(); as icon) {
            <app-icon [name]="icon" />
          }
          {{ saveLabel() }}
        }
      </button>
    </ng-template>
    <ng-template #cancel>
      @if (cancelLabel()) {
        <button
          type="button"
          class="btn"
          [attr.data-autofocus]="focused() === 'cancel' ? '' : null"
          [disabled]="locked()"
          (click)="back() ? stepBack() : close()"
        >
          {{ cancelLabel() }}
        </button>
      }
    </ng-template>
    <ng-template #cross>
      <button
        type="button"
        class="btn icon"
        [class.ghost]="!phone()"
        [class.sm]="!phone()"
        aria-label="Cerrar"
        [title]="phone() ? '' : 'Cerrar (Esc)'"
        [disabled]="locked()"
        (click)="leaveIfFree()"
      >
        <app-icon name="x" />
      </button>
    </ng-template>
    <ng-template #arrow>
      <button
        type="button"
        class="btn icon back"
        [class.ghost]="!phone()"
        [class.sm]="!phone()"
        aria-label="Volver"
        [disabled]="locked()"
        (click)="stepBack()"
      >
        <app-icon name="chevron-left" />
      </button>
    </ng-template>

    @if (present()) {
      @if (phone()) {
        <app-bottom-sheet
          [label]="name()"
          [collapsible]="false"
          bare
          [step]="role() === 'dialog'"
          [guarded]="held()"
          [ownEscape]="false"
          (refused)="refuse()"
          [(state)]="sheet"
        >
          <div class="whole" [attr.inert]="asking() ? '' : null">
            @if (heading() && role() === 'dialog') {
              <header class="sheet-bar" [class.titled]="subheading()">
                @if (back() || stacked()) {
                  <ng-container *ngTemplateOutlet="arrow" />
                } @else if (tick()) {
                  <ng-container *ngTemplateOutlet="cross" />
                } @else if (!subheading()) {
                  <span></span>
                }
                <ng-container *ngTemplateOutlet="titles" />
                @if (tick()) {
                  <ng-container *ngTemplateOutlet="save" />
                } @else if (stacked()) {
                  <span></span>
                } @else {
                  <ng-container *ngTemplateOutlet="cross" />
                }
              </header>
            } @else if (heading()) {
              <h2 class="sheet-title">{{ heading() }}</h2>
            }
            <!-- Out of what scrolls: the button that saves is over it, and the form may be at its end. -->
            @if (error()) {
              <p class="alert" role="alert" [attr.id]="errorId() || null">{{ error() }}</p>
            }
            <div #body class="sheet-body" appScrollFade #fade="scrollFade">
              <div class="modal-body" [class.framed]="heading()">
                <ng-container *ngTemplateOutlet="content" />
              </div>
            </div>
            <!-- A question or a short form leaves no room for what tells there is more. -->
            @if (role() === 'dialog' && !short()) {
              <app-scroll-more class="sheet-more" over [of]="fade" />
            }
            <footer class="sheet-foot">
              <ng-container *ngTemplateOutlet="foot" />
              @if (saveLabel() && !tick()) {
                <ng-container *ngTemplateOutlet="save" />
                <!-- A question has no bar with a cross: its two answers, one over the other. -->
                @if (role() === 'alertdialog') {
                  <ng-container *ngTemplateOutlet="cancel" />
                }
              }
            </footer>
          </div>
          @if (asking()) {
            <ng-container *ngTemplateOutlet="ask" />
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
            [attr.aria-label]="name()"
            (keydown.tab)="keepTab($event)"
            (keydown.shift.tab)="keepTab($event)"
          >
            <div class="whole" [attr.inert]="asking() ? '' : null">
              @if (heading()) {
                <header class="head">
                  @if (back()) {
                    <ng-container *ngTemplateOutlet="arrow" />
                  }
                  <ng-container *ngTemplateOutlet="titles" />
                  <ng-container *ngTemplateOutlet="cross" />
                </header>
              }
              <div #body class="modal-body" [class.framed]="heading()">
                <ng-container *ngTemplateOutlet="content" />
              </div>
              @if (heading()) {
                <footer
                  class="foot"
                  [class.dialog-foot]="saveLabel() || error()"
                  [class.question]="role() === 'alertdialog'"
                >
                  @if (error()) {
                    <p class="alert" role="alert" [attr.id]="errorId() || null">{{ error() }}</p>
                  }
                  <ng-container *ngTemplateOutlet="foot" />
                  @if (saveLabel()) {
                    <ng-container *ngTemplateOutlet="cancel" />
                    <ng-container *ngTemplateOutlet="save" />
                  }
                </footer>
              }
            </div>
            @if (asking()) {
              <ng-container *ngTemplateOutlet="ask" />
            }
          </div>
        </div>
      }
    }
  `,
})
export class CardModal {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly open = input(true);
  /** Its accessible name, when it is not its heading. */
  readonly label = input('');
  /** Its title, when it is drawn here and not by the content. */
  readonly heading = input('');
  /** A line under the title, which then goes at the left on a phone too: what it opens is something. */
  readonly subheading = input('');
  /** `alertdialog` for a question that has to be answered. */
  readonly role = input<'dialog' | 'alertdialog'>('dialog');
  /** The width of the dialog, in pixels. */
  readonly width = input<number>();

  /** The button that saves: its text, the form it sends and whether it is off. */
  readonly saveLabel = input('');
  readonly saveForm = input('');
  readonly saveDisabled = input(false);
  /** It does something else than saving (charging, voiding): on a phone it keeps its words. */
  readonly saveWide = input(false, { transform: booleanAttribute });
  readonly saveTone = input<'primary' | 'danger'>('primary');
  readonly saveIcon = input<IconName>();
  /** The one next to it on a computer; empty, there is none. */
  readonly cancelLabel = input('Cancelar');
  /** What went wrong. */
  readonly error = input('');
  /** For the field it is about to point at it. */
  readonly errorId = input('');
  /** It is a step in: an arrow goes back to the one before. */
  readonly back = input(false);
  /** Going back loses nothing: it never asks. */
  readonly freeBack = input(false, { transform: booleanAttribute });

  /** A few fields that always fit on a phone: nothing tells that there is more. */
  readonly short = input(false, { transform: booleanAttribute });
  /** Something would be lost if it closed. By default, once something is typed in it. */
  readonly guarded = input<boolean | null>(null);
  /** What is said before losing it, and the two ways out. */
  readonly loss = input('Hay cambios sin guardar.');
  readonly discardLabel = input('Descartar los cambios');
  readonly stayLabel = input('Seguir editando');
  /** Nothing closes it: something is on its way. */
  readonly locked = input(false);
  /** It is drawn at the end of the page: something around it would clip it. */
  readonly detached = input(false, { transform: booleanAttribute });

  /** It is on screen, and the focus can go to a field. */
  readonly shown = output<void>();
  readonly closing = output<void>();
  readonly closed = output<void>();
  readonly backed = output<void>();
  /** The button that saves was pressed, when it sends no form. */
  readonly confirmed = output<void>();

  protected readonly phone = injectIsPhone();
  /** The button that saves is the tick of the bar. */
  protected readonly tick = computed(
    () => this.phone() && !!this.saveLabel() && !this.saveWide() && this.saveTone() === 'primary',
  );
  /** The answer a question starts on: never the one that takes something away. */
  protected readonly focused = computed(() => {
    if (this.role() !== 'alertdialog') return '';
    return this.saveTone() === 'danger' ? 'cancel' : 'save';
  });
  protected readonly name = computed(() => this.label() || this.heading());
  /** It stays while it leaves. */
  protected readonly present = linkedSignal<boolean, boolean>({
    source: this.open,
    computation: (open, before) => open || (before?.value ?? false),
  });
  protected readonly sheet = signal<SheetState>('expanded');
  protected readonly leaving = signal(false);
  protected readonly touched = signal(false);
  /** What was tried while something would be lost: leaving, or going a step back. */
  protected readonly asking = signal<'' | 'close' | 'back'>('');
  /** A drag, a press outside or Escape may not close it just like that. */
  protected readonly held = computed(() => this.locked() || (this.guarded() ?? this.touched()));
  protected readonly layer = computed(() => Math.max(0, layers().indexOf(this)) * 2);

  private readonly frame = viewChild(BottomSheet);
  /** Opened from another sheet, on a phone it is one more step of it. */
  protected readonly stacked = computed(() => !!this.frame()?.stacked());

  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly body = viewChild<ElementRef<HTMLElement>>('body');
  private leaveTimer: ReturnType<typeof setTimeout> | undefined;
  /** Whoever draws it took it away: there is nobody to tell. */
  private silent = false;
  private moved = false;
  /** The press that ends in a click on the backdrop started on it too (not a selection dragged out). */
  private pressedOutside = false;

  constructor() {
    effect((onCleanup) => {
      if (!this.present()) return;
      onCleanup(untracked(() => this.enter()));
    });
    effect(() => {
      const open = this.open();
      untracked(() => {
        if (open) this.comeBack();
        else if (this.present()) {
          this.silent = true;
          this.close();
        }
      });
    });
    // The sheet closes by itself with a drag, its backdrop or Escape.
    effect(() => {
      if (this.sheet() !== 'closed') return;
      untracked(() => this.leave(this.stacked() ? 0 : SHEET_LEAVE_MS));
    });
    // A step in comes from the right, and a step back from the left.
    let before: boolean | undefined;
    let written = false;
    afterRenderEffect(() => {
      const back = this.back();
      const body = this.body()?.nativeElement;
      if (!body) [before, written] = [undefined, false];
      else if (before === undefined) before = back;
      else if (before !== back) {
        before = back;
        // Nothing is typed yet in the step that comes; what was typed before it is still there after.
        untracked(() => {
          if (back) written = this.touched();
          this.touched.set(!back && written);
        });
        this.slide(body, back ? STEP_PX : -STEP_PX);
      }
    });
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.leaveTimer);
      // At the end of the page it does not go with the screen that drew it.
      if (this.moved) this.host.nativeElement.remove();
    });
  }

  /** Closes it, whatever is written in it. */
  close(): void {
    if (!this.present() || this.leaving() || this.sheet() === 'closed') return;
    this.asking.set('');
    if (this.phone()) {
      this.sheet.set('closed');
      return;
    }
    this.leaving.set(true);
    this.leave(LEAVE_MS);
  }

  /** On screen: over the ones open, with the focus. Returns what undoes it. */
  private enter(): () => void {
    const opener = document.activeElement;
    const host = this.host.nativeElement;
    if (this.detached() || host.parentElement?.closest('app-card-modal, app-bottom-sheet')) {
      document.body.append(host);
      this.moved = true;
    }
    layers.update((open) => [...open, this]);
    this.touched.set(false);
    this.asking.set('');
    afterNextRender(
      () => {
        const focus = () => {
          host.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
          this.shown.emit();
        };
        // The sheet takes the focus for itself as it opens: a field inside asks for it afterwards.
        if (this.phone()) setTimeout(focus);
        else {
          this.panel()?.nativeElement.focus({ preventScroll: true });
          focus();
        }
      },
      { injector: this.injector },
    );
    return () => {
      layers.update((open) => open.filter((modal) => modal !== this));
      const top = layers().at(-1);
      // Not to the page while there is another over it.
      if (
        opener instanceof HTMLElement &&
        opener.isConnected &&
        (!top || top.host.nativeElement.contains(opener))
      ) {
        opener.focus({ preventScroll: true });
      }
      // What opened it is gone (an option of a list): the one under it goes on.
      top?.keepFocus();
    };
  }

  /** Asked for again while it was leaving, or after it left. */
  private comeBack(): void {
    clearTimeout(this.leaveTimer);
    this.silent = false;
    this.leaving.set(false);
    this.sheet.set('expanded');
  }

  /** Says that it starts to leave and, once it is out of sight, that it is gone. */
  private leave(duration: number): void {
    const silent = this.silent;
    if (!silent) this.closing.emit();
    const gone = () => {
      this.present.set(false);
      if (!silent) this.closed.emit();
    };
    if (prefersReducedMotion()) gone();
    else this.leaveTimer = setTimeout(gone, duration);
  }

  /** The button that was pressed is gone, and the focus with it. */
  private keepFocus(): void {
    const active = document.activeElement;
    // A browser takes the focus from what was hidden a moment later.
    if (
      active !== document.body &&
      active?.checkVisibility?.({ visibilityProperty: true }) !== false
    )
      return;
    const frame =
      this.panel()?.nativeElement ??
      this.body()?.nativeElement.closest<HTMLElement>('[role="dialog"]');
    frame?.focus({ preventScroll: true });
  }

  private slide(body: HTMLElement, from: number): void {
    body.scrollTop = 0;
    this.keepFocus();
    if (prefersReducedMotion()) return;
    // On a computer the box is only its content (`display: contents`) when it has no heading.
    body.animate?.(
      [
        { opacity: 0, transform: `translateX(${from}px)` },
        { opacity: 1, transform: 'none' },
      ],
      GLIDE,
    );
  }

  /** Somebody wants to leave: it closes, or asks when something would be lost. */
  protected leaveIfFree(): void {
    if (this.held()) this.refuse();
    else this.close();
  }

  protected refuse(): void {
    if (!this.locked()) this.asking.set('close');
  }

  protected stepBack(): void {
    if (this.locked()) return;
    if (!this.back()) {
      this.leaveIfFree();
      return;
    }
    if (this.held() && !this.freeBack()) this.asking.set('back');
    else this.backed.emit();
  }

  protected discard(): void {
    const step = this.asking() === 'back';
    this.asking.set('');
    if (step) this.backed.emit();
    else this.close();
  }

  /** With the focus inside, or lost to the page; a menu inside that uses the key stops it first. */
  protected escape(event: Event): void {
    const target = event.target as Node;
    if (event.defaultPrevented || !this.present() || layers().at(-1) !== this) return;
    if (target !== document.body && !this.host.nativeElement.contains(target)) return;
    event.preventDefault();
    if (this.asking()) this.asking.set('');
    else if (this.back()) this.stepBack();
    else this.leaveIfFree();
  }

  /** Tab goes round the modal and never reaches the page behind it. */
  protected keepTab(event: Event): void {
    const panel = this.panel()?.nativeElement;
    const stops = [...(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(
      (element) => !element.closest('[hidden], [inert]'),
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
    if (this.pressedOutside && event.target === event.currentTarget && event.detail < 2) {
      this.leaveIfFree();
    }
  }
}
