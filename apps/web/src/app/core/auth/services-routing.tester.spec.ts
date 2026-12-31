import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { type ServiceId, type User, expandSections } from '@rayrecords/shared';
import { of } from 'rxjs';
import { routes } from '../../app.routes';
import { ApiClient } from '../api/api-client';
import { goShortcutTarget, adjacentSection } from '../palette/go-shortcuts';
import { NoticeService } from '../ui/notice.service';
import { AuthStore } from './auth.store';

/*
 * The three services against the real route table: deep links of the other services, the landing
 * page of each single-service user and a user with no service at all (no loop, no crash).
 */
describe('services and routes (tester)', () => {
  function user(services: ServiceId[]): User {
    return {
      id: 'a'.repeat(24),
      username: 'ana',
      theme: 'light',
      contrast: false,
      role: 'user',
      services,
      sections: expandSections(services),
      mustChangePassword: false,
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

  it('a personal-only user typing restaurant or management addresses stays in personal', async () => {
    const router = setup(user(['personal']));
    for (const url of [
      '/restauracion',
      '/restauracion/plano',
      '/restauracion/reservas?nueva=1',
      '/gestion',
      '/gestion/caja',
      '/admin/usuarios',
    ]) {
      expect(await land(router, url), url).toBe('/notas');
    }
    expect(TestBed.inject(NoticeService).current()?.text).toBeTruthy();
  });

  it('a restaurant-only user lands on the reservations, also from personal or management links', async () => {
    const router = setup(user(['restaurant']));
    expect(await land(router, '/')).toBe('/restauracion/reservas');
    expect(await land(router, '/notas')).toBe('/restauracion/reservas');
    expect(await land(router, '/gestion/stock')).toBe('/restauracion/reservas');
    expect(await land(router, '/restauracion/plano')).toBe('/restauracion/plano');
  });

  it('a management-only user lands on the dashboard and cannot open the restaurant', async () => {
    const router = setup(user(['management']));
    expect(await land(router, '/')).toBe('/dashboard');
    expect(await land(router, '/restauracion/servicio')).toBe('/dashboard');
    expect(await land(router, '/calendario')).toBe('/dashboard');
  });

  it('the old addresses of the exports lead to the common one', async () => {
    const router = setup(user(['management', 'appointments']));
    for (const url of ['/gestion/exportacion', '/gestion/caja/exportar', '/citas/exportacion']) {
      expect(await land(router, url), url).toBe('/exportacion');
    }
  });

  it('a user with no service ends on the account from any address, without looping', async () => {
    const router = setup(user([]));
    for (const url of ['/', '/notas', '/gestion/caja', '/restauracion/plano']) {
      expect(await land(router, url), url).toBe('/cuenta');
    }
    // Any other name can be the page of a business, open to everybody.
    expect(await land(router, '/barberia-pepe')).toBe('/barberia-pepe');
  });

  it('the "go" shortcuts and the section walk follow the services', () => {
    const shift = (key: string) => ({
      key,
      shiftKey: true,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
    });
    const restaurant = user(['restaurant']);
    for (const key of ['N', 'L', 'C', 'G']) {
      expect(goShortcutTarget(shift(key), restaurant), key).toBeNull();
      expect(goShortcutTarget(shift(key), user(['personal'])), key).not.toBeNull();
    }
    expect(goShortcutTarget(shift('N'), user([]))).toBeNull();
    expect(adjacentSection('/restauracion/reservas', 1, restaurant)).toBe('/restauracion/servicio');
    expect(adjacentSection('/restauracion/ajustes', 1, restaurant)).toBeNull();
    // The walk never leaves the area, even for a user with every service.
    expect(
      adjacentSection('/gestion/proveedores', 1, user(['personal', 'management', 'restaurant'])),
    ).toBeNull();
  });
});
