import { inject } from '@angular/core';
import {
  Router,
  type CanActivateChildFn,
  type CanActivateFn,
  type RouterStateSnapshot,
  type UrlTree,
} from '@angular/router';
import type { User } from '@rayrecords/shared';
import { map, type Observable } from 'rxjs';
import { accessOf, canVisit, firstAllowedUrl } from '../nav/areas';
import { NoticeService } from '../ui/notice.service';
import { AuthStore } from './auth.store';

/** The screen where a user changes a password they were told to change; nothing else opens before. */
export const FORCED_PASSWORD_URL = '/cuenta/contrasena';

/**
 * Makes sure the session is known (asking the server once) and decides with the user, or with
 * `null` when there is no session. Runs in the guard's injection context.
 */
function withUser(
  decide: (user: User | null, router: Router) => boolean | UrlTree,
): Observable<boolean | UrlTree> {
  const router = inject(Router);
  const auth = inject(AuthStore);
  return auth.check().pipe(map((ok) => decide(ok ? auth.user() : null, router)));
}

/** Without a session, to login (remembering where the user was going); with a pending change, to it. */
function sessionCheck(user: User | null, router: Router, state: RouterStateSnapshot) {
  if (!user) return router.createUrlTree(['/login'], { queryParams: { volver: state.url } });
  const onForcedScreen = state.url.split(/[?#]/)[0] === FORCED_PASSWORD_URL;
  if (user.mustChangePassword && !onForcedScreen) return router.parseUrl(FORCED_PASSWORD_URL);
  return true;
}

/**
 * Without a session, redirects to login and remembers where the user was going. With a password to
 * change, only the screen that changes it opens.
 */
export const authGuard: CanActivateFn = (_route, state) =>
  withUser((user, router) => sessionCheck(user, router, state));

/**
 * The same check on every move between screens of the app (the parent guard runs only once), plus
 * the access of the address (`canVisit`, from the areas): a section the user lacks, or the
 * administration for a non-admin, sends them to the first section they may open with a notice.
 */
export const authChildGuard: CanActivateChildFn = (_route, state) => {
  const notices = inject(NoticeService);
  return withUser((user, router) => {
    const session = sessionCheck(user, router, state);
    if (session !== true || !user) return session;
    if (canVisit(user, state.url)) return true;
    notices.show(
      accessOf(state.url) === 'admin'
        ? 'Solo un administrador puede entrar en la administración.'
        : 'No tienes acceso a esa sección.',
      'lock',
    );
    return router.parseUrl(firstAllowedUrl(user));
  });
};

/** The forced-change screen only makes sense while the change is pending; otherwise, the account. */
export const forcedPasswordGuard: CanActivateFn = () =>
  withUser((user, router) => {
    if (!user) return router.parseUrl('/login');
    return user.mustChangePassword ? true : router.parseUrl('/cuenta');
  });

/** The root: the first section the user may open, or their account when there is none. */
export const homeGuard: CanActivateFn = () =>
  withUser((user, router) => router.parseUrl(user ? firstAllowedUrl(user) : '/login'));

/**
 * The login screen is for whoever has no session: with one (also while an admin views the app as
 * another user), the app opens instead, with its strip.
 */
export const guestGuard: CanActivateFn = () =>
  withUser((user, router) => (user ? router.parseUrl('/') : true));
