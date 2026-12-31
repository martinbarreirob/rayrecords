import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, RoutesRecognized, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { ApiClient } from './core/api/api-client';
import { AuthStore } from './core/auth/auth.store';
import { DemoBar } from './core/auth/demo-bar';
import { ImpersonationBar } from './core/auth/impersonation-bar';
import { SessionSync } from './core/auth/session-sync';
import { BusinessStore } from './core/business/business.store';
import { canVisit, firstAllowedUrl, navDirection, type NavDirection } from './core/nav/areas';
import { SideBar } from './core/nav/side-bar';
import { FORCED_PASSWORD_URL } from './core/auth/auth.guard';
import { NoticeService, type NoticeAction } from './core/ui/notice.service';
import { Toast } from './core/ui/toast';
import { adjacentSection } from './core/palette/go-shortcuts';
import { PaletteService } from './core/palette/palette.service';
import { ThemeService } from './core/theme/theme.service';
import { offerFieldClear } from './core/ui/field-clear';
import { PAGE_SCROLLER_ID } from './core/ui/page-scroll';
import { holdPageZoom } from './core/ui/page-zoom';
import { shownName } from './core/user-name';
import { ElementInspector } from './features/inspector/element-inspector';
import { CommandPalette } from './features/palette/command-palette';
import { isReservedSlug, type PasswordResetRequestInfo } from '@rayrecords/shared';

/** A return to the window asks the server who the user is at most this often. */
const REFRESH_ON_FOCUS_MS = 30_000;

/** How far a screen travels while it enters, by direction; the stylesheet reads it as `--nav-shift`. */
const ENTER_SHIFT: Record<NavDirection, string> = { forward: '16px', back: '-16px', fade: '0px' };

/**
 * What an admin is told on entering the app about pending «forgot password» requests: one names the
 * person and opens their Seguridad tab, several open the users list filtered by them. `null` when
 * there are none.
 */
export function resetRequestsNotice(
  requests: readonly PasswordResetRequestInfo[],
): { text: string; action: NoticeAction } | null {
  const [first] = requests;
  if (!first) return null;
  if (requests.length === 1) {
    return {
      text: `${shownName(first)} ha solicitado restablecer su contraseña.`,
      action: {
        label: 'Ver usuario',
        url: `/admin/usuarios/${first.id}`,
        queryParams: { tab: 'seguridad' },
      },
    };
  }
  return {
    text: `${requests.length} usuarios han solicitado restablecer la contraseña.`,
    action: {
      label: 'Ver usuarios',
      url: '/admin/usuarios',
      queryParams: { estado: 'reset-requested' },
    },
  };
}

