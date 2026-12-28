import { HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, type UrlTree } from '@angular/router';
import { SESSION_VIEW_HEADER, sessionView, type User, expandSections } from '@rayrecords/shared';
import { Observable, Subject, firstValueFrom, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ApiClient } from '../api/api-client';
import { ThemeService } from '../theme/theme.service';
import { NoticeService } from '../ui/notice.service';
import { guestGuard } from './auth.guard';
import { authInterceptor } from './auth.interceptor';
import { AuthStore } from './auth.store';
import { ImpersonationBar } from './impersonation-bar';
import { PageReload } from './page-reload';
import { SessionSync } from './session-sync';

const ADMIN: User = {
  id: 'a'.repeat(24),
  username: 'martin',
  theme: 'light',
  contrast: false,
  role: 'admin',
  services: ['personal', 'management', 'restaurant'],
  sections: expandSections(['personal', 'management', 'restaurant']),
  mustChangePassword: false,
};

const ANA_ID = '1'.repeat(24);

function viewing(allowWrites = false, minutesLeft = 60): User {
  return {
    id: ANA_ID,
    username: 'ana',
    displayName: 'Ana García',
    theme: 'dark',
    contrast: false,
    role: 'user',
    services: ['personal'],
    sections: expandSections(['personal']),
    mustChangePassword: false,
    impersonation: {
      by: { id: ADMIN.id, username: 'martin' },
      allowWrites,
      startedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + minutesLeft * 60_000).toISOString(),
    },
  };
}

function setup(api: Partial<ApiClient> = {}) {
  const reload = { go: vi.fn() };
  const sync = { announce: vi.fn(), changed: new Subject<void>() };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: ApiClient, useValue: api },
      { provide: PageReload, useValue: reload },
      { provide: SessionSync, useValue: sync },
    ],
  });
  return { auth: TestBed.inject(AuthStore), reload, sync, notices: TestBed.inject(NoticeService) };
}

describe('AuthStore while viewing the app as another user', () => {
  it('starting opens the app again from scratch at its first section', () => {
    const impersonate = vi.fn(() => of(viewing()));
    const { auth, reload } = setup({ impersonate });
    auth.user.set(ADMIN);
    auth.startImpersonation(ANA_ID, true).subscribe();
    expect(impersonate).toHaveBeenCalledWith(ANA_ID, true);
    expect(reload.go).toHaveBeenCalledWith('/');
  });

  it('ending opens the admin app again at the page of the user that was on view', () => {
    const { auth, reload } = setup({ stopImpersonation: () => of(ADMIN) });
    auth.user.set(viewing());
    expect(auth.impersonation()?.by.username).toBe('martin');
    auth.stopImpersonation().subscribe();
    expect(reload.go).toHaveBeenCalledWith(`/admin/usuarios/${ANA_ID}`);
  });

  it('a refresh that finds it ended on the server leaves instead of mixing users', () => {
    const { auth, reload } = setup({ me: () => of(ADMIN) });
    auth.user.set(viewing());
    auth.refresh().subscribe();
    expect(reload.go).toHaveBeenCalledWith(`/admin/usuarios/${ANA_ID}`);
    // The screens keep showing her until the page is replaced, never the admin's data under them.
    expect(auth.user()?.id).toBe(ANA_ID);
  });

  it('a refresh that finds a view begun elsewhere opens her app from scratch', () => {
    const { auth, reload } = setup({ me: () => of(viewing()) });
    auth.user.set(ADMIN);
    auth.refresh().subscribe();
    expect(reload.go).toHaveBeenCalledWith('/');
    // No strip over the admin's screens, nor her name on them, before the page is replaced.
    expect(auth.user()).toBe(ADMIN);
  });

  it('a refresh that finds another account opens the app from scratch too', () => {
    const { auth, reload } = setup({ me: () => of({ ...ADMIN, id: 'b'.repeat(24) }) });
    auth.user.set(ADMIN);
    auth.refresh().subscribe();
    expect(reload.go).toHaveBeenCalledWith('/');
  });

  it('logging out opens the login screen from scratch and tells the other tabs', () => {
    const { auth, reload, sync } = setup({ logout: () => of(undefined) });
    auth.user.set(viewing());
    auth.logout().subscribe();
    expect(auth.user()).toBeNull();
    expect(reload.go).toHaveBeenCalledWith('/login');
    expect(sync.announce).toHaveBeenCalled();
  });

  it('a page restored from the back/forward cache after leaving it checks again', () => {
    const me = vi.fn(() => of(viewing()));
    const { auth, reload } = setup({ impersonate: () => of(viewing()), me });
    auth.user.set(ADMIN);
    // The admin page left by starting the view; the browser keeps it as it was.
    auth.startImpersonation(ANA_ID, false).subscribe();
    auth.recheck().subscribe();
    expect(me).not.toHaveBeenCalled();
    // Back button: the same page shows again and must not stay the admin's.
    auth.pageRestored();
    auth.recheck().subscribe();
    expect(me).toHaveBeenCalledTimes(1);
    expect(reload.go).toHaveBeenLastCalledWith('/');
  });

  it('starting and ending tell the other tabs', () => {
    const { auth, sync } = setup({
      impersonate: () => of(viewing()),
      stopImpersonation: () => of(ADMIN),
    });
    auth.user.set(ADMIN);
    auth.startImpersonation(ANA_ID, false).subscribe();
    auth.user.set(viewing());
    auth.stopImpersonation().subscribe();
    expect(sync.announce).toHaveBeenCalledTimes(2);
  });

  it('checks the view of an answer only when it is not the one on screen, once at a time', () => {
    const answer = new Subject<User>();
    const me = vi.fn(() => answer.asObservable());
    const { auth, reload } = setup({ me });
    auth.user.set(ADMIN);
    auth.checkView(sessionView(ADMIN));
    expect(me).not.toHaveBeenCalled();
    auth.checkView(sessionView(viewing()));
    auth.checkView(sessionView(viewing()));
    expect(me).toHaveBeenCalledTimes(1);
    answer.next(viewing());
    answer.complete();
    expect(reload.go).toHaveBeenCalledWith('/');
    // Once the page is being replaced nothing else is checked.
    auth.checkView(sessionView(viewing()));
    expect(me).toHaveBeenCalledTimes(1);
  });
});

