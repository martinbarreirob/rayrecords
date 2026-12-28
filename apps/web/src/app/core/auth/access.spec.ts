import { HttpErrorResponse, HttpRequest } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import {
  Router,
  UrlTree,
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
} from '@angular/router';
import { SERVICE_IDS, type ServiceId, type User, expandSections } from '@rayrecords/shared';
import { firstValueFrom, isObservable, of, throwError, type Observable } from 'rxjs';
import { vi } from 'vitest';
import { ApiClient } from '../api/api-client';
import { NoticeService } from '../ui/notice.service';
import { authChildGuard, authGuard, forcedPasswordGuard, homeGuard } from './auth.guard';
import { authInterceptor } from './auth.interceptor';
import { AuthStore } from './auth.store';

function user(overrides: Partial<User> = {}): User {
  return {
    id: 'a'.repeat(24),
    username: 'ana',
    theme: 'light',
    contrast: false,
    role: 'user',
    services: ['personal'],
    mustChangePassword: false,
    ...overrides,
    sections: overrides.sections ?? expandSections(overrides.services ?? ['personal']),
  };
}

function setup(api: Partial<Record<keyof ApiClient, unknown>> = {}, signedIn: User | null = null) {
  TestBed.configureTestingModule({
    providers: [{ provide: ApiClient, useValue: { me: () => throwError(() => 401), ...api } }],
  });
  const auth = TestBed.inject(AuthStore);
  if (signedIn) auth.user.set(signedIn);
  return {
    auth,
    router: TestBed.inject(Router),
    notices: TestBed.inject(NoticeService),
  };
}

/** Runs a guard and answers `true` or the address it redirects to. */
async function outcome(
  guard: (route: ActivatedRouteSnapshot, state: RouterStateSnapshot) => unknown,
  url = '/',
): Promise<true | string> {
  const result = TestBed.runInInjectionContext(() =>
    guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
  );
  const value = isObservable(result) ? await firstValueFrom(result as Observable<unknown>) : result;
  if (value === true) return true;
  return TestBed.inject(Router).serializeUrl(value as UrlTree);
}

describe('authChildGuard and the services', () => {
  it('lets through a user with the service', async () => {
    setup({}, user());
    expect(await outcome(authChildGuard, '/listas')).toBe(true);
  });

  it('sends a user without it to their first section, with a notice', async () => {
    const { notices } = setup({}, user());
    expect(await outcome(authChildGuard, '/restauracion/reservas')).toBe('/notas');
    expect(notices.current()?.text).toBe('No tienes acceso a esa sección.');
  });

  it('lets through only the sections of a service the user has', async () => {
    const { notices } = setup({}, user({ sections: ['management.sales', 'management.cash'] }));
    expect(await outcome(authChildGuard, '/gestion/ventas')).toBe(true);
    expect(await outcome(authChildGuard, '/gestion/stock')).toBe('/gestion/ventas');
    expect(notices.current()?.text).toBe('No tienes acceso a esa sección.');
  });

  it('a user with no service lands on their account', async () => {
    setup({}, user({ services: [] }));
    expect(await outcome(authChildGuard, '/gestion')).toBe('/cuenta');
  });

  it('asks for the session when the user is not known yet', async () => {
    const me = vi.fn(() => of(user({ services: ['management'] })));
    setup({ me });
    expect(await outcome(authChildGuard, '/gestion')).toBe(true);
    expect(me).toHaveBeenCalledOnce();
  });

  it('without a session, to login', async () => {
    setup();
    expect(await outcome(authChildGuard, '/listas')).toBe('/login?volver=%2Flistas');
  });
});

describe('authChildGuard and the administration', () => {
  it('lets an admin in', async () => {
    setup({}, user({ role: 'admin', services: [...SERVICE_IDS] }));
    expect(await outcome(authChildGuard, '/admin/usuarios')).toBe(true);
  });

  it('an admin with nothing else lands on the administration', async () => {
    setup({}, user({ role: 'admin', sections: [] }));
    expect(await outcome(homeGuard)).toBe('/admin/usuarios');
    expect(await outcome(authChildGuard, '/notas')).toBe('/admin/usuarios');
  });

  it('keeps a user with every service out', async () => {
    const { notices } = setup({}, user({ services: [...SERVICE_IDS] as ServiceId[] }));
    expect(await outcome(authChildGuard, '/admin/usuarios')).toBe('/notas');
    expect(notices.current()?.text).toMatch(/administrador/);
  });
});

describe('homeGuard', () => {
  it('goes to the first section the user may open', async () => {
    setup({}, user({ services: ['restaurant', 'management'] }));
    expect(await outcome(homeGuard)).toBe('/gestion/dashboard');
  });

  it('a restaurant-only user starts at the reservations', async () => {
    setup({}, user({ services: ['restaurant'] }));
    expect(await outcome(homeGuard)).toBe('/restauracion/reservas');
  });

  it('a user with nothing goes to their account', async () => {
    setup({}, user({ services: [] }));
    expect(await outcome(homeGuard)).toBe('/cuenta');
  });

  it('without a session, to login', async () => {
    setup();
    expect(await outcome(homeGuard)).toBe('/login');
  });
});

