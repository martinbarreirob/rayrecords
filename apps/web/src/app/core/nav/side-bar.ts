import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  computed,
  effect,
  inject,
  input,
  model,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AuthStore } from '../auth/auth.store';
import { PaletteService } from '../palette/palette.service';
import { readStored, writeStored } from '../storage';
import { BREAKPOINTS } from '../ui/breakpoints';
import { Icon } from '../ui/icon';
import { ScrollFade } from '../ui/scroll-fade';
import { closeOffPhone, injectIsPhone, injectMediaQuery } from '../ui/viewport';
import { ACCOUNT_URL, sectionOf, visibleAreas } from './areas';
import { UserMenu } from './user-menu';

/** Where this browser remembers that the bar stays open. */
export const PIN_KEY = 'rayrecords.menu-pinned';

/** Up to this many screens the rows are taller: they still fit a window 700px high. */
const FEW_ROWS = 12;

/**
 * The navigation of the app: every screen the user may open, one group per area.
 *
 * With a mouse or a keyboard it is a strip of icons that opens over the page, names and all, while
 * the pointer or the focus is on it; the pin keeps it open and the page makes room (the shell reads
 * the `pinned` class of this element). On a touch screen the logo opens and closes it. On a phone it
 * is a drawer, opened from the slim bar at the top of the window.
 */
@Component({
  selector: 'app-side-bar',
  imports: [Icon, NgTemplateOutlet, RouterLink, ScrollFade, UserMenu],
  host: {
    '[class.pinned]': 'pinned()',
    '[class.sliding]': 'sliding()',
    '(document:keydown.escape)': 'onEscape()',
  },
  styleUrl: './side-bar.scss',
  templateUrl: './side-bar.html',
})
export class SideBar {
  protected readonly palette = inject(PaletteService);
  private readonly user = inject(AuthStore).user;
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** The address on view. */
  readonly url = input.required<string>();
  /** The drawer of a phone is open; the shell keeps the page behind it out of reach. */
  readonly drawer = model(false);

  /** While a password change is pending there is nowhere to go: only the logo and the user. */
  protected readonly locked = computed(() => this.user()?.mustChangePassword ?? false);
  protected readonly areas = computed(() => (this.locked() ? [] : visibleAreas(this.user())));
  protected readonly few = computed(
    () => this.areas().reduce((rows, area) => rows + area.sections.length, 0) <= FEW_ROWS,
  );
  private readonly section = computed(() => sectionOf(this.url()));
  protected readonly current = computed(() => this.section()?.url);
  /** What a phone shows as the name of the screen. */
  protected readonly title = computed(() => {
    if (this.locked()) return 'RayRecords';
    const own = this.url().startsWith(ACCOUNT_URL) ? 'Mi cuenta' : 'RayRecords';
    return this.section()?.label ?? own;
  });

  protected readonly phone = injectIsPhone();
  protected readonly touch = injectMediaQuery('(hover: none)');
  /** Too narrow for a page beside the open bar: the pin waits for a wider window. */
  private readonly narrow = injectMediaQuery(`(width < ${BREAKPOINTS.laptop}px)`);
  protected readonly canPin = computed(() => !this.narrow() && !this.locked());

  private readonly keepOpen = signal(readStored(PIN_KEY) === '1');
  readonly pinned = computed(() => this.keepOpen() && this.canPin());
  /** The page only slides when the pin is pressed, not when it first appears beside the bar. */
  protected readonly sliding = signal(false);

  protected readonly hovered = signal(false);
  private readonly focused = signal(false);
  protected readonly tapped = signal(false);
  protected readonly menuOpen = signal(false);
  protected readonly open = computed(
    () =>
      !this.locked() &&
      (this.phone() ||
        this.pinned() ||
        this.hovered() ||
        this.focused() ||
        this.tapped() ||
        this.menuOpen()),
  );

  private readonly bar = viewChild.required<ElementRef<HTMLElement>>('bar');
  private readonly menuButton = viewChild<ElementRef<HTMLElement>>('menuButton');

  constructor() {
    // In a short window the list scrolls: the screen on view is always in sight.
    afterRenderEffect(() => {
      this.current();
      this.drawer();
      this.bar()
        .nativeElement.querySelector('[aria-current]')
        ?.scrollIntoView?.({ block: 'nearest' });
    });

    // Opened by touch, a press outside closes it and does nothing else.
    effect((onCleanup) => {
      if (!this.tapped()) return;
      const close = (event: MouseEvent) => {
        if (this.host.contains(event.target as Node)) return;
        event.preventDefault();
        event.stopPropagation();
        this.tapped.set(false);
      };
      document.addEventListener('click', close, { capture: true });
      onCleanup(() => document.removeEventListener('click', close, { capture: true }));
    });

    // The focus goes into the drawer when it opens and back to its button when it closes.
    let wasOpen = false;
    effect(() => {
      const open = this.drawer();
      if (open === wasOpen) return;
      wasOpen = open;
      untracked(() =>
        afterNextRender(
          () => {
            const bar = this.bar().nativeElement;
            const target = open
              ? (bar.querySelector<HTMLElement>('[aria-current]') ?? bar.querySelector('a'))
              : this.menuButton()?.nativeElement;
            target?.focus({ preventScroll: true });
          },
          { injector: this.injector },
        ),
      );
    });

    // The window grew out of the phone size with the drawer open.
    closeOffPhone(this.phone, () => this.drawer.set(false));
  }

  protected togglePin(): void {
    this.sliding.set(true);
    this.keepOpen.update((keep) => !keep);
    writeStored(PIN_KEY, this.keepOpen() ? '1' : '');
  }

  /** A finger opens nothing by passing over the bar, nor does a drag that crosses it. */
  protected onEnter(event: PointerEvent): void {
    if (event.pointerType !== 'touch' && event.buttons === 0) this.hovered.set(true);
  }

  /** Only the focus of the keyboard opens the bar, not the one a press leaves on a row. */
  protected onFocusIn(event: FocusEvent): void {
    if ((event.target as Element).matches(':focus-visible')) this.focused.set(true);
  }

  protected onFocusOut(event: FocusEvent): void {
    if (!this.bar().nativeElement.contains(event.relatedTarget as Node | null)) {
      this.focused.set(false);
    }
  }

  protected onEscape(): void {
    // The first Escape is for the user menu, which closes itself.
    if (this.menuOpen()) return;
    this.drawer.set(false);
    this.tapped.set(false);
    this.focused.set(false);
    this.hovered.set(false);
  }

  protected search(event: MouseEvent): void {
    this.leave(event);
    this.palette.show();
  }

  /** Something was chosen: what was opened by touch closes, and a press leaves no focus behind. */
  protected leave(event: MouseEvent): void {
    this.drawer.set(false);
    this.tapped.set(false);
    if (event.detail > 0) (event.currentTarget as HTMLElement | null)?.blur();
  }
}