describe('authInterceptor while viewing the app as another user', () => {
  function intercept(status: number, code: string, message = 'Mensaje del servidor') {
    const ctx = setup();
    ctx.auth.user.set(viewing());
    const next = () =>
      throwError(
        () =>
          new HttpErrorResponse({
            status,
            url: '/api/lists',
            error: { error: { code, message } },
          }),
      );
    TestBed.runInInjectionContext(() =>
      authInterceptor(new HttpRequest('POST', '/api/lists', {}), next).subscribe({
        error: () => undefined,
      }),
    );
    return ctx;
  }

  it('a refused change in read-only mode says why', () => {
    const { notices, reload } = intercept(403, 'impersonation_read_only', 'Solo lectura');
    expect(notices.current()?.text).toBe('Solo lectura');
    expect(reload.go).not.toHaveBeenCalled();
  });

  it('a forbidden part says why too', () => {
    const { notices } = intercept(403, 'impersonation_forbidden', 'No en esta vista');
    expect(notices.current()?.text).toBe('No en esta vista');
  });
});

describe('authInterceptor and whose app the session shows', () => {
  const headers = (user: User) => new HttpHeaders({ [SESSION_VIEW_HEADER]: sessionView(user) });

  function run(shown: User, answer: () => Observable<unknown>, me = of(viewing())) {
    const ctx = setup({ me: () => me });
    ctx.auth.user.set(shown);
    TestBed.runInInjectionContext(() =>
      authInterceptor(new HttpRequest('GET', '/api/admin/users'), answer as never).subscribe({
        error: () => undefined,
      }),
    );
    return ctx;
  }

  it('an answer for the app on screen changes nothing', () => {
    const { reload } = run(ADMIN, () => of(new HttpResponse({ headers: headers(ADMIN) })));
    expect(reload.go).not.toHaveBeenCalled();
  });

  it('an answer for another app (a tab left open before the view began) opens the right one', () => {
    const { reload } = run(ADMIN, () => of(new HttpResponse({ headers: headers(viewing()) })));
    expect(reload.go).toHaveBeenCalledWith('/');
  });

  it('a page that does not know about the view is opened again, without a notice', () => {
    const { reload, notices } = run(ADMIN, () =>
      throwError(
        () =>
          new HttpErrorResponse({
            status: 403,
            headers: headers(viewing()),
            error: { error: { code: 'impersonation_forbidden', message: 'No en esta vista' } },
          }),
      ),
    );
    expect(reload.go).toHaveBeenCalledWith('/');
    expect(notices.current()).toBeNull();
  });

  it('when it ended on the server (409, the session the admin again) the admin app opens', () => {
    const { reload } = run(
      viewing(),
      () =>
        throwError(
          () =>
            new HttpErrorResponse({
              status: 409,
              headers: headers(ADMIN),
              error: { error: { code: 'impersonation_ended', message: 'Terminada' } },
            }),
        ),
      of(ADMIN),
    );
    expect(reload.go).toHaveBeenCalledWith(`/admin/usuarios/${ANA_ID}`);
  });

  it('a page still on the view after it ended elsewhere goes back to the admin', () => {
    const { reload } = run(
      viewing(),
      () => of(new HttpResponse({ headers: headers(ADMIN) })),
      of(ADMIN),
    );
    expect(reload.go).toHaveBeenCalledWith(`/admin/usuarios/${ANA_ID}`);
  });
});