/** App shell: the side bar, the command palette (only with a session) and the active screen. */
@Component({
  selector: 'app-root',
  imports: [
    DemoBar,
    ImpersonationBar,
    RouterOutlet,
    RouterLink,
    CommandPalette,
    ElementInspector,
    SideBar,
    Toast,
  ],
  host: { '(document:keydown)': 'onKeydown($event)', '(window:focus)': 'onWindowFocus()' },
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  private readonly auth = inject(AuthStore);
  private readonly businessStore = inject(BusinessStore);
  private readonly palette = inject(PaletteService);
  private readonly router = inject(Router);
  protected readonly notices = inject(NoticeService);
  private readonly api = inject(ApiClient);
  /** The admin already told about pending password requests in this visit (asked once per sign-in). */
  private resetRequestsCheckedFor: string | null = null;

  protected readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );
  private readonly path = computed(() => this.url().split(/[?#]/)[0] ?? '');
  /** A booking page (`/barberia-pepe`) is a business's, not the app's: no side bar, and nobody is moved off it. */
  private readonly onBookingPage = computed(() => {
    const first = this.path().split('/')[1];
    return !!first && !isReservedSlug(first);
  });
  /** Who the bar is for: nobody on a booking page, even with a session. */
  protected readonly shellUser = computed(() => (this.onBookingPage() ? null : this.auth.user()));
  /** While a password change is pending only that screen is reachable: no screens, no palette. */
  protected readonly locked = computed(() => this.auth.user()?.mustChangePassword ?? false);
  private lastRefresh = 0;

  /** The menu of a phone is open over the page. */
  protected readonly drawer = signal(false);

  /** The screens scroll inside `<main>`; the bar beside it never moves. */
  protected readonly scrollerId = PAGE_SCROLLER_ID;
  private readonly content = viewChild<ElementRef<HTMLElement>>('content');

  constructor() {
    inject(DestroyRef).onDestroy(offerFieldClear(document));
    // Paints the theme on every page, also where there is no user menu (login, booking pages).
    inject(ThemeService);

    // The app is used like one, and does not zoom; who books on a booking page may need to.
    effect(() => holdPageZoom(document, !this.onBookingPage()));

    // Another tab changed the session, or the browser restored this page as it was: read it again.
    inject(SessionSync)
      .changed.pipe(takeUntilDestroyed())
      .subscribe((reason) => {
        if (reason === 'restored') this.auth.pageRestored();
        this.syncSession();
      });

    // The direction a screen enters from is set before it is created (the routes are recognised
    // first), as a property the stylesheet reads: changing it later restarts no animation.
    this.router.events
      .pipe(
        filter((event): event is RoutesRecognized => event instanceof RoutesRecognized),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        const direction = navDirection(this.router.url, event.urlAfterRedirects);
        this.content()?.nativeElement.style.setProperty('--nav-shift', ENTER_SHIFT[direction]);
      });

    // A new screen starts at its top: the scroller is shared and would keep the old position.
    effect(() => {
      this.path();
      const content = this.content()?.nativeElement;
      if (content) content.scrollTop = 0;
    });

    // Not a host listener: that one checks the app again at every event of a scroll.
    effect((onCleanup) => {
      const content = this.content()?.nativeElement;
      if (!content) return;
      const mark = () => content.classList.toggle('scrolled', content.scrollTop > 2);
      content.addEventListener('scroll', mark, { passive: true });
      onCleanup(() => content.removeEventListener('scroll', mark));
    });

    // The business (its logo shows in the user menu) is read with the session and dropped with it.
    effect(() => {
      if (this.auth.user()) this.businessStore.load();
      else this.businessStore.reset();
    });

    // The user may change under the screen (an admin took a service away, or a password change is
    // now required): the screen on view follows at once instead of failing on its next request.
    effect(() => {
      const user = this.auth.user();
      const url = this.url();
      if (!user || this.onBookingPage()) return;
      const path = url.split(/[?#]/)[0];
      if (user.mustChangePassword) {
        if (path !== FORCED_PASSWORD_URL) void this.router.navigateByUrl(FORCED_PASSWORD_URL);
      } else if (!canVisit(user, url)) {
        this.notices.show('Ya no tienes acceso a esa sección.', 'lock');
        void this.router.navigateByUrl(firstAllowedUrl(user));
      }
    });

    // An admin entering the app (after the login, or loading it with a session) hears about the
    // pending «forgot password» requests once; a later read of the same user does not repeat it.
    effect(() => {
      const user = this.auth.user();
      if (!user) {
        this.resetRequestsCheckedFor = null;
        return;
      }
      if (user.role !== 'admin' || user.mustChangePassword) return;
      if (this.resetRequestsCheckedFor === user.id) return;
      this.resetRequestsCheckedFor = user.id;
      this.api.passwordResetRequests().subscribe({
        next: (requests) => {
          const notice = resetRequestsNotice(requests);
          if (notice) this.notices.show(notice.text, 'key', notice.action);
        },
        // Only a reminder: without it the users table still shows the requests.
        error: () => undefined,
      });
    });
  }

  /**
   * Back to the window: the user is read again (at most every half minute), so a change made by an
   * admin meanwhile (services, role, a disabled account) shows without reloading.
   */
  protected onWindowFocus(): void {
    if (!this.auth.user()) return;
    if (Date.now() - this.lastRefresh < REFRESH_ON_FOCUS_MS) return;
    this.syncSession();
  }

  /**
   * Reads the user again now. If the session switched to another user's app or back (see
   * `AuthStore.refresh`), the page opens again from scratch; if it is gone, to login.
   */
  private syncSession(): void {
    if (!this.auth.user()) return;
    this.lastRefresh = Date.now();
    this.auth.recheck().subscribe((user) => {
      if (!user) void this.router.navigate(['/login']);
    });
  }

  /** Ctrl+K (Cmd+K on Mac) toggles the command palette from any screen. */
  protected onKeydown(event: KeyboardEvent): void {
    const user = this.auth.user();
    if (!user) return;
    if (this.locked()) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.palette.toggle();
      return;
    }
    // Alt+Left / Alt+Right walk the sections of an area in the order of the bar. They replace the browser back/forward,
    // which jumped through the history.
    const plainAlt = event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
    if (plainAlt && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      if (this.palette.isOpen() || document.querySelector('[aria-modal="true"]')) return;
      const target = adjacentSection(this.router.url, event.key === 'ArrowRight' ? 1 : -1, user);
      if (target) void this.router.navigateByUrl(target);
    }
  }
}
