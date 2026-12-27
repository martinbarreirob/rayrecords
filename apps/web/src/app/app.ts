import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  NavigationEnd,
  RoutesRecognized,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { filter, map } from 'rxjs';
import { ApiClient } from './core/api/api-client';
import { AuthStore } from './core/auth/auth.store';
import { ImpersonationBar } from './core/auth/impersonation-bar';
import { SessionSync } from './core/auth/session-sync';
import { BusinessStore } from './core/business/business.store';
import { InspectorService } from './core/inspector/inspector.service';
import {
  areaById,
  areaOf,
  canVisit,
  firstAllowedUrl,
  navDirection,
  sectionOf,
  visibleAreas,
  type AreaId,
  type NavDirection,
} from './core/nav/areas';
import { FORCED_PASSWORD_URL } from './core/auth/auth.guard';
import { NoticeService, type NoticeAction } from './core/ui/notice.service';
import { Toast } from './core/ui/toast';
import { adjacentSection } from './core/palette/go-shortcuts';
import { PaletteService } from './core/palette/palette.service';
import { ThemeService } from './core/theme/theme.service';
import { PAGE_SCROLLER_ID } from './core/ui/page-scroll';
import { shownName } from './core/user-name';
import { ElementInspector } from './features/inspector/element-inspector';
import { CommandPalette } from './features/palette/command-palette';
import { Icon } from './core/ui/icon';
import type { IconName } from './core/ui/tabler-icons.generated';
import type { PasswordResetRequestInfo, ThemePreference } from '@rayrecords/shared';

const THEME_CHOICES: readonly { id: ThemePreference; label: string; icon: IconName }[] = [
  { id: 'light', label: 'Claro', icon: 'sun' },
  { id: 'dark', label: 'Oscuro', icon: 'moon' },
];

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

/** App shell: top navigation, command palette (only with a session) and the active screen. */
@Component({
  selector: 'app-root',
  imports: [
    Icon,
    ImpersonationBar,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    CommandPalette,
    ElementInspector,
    Toast,
  ],
  host: { '(document:keydown)': 'onKeydown($event)', '(window:focus)': 'onWindowFocus()' },
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  protected readonly auth = inject(AuthStore);
  private readonly businessStore = inject(BusinessStore);
  protected readonly business = this.businessStore.business;
  protected readonly palette = inject(PaletteService);
  protected readonly theme = inject(ThemeService);
  private readonly inspector = inject(InspectorService);
  private readonly router = inject(Router);
  protected readonly notices = inject(NoticeService);
  private readonly api = inject(ApiClient);
  /** The admin already told about pending password requests in this visit (asked once per sign-in). */
  private resetRequestsCheckedFor: string | null = null;

  /**
   * Two levels: the top bar picks the area and the second bar lists that area's sections, both
   * limited to what the user may open (their services; the administration, admins only).
   */
  protected readonly areas = computed(() => visibleAreas(this.auth.user()));
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );
  /** A booking page (`/@…`) is a business's, not the app's: no header, and nobody is moved off it. */
  private readonly onBookingPage = computed(() => this.url().startsWith('/@'));
  /** Who the header is for: nobody on a booking page, even with a session. */
  protected readonly shellUser = computed(() => (this.onBookingPage() ? null : this.auth.user()));
  protected readonly currentArea = computed(() => areaOf(this.url()));
  protected readonly sections = computed(
    () => this.areas().find((area) => area.id === this.currentArea())?.sections ?? [],
  );
  /** Last section visited in each area, so switching back returns to where you were. */
  private readonly lastSection = signal<Record<AreaId, string>>({
    personal: areaById('personal').home,
    gestion: areaById('gestion').home,
    restauracion: areaById('restauracion').home,
    citas: areaById('citas').home,
    admin: areaById('admin').home,
  });
  /** While a password change is pending only that screen is reachable: no areas, no palette. */
  protected readonly locked = computed(() => this.auth.user()?.mustChangePassword ?? false);
  private lastRefresh = 0;

  /** The user button, at the far right of the bar, opens a menu with the theme and logout. */
  protected readonly menuOpen = signal(false);

  /** Where the area tab goes: the last section seen there, or its home the first time. */
  protected areaTarget(id: AreaId): string {
    const user = this.auth.user();
    const last = this.lastSection()[id];
    if (user && canVisit(user, last)) return last;
    return this.areas().find((area) => area.id === id)?.home ?? areaById(id).home;
  }

  /** The screens scroll inside `<main>`; the header above it never moves. */
  protected readonly scrollerId = PAGE_SCROLLER_ID;
  private readonly content = viewChild<ElementRef<HTMLElement>>('content');
  private readonly path = computed(() => this.url().split(/[?#]/)[0] ?? '');

  constructor() {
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

    // The business (its logo shows in the user menu) is read with the session and dropped with it.
    effect(() => {
      if (this.auth.user()) this.businessStore.load();
      else this.businessStore.reset();
    });

    effect(() => {
      const section = sectionOf(this.url());
      if (section) {
        const area = areaOf(section.url);
        this.lastSection.update((last) => ({ ...last, [area]: section.url }));
      }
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

    // A tap anywhere outside the user button and the menu closes it. The listener exists only while the
    // menu is open, so ordinary clicks do not run any handler.
    effect((onCleanup) => {
      if (!this.menuOpen()) return;
      const close = (event: MouseEvent) => {
        if (!(event.target as Element | null)?.closest('.user-menu')) this.menuOpen.set(false);
      };
      document.addEventListener('click', close);
      onCleanup(() => document.removeEventListener('click', close));
    });
  }

  /** Light or dark; high contrast is a separate switch that works with both. */
  protected readonly themeChoices = THEME_CHOICES;

  /** The menu stays open: the change is seen at once and another can be tried. */
  protected setTheme(preference: ThemePreference): void {
    this.theme.set(preference);
  }

  protected toggleContrast(): void {
    this.theme.setContrast(!this.theme.contrast());
  }

  protected readonly shownName = shownName;

  /** The user's initial, as their avatar. */
  protected initial(name: string): string {
    return name.trim().charAt(0).toLocaleUpperCase('es') || '?';
  }

  /** Goes to a screen of the user menu, closing it. */
  protected go(url: string): void {
    this.menuOpen.set(false);
    void this.router.navigateByUrl(url);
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

  /** Back to the admin's own app from viewing it as another user. */
  protected stopImpersonation(): void {
    this.menuOpen.set(false);
    // A failure is told by the store.
    this.auth.stopImpersonation().subscribe({ error: () => undefined });
  }

  /** Starts picking an element (admins): the menu closes and the next press on the page picks. */
  protected inspect(): void {
    this.menuOpen.set(false);
    this.inspector.picking.set(true);
  }

  protected logout(): void {
    this.menuOpen.set(false);
    // The store opens the login screen from scratch, also on a network error.
    this.auth.logout().subscribe();
  }

  /** Ctrl+K (Cmd+K on Mac) toggles the command palette from any screen. */
  protected onKeydown(event: KeyboardEvent): void {
    const user = this.auth.user();
    if (!user) return;
    if (event.key === 'Escape' && this.menuOpen()) {
      this.menuOpen.set(false);
      return;
    }
    if (this.locked()) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.palette.toggle();
      return;
    }
    // Alt+Left / Alt+Right walk the sections in navbar order. They replace the browser back/forward,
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
