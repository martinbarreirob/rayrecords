import { HttpResponse, type HttpHeaders, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { SESSION_VIEW_HEADER } from '@rayrecords/shared';
import { tap } from 'rxjs';
import { apiErrorCode, apiErrorMessage } from '../api/errors';
import { canVisit } from '../nav/areas';
import { NoticeService } from '../ui/notice.service';
import { AuthStore } from './auth.store';

/**
 * Reacts to the answers that change where the user may be. It only updates who the user is; the
 * shell (`App`) follows the user and moves the screen on view, with its own notice:
 * - 401 (expired or revoked session): the user is forgotten and sent to login. Calls to
 *   `/api/auth/` are excluded: a 401 there is a normal answer. When it was a demo opened with a link,
 *   its page says that it is over instead.
 * - 403 `password_change_required`: the user is marked; the shell opens the change screen.
 * - 403 `service_forbidden` / `admin_only`: the user is read again (an admin may have taken a
 *   section away); if the screen on view is no longer theirs, the shell goes to the first one that
 *   is and says so; if it still is, the refused action gets a notice here. A session gone meanwhile
 *   goes to login.
 * - 403 `impersonation_read_only` / `impersonation_forbidden`: an admin viewing the app as another
 *   user tried something the view does not allow; a notice says why.
 *
 * Every answer also says whose app the session shows (`SESSION_VIEW_HEADER`); when it is not the one
 * on screen (the session switched in another tab, the browser restored an old page, or the view
 * ended on the server, the 409 `impersonation_ended`), the store opens the right one.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthStore);
  const router = inject(Router);
  const notices = inject(NoticeService);

  const checkView = (headers: HttpHeaders | undefined) => {
    const view = headers?.get(SESSION_VIEW_HEADER);
    if (view) auth.checkView(view);
  };

  return next(req).pipe(
    tap({
      next: (event) => {
        if (event instanceof HttpResponse) checkView(event.headers);
      },
      error: (error: { status?: number; headers?: HttpHeaders }) => {
        checkView(error.headers);
        if (error.status === 401) {
          if (req.url.startsWith('/api/auth/')) return;
          if (auth.demoEndsAt()) return auth.endDemo();
          auth.clear();
          void router.navigate(['/login'], { queryParams: { volver: router.url } });
          return;
        }
        const code = apiErrorCode(error);
        if (error.status !== 403) return;
        if (code === 'impersonation_read_only' || code === 'impersonation_forbidden') {
          // A page that does not know about the view (left open from before it began) is opened
          // again by the view check above instead.
          if (!auth.impersonation()) return;
          notices.show(apiErrorMessage(error, 'No disponible en esta vista.'), 'eye');
        } else if (code === 'password_change_required') {
          auth.requirePasswordChange();
        } else if (code === 'service_forbidden' || code === 'admin_only') {
          auth.refresh().subscribe((user) => {
            if (!user) void router.navigate(['/login']);
            // The screen is still theirs (the shell only speaks when it is not): the refused action
            // must not fail in silence.
            else if (canVisit(user, router.url)) {
              notices.show('No tienes acceso a esta sección.', 'lock');
            }
          });
        }
      },
    }),
  );
};