describe('guestGuard', () => {
  it('with a session (also a view as another user) the app opens instead of login', async () => {
    const { auth } = setup();
    auth.user.set(viewing());
    const result = await TestBed.runInInjectionContext(() =>
      firstValueFrom(guestGuard({} as never, {} as never) as Observable<boolean | UrlTree>),
    );
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/');
  });

  it('without one, login opens', async () => {
    const { auth } = setup({ me: () => throwError(() => ({ status: 401 })) });
    auth.clear();
    const result = await TestBed.runInInjectionContext(() =>
      firstValueFrom(guestGuard({} as never, {} as never) as Observable<boolean | UrlTree>),
    );
    expect(result).toBe(true);
  });
});

describe('ImpersonationBar', () => {
  function render(user: User, api: Partial<ApiClient> = {}) {
    const ctx = setup(api);
    ctx.auth.user.set(user);
    const fixture = TestBed.createComponent(ImpersonationBar);
    fixture.detectChanges();
    return { ...ctx, fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('says whose app it is, the mode and until when', () => {
    const { el } = render(viewing());
    expect(el.textContent).toContain('Estás viendo la app como Ana García');
    expect(el.textContent).toContain('@ana');
    expect(el.textContent).toContain('Solo lectura');
    expect(el.textContent).toMatch(/hasta las \d{2}:\d{2}/);
  });

  it('marks when changes are allowed', () => {
    const { el } = render(viewing(true));
    expect(el.querySelector('.badge.danger')?.textContent).toContain('Cambios permitidos');
  });

  it('shows nothing for a normal session', () => {
    const { el } = render(ADMIN);
    expect(el.textContent?.trim()).toBe('');
  });

  it('the button goes back to the admin account', () => {
    const stopImpersonation = vi.fn(() => of(ADMIN));
    const { el, fixture, reload } = render(viewing(), { stopImpersonation });
    el.querySelector<HTMLButtonElement>('.back')!.click();
    fixture.detectChanges();
    expect(stopImpersonation).toHaveBeenCalled();
    expect(reload.go).toHaveBeenCalledWith(`/admin/usuarios/${ANA_ID}`);
  });

  it('ends the view by itself when its time runs out', () => {
    vi.useFakeTimers();
    try {
      const stopImpersonation = vi.fn(() => of(ADMIN));
      render(viewing(false, 1), { stopImpersonation });
      TestBed.tick();
      expect(stopImpersonation).not.toHaveBeenCalled();
      vi.advanceTimersByTime(60_000);
      expect(stopImpersonation).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ThemeService while viewing the app as another user', () => {
  it('a theme change applies for the visit but is not saved in their account', () => {
    const updateMe = vi.fn(() => of(ADMIN));
    const { auth } = setup({ updateMe });
    auth.user.set(viewing());
    const theme = TestBed.inject(ThemeService);
    theme.set('light');
    theme.setContrast(true);
    expect(theme.preference()).toBe('light');
    expect(theme.contrast()).toBe(true);
    expect(updateMe).not.toHaveBeenCalled();
  });
});
