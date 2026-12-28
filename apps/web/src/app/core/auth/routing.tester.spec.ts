import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { type ServiceId, type User, expandSections } from '@rayrecords/shared';
import { of } from 'rxjs';
import { routes } from '../../app.routes';
import { ApiClient } from '../api/api-client';
import { AuthStore } from './auth.store';

/*
 * The real route table (spec section 11): every lazy route, nested addresses included, is guarded
 * by its service; the root goes to the first allowed section; a pending password change keeps the
 * user on its screen. Any API call answers an empty value, so the screens that do load stay quiet.
 */
describe('app routes and access (tester)', () => {
  function user(services: ServiceId[], overrides: Partial<User> = {}): User {
    return {
      id: 'a'.repeat(24),
      username: 'ana',
      theme: 'light',
      contrast: false,
      role: 'user',
      services,
      sections: expandSections(services),
      mustChangePassword: false,
      ...overrides,
    };
  }

  function setup(signedIn: User) {
    const api = new Proxy(
      {},
      {
        get: (_target, name) =>
          name === 'me'
            ? () => of(signedIn)
            : () => of(name === 'noteBoard' ? { cards: [], groups: [] } : []),
      },
    );
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        { provide: ApiClient, useValue: api },
      ],
    });
    TestBed.inject(AuthStore).user.set(signedIn);
    return TestBed.inject(Router);
  }

  async function land(router: Router, url: string): Promise<string> {
    await router.navigateByUrl(url);
    return router.url.split('?')[0]!;
  }

  it('a nested list address without personal goes to the first allowed section', async () => {
    const router = setup(user(['management']));
    expect(await land(router, '/listas/compras')).toBe('/gestion/dashboard');
  });

  it('a nested management address without management is refused', async () => {
    const router = setup(user(['personal', 'restaurant']));
    expect(await land(router, '/gestion/tickets')).toBe('/notas');
  });

  it('the administration is refused to a user with every service', async () => {
    const router = setup(user(['personal', 'management', 'restaurant']));
    expect(await land(router, '/admin/actividad')).toBe('/notas');
  });

  it('the root of a user with management only opens the dashboard', async () => {
    const router = setup(user(['management']));
    expect(await land(router, '/')).toBe('/gestion/dashboard');
  });

  it('a user with no service lands on their account, which always opens', async () => {
    const router = setup(user([]));
    expect(await land(router, '/')).toBe('/cuenta');
  });

  it('a pending password change keeps every address on the change screen', async () => {
    const router = setup(user(['personal'], { mustChangePassword: true }));
    expect(await land(router, '/notas')).toBe('/cuenta/contrasena');
    expect(await land(router, '/cuenta')).toBe('/cuenta/contrasena');
    expect(await land(router, '/')).toBe('/cuenta/contrasena');
  });

  it('the reset page is public and opens even with a session', async () => {
    const router = setup(user(['personal']));
    expect(await land(router, '/restablecer?token=abc')).toBe('/restablecer');
  });
});
