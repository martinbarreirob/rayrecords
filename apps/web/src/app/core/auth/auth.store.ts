import { Injectable, computed, inject, signal } from '@angular/core';
import { sessionView, type LoginInput, type User } from '@rayrecords/shared';
import { catchError, finalize, map, of, share, tap, type Observable } from 'rxjs';
import { ApiClient } from '../api/api-client';
import { canVisit, hasAccess, type SectionAccess } from '../nav/areas';
import { NoticeService } from '../ui/notice.service';
import { PageReload } from './page-reload';
import { SessionSync } from './session-sync';

/** Session state. The cookie is `httpOnly`, so the UI only learns who the user is by asking. */
@Injectable({ providedIn: 'root' })
export class AuthStore {
  private readonly api = inject(ApiClient);
  private readonly reload = inject(PageReload);
  private readonly sync = inject(SessionSync);
  private readonly notices = inject(NoticeService);

  readonly user = signal<User | null>(null);
  /** The page is being loaded again from scratch: nothing more to check until it is. */
  private reopening = false;
  /** The `recheck` on its way, shared by the checks that fire meanwhile. */
  private pending: Observable<User | null> | null = null;
  /** While an admin views the app as this user: who they are, the mode and until when. */
  readonly impersonation = computed(() => this.user()?.impersonation ?? null);
  /** In a visit opened with a demo link, when it ends. */
  readonly demoEndsAt = computed(() => this.user()?.demoEndsAt ?? null);

  /** Whether the signed-in user may use one of `access` (a section, a service, the administration). */
  can(...access: readonly SectionAccess[]): boolean {
    const user = this.user();
    return !!user && access.some((one) => hasAccess(user, one));
  }

  /**
   * `url` when the signed-in user may open it, else `null`, which leaves a `routerLink` as plain
   * text: `[routerLink]="auth.link('/gestion/stock')"`.
   */
  link(url: string): string | null {
    const user = this.user();
    return user && canVisit(user, url) ? url : null;
  }

  /** Is there a session? Once the user is known it does not ask the server again. */
  check(): Observable<boolean> {
    if (this.user()) return of(true);
    return this.api.me().pipe(
      tap((user) => this.user.set(user)),
      map(() => true),
      catchError(() => of(false)),
    );
  }

  /**
   * Asks the server again who the user is: an admin may have changed their role, services or status
   * meanwhile, or a view as another user may have begun or ended. Answers the fresh user, or `null`
   * when the session is gone (then it is forgotten). Any other failure (no network) keeps what is
   * known.
   *
   * When the session now shows another app (viewing it as another user, back, or another account)
   * the page opens again from scratch instead, so no screen keeps the previous one's data under the
   * wrong strip; the user on screen stays until then.
   */
  refresh(): Observable<User | null> {
    return this.api.me().pipe(
      tap((user) => {
        const before = this.user();
        if (!before || sessionView(before) === sessionView(user)) {
          this.user.set(user);
        } else if (before.impersonation && !user.impersonation) {
          this.reopenAt(adminPageOf(before.id));
        } else {
          this.reopenAt('/');
        }
      }),
      // While the page is being replaced the callers go on with the user on screen.
      map((user) => (this.reopening ? this.user() : user)),
      catchError((error: { status?: number }) => {
        if (error.status === 401) {
          if (this.demoEndsAt()) {
            this.endDemo();
            return of(this.user());
          }
          this.clear();
          return of(null);
        }
        return of(this.user());
      }),
    );
  }

  /**
   * `refresh`, for the checks that may fire together (another tab, the back/forward cache, focus,
   * the answers of the API): they share one request, and none starts once the page is reopening.
   */
  recheck(): Observable<User | null> {
    if (this.reopening) return of(this.user());
    this.pending ??= this.refresh().pipe(
      finalize(() => (this.pending = null)),
      share(),
    );
    return this.pending;
  }

  /**
   * An answer of the API said whose app the session shows (`SESSION_VIEW_HEADER`): when it is not the
   * one on screen, the user is read again, which opens the right app.
   */
  checkView(view: string): void {
    const user = this.user();
    if (user && sessionView(user) !== view) this.recheck().subscribe();
  }

  login(input: LoginInput): Observable<User> {
    return this.api.login(input).pipe(tap((user) => this.user.set(user)));
  }

  /**
   * Closes the session and opens the login screen from scratch, so nothing of the user stays in
   * memory (nor an answer still on its way, which would bring them back). On a network error the app
   * is left anyway; the session expires on its own on the server.
   */
  logout(): Observable<void> {
    return this.api.logout().pipe(
      catchError(() => of(undefined)),
      finalize(() => {
        const demo = this.demoEndsAt() !== null;
        this.clear();
        this.sync.announce();
        this.reopenAt(demo ? DEMO_ENDED_URL : '/login');
      }),
    );
  }

  /** Enters a demo account with its link and opens the app from scratch at its first section. */
  openDemo(token: string): Observable<User> {
    return this.api.openDemoLink(token).pipe(
      tap(() => {
        this.sync.announce();
        this.reopenAt('/');
      }),
    );
  }

  /** The time of a demo is over: whoever was in it has no login to go to, so they are told. */
  endDemo(): void {
    if (!this.reopening) this.reopenAt(DEMO_ENDED_URL);
  }

  /**
   * Starts viewing the app as the user and opens it from scratch at its first section, so nothing
   * of the admin's stays in memory.
   */
  startImpersonation(id: string, allowWrites: boolean): Observable<User> {
    return this.api.impersonate(id, allowWrites).pipe(
      tap(() => {
        this.sync.announce();
        this.reopenAt('/');
      }),
    );
  }

  /**
   * Back to the admin's own app, opened from scratch at the page of the user that was on view. A
   * failure is told with a notice (and still reaches the caller).
   */
  stopImpersonation(): Observable<User> {
    const target = this.user()?.id;
    return this.api.stopImpersonation().pipe(
      tap({
        next: () => {
          this.sync.announce();
          this.reopenAt(adminPageOf(target));
        },
        error: () =>
          this.notices.show('No se pudo volver a tu cuenta. Inténtalo de nuevo.', 'alert-circle'),
      }),
    );
  }

  /**
   * The browser showed this page again from its back/forward cache, as it was when it was left:
   * maybe while it was reopening (the page left by starting a view, ending it or logging out). It is
   * a live page again, so the checks run again.
   */
  pageRestored(): void {
    this.reopening = false;
    this.pending = null;
  }

  /** Loads `url` from scratch; nothing more is checked until the page is replaced. */
  private reopenAt(url: string): void {
    this.reopening = true;
    this.reload.go(url);
  }

  /** The API refused something until the password is changed: the screens follow that. */
  requirePasswordChange(): void {
    this.user.update((user) => user && { ...user, mustChangePassword: true });
  }

  /** Forgets the user without telling the server (session expired or closed). */
  clear(): void {
    this.user.set(null);
  }
}

/** The page of the demo links, without one: it says that the demo is over. */
const DEMO_ENDED_URL = '/demostracion';

/** The admin's page of the user that was on view (or the list, when it is not known). */
function adminPageOf(target: string | undefined): string {
  return target ? `/admin/usuarios/${target}` : '/admin/usuarios';
}