describe('forced password change', () => {
  it('while pending, every screen redirects to the change', async () => {
    setup({}, user({ mustChangePassword: true }));
    expect(await outcome(authGuard, '/listas')).toBe('/cuenta/contrasena');
    expect(await outcome(authChildGuard, '/cuenta')).toBe('/cuenta/contrasena');
  });

  it('the change itself opens', async () => {
    setup({}, user({ mustChangePassword: true }));
    expect(await outcome(authGuard, '/cuenta/contrasena')).toBe(true);
    expect(await outcome(forcedPasswordGuard, '/cuenta/contrasena')).toBe(true);
  });

  it('without a pending change, the change screen goes to the account', async () => {
    setup({}, user());
    expect(await outcome(forcedPasswordGuard, '/cuenta/contrasena')).toBe('/cuenta');
    expect(await outcome(authGuard, '/listas')).toBe(true);
  });
});

describe('authInterceptor on 403', () => {
  function forbid(code: string, api: Partial<Record<keyof ApiClient, unknown>> = {}, at = '/') {
    const context = setup(api, user());
    const navigateByUrl = vi.spyOn(context.router, 'navigateByUrl').mockResolvedValue(true);
    vi.spyOn(context.router, 'navigate').mockResolvedValue(true);
    vi.spyOn(context.router, 'url', 'get').mockReturnValue(at);
    const error = new HttpErrorResponse({
      status: 403,
      url: '/api/notes',
      error: { error: { code, message: 'x' } },
    });
    TestBed.runInInjectionContext(() =>
      authInterceptor(new HttpRequest('GET', '/api/notes'), () =>
        throwError(() => error),
      ).subscribe({ error: () => undefined }),
    );
    return { ...context, navigateByUrl };
  }

  // The interceptor only updates the user; the shell moves the screen and says why (see app.spec).
  it('password_change_required marks the user, and moves nothing itself', () => {
    const { auth, navigateByUrl } = forbid('password_change_required');
    expect(auth.user()?.mustChangePassword).toBe(true);
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('service_forbidden reads the user again, without a notice of its own', () => {
    // The admin took personal away meanwhile: the fresh user only has the restaurant.
    const me = vi.fn(() => of(user({ services: ['restaurant'] })));
    const { notices, navigateByUrl, auth } = forbid('service_forbidden', { me }, '/notas');
    expect(me).toHaveBeenCalledOnce();
    expect(auth.user()?.services).toEqual(['restaurant']);
    expect(notices.current()).toBeNull();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('service_forbidden on a screen that is still theirs says why the action failed', () => {
    // The user keeps personal: the screen stays, so the shell says nothing and the refusal would
    // otherwise go unexplained.
    const me = vi.fn(() => of(user()));
    const { notices, navigateByUrl } = forbid('service_forbidden', { me }, '/notas');
    expect(notices.current()?.text).toBe('No tienes acceso a esta sección.');
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('admin_only reads the user again too', () => {
    const me = vi.fn(() => of(user()));
    forbid('admin_only', { me }, '/admin/usuarios');
    expect(me).toHaveBeenCalledOnce();
  });

  it('a session gone meanwhile goes to login', () => {
    const me = vi.fn(() => throwError(() => new HttpErrorResponse({ status: 401 })));
    const { auth, router } = forbid('service_forbidden', { me }, '/notas');
    expect(auth.user()).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
  });

  it('another 403 is left to the screen', () => {
    const me = vi.fn(() => of(user()));
    const { notices, navigateByUrl, auth } = forbid('forbidden_origin', { me });
    expect(notices.current()).toBeNull();
    expect(navigateByUrl).not.toHaveBeenCalled();
    expect(me).not.toHaveBeenCalled();
    expect(auth.user()?.mustChangePassword).toBe(false);
  });
});

describe('AuthStore.refresh', () => {
  it('takes the fresh user', async () => {
    const { auth } = setup({ me: () => of(user({ services: ['management'] })) }, user());
    expect((await firstValueFrom(auth.refresh()))?.services).toEqual(['management']);
    expect(auth.user()?.services).toEqual(['management']);
  });

  it('a gone session forgets the user', async () => {
    const { auth } = setup(
      { me: () => throwError(() => new HttpErrorResponse({ status: 401 })) },
      user(),
    );
    expect(await firstValueFrom(auth.refresh())).toBeNull();
    expect(auth.user()).toBeNull();
  });

  it('a network failure keeps what is known', async () => {
    const { auth } = setup(
      { me: () => throwError(() => new HttpErrorResponse({ status: 0 })) },
      user(),
    );
    expect((await firstValueFrom(auth.refresh()))?.username).toBe('ana');
  });
});
