import { DeferBlockState, TestBed } from '@angular/core/testing';
import { SERVICE_IDS } from '@rayrecords/shared';
import { Router, provideRouter } from '@angular/router';
import type { PasswordResetRequestInfo, UpdateUser } from '@rayrecords/shared';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ApiClient } from './core/api/api-client';
import { AuthStore } from './core/auth/auth.store';
import { InspectorService } from './core/inspector/inspector.service';
import { NoticeService } from './core/ui/notice.service';
import { App, resetRequestsNotice } from './app';

describe('App', () => {
  /** Saving the theme answers with the user as the server would return it. */
  const updateMe = vi.fn((input: UpdateUser) =>
    of({
      id: 'a'.repeat(24),
      username: 'martin',
      role: 'user' as const,
      services: [...SERVICE_IDS],
      mustChangePassword: false,
      theme: 'light' as const,
      contrast: false,
      ...input,
    }),
  );

  /** The pending «forgot password» requests an admin is told about on entering. */
  let resetRequests: PasswordResetRequestInfo[] = [];
  const passwordResetRequests = vi.fn(() => of(resetRequests));

  beforeEach(async () => {
    resetRequests = [];
    passwordResetRequests.mockClear();
    // The theme leaves a copy in the browser: each test starts without one.
    localStorage.clear();
    document.documentElement.removeAttribute('data-contrast');
    updateMe.mockClear();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        {
          provide: ApiClient,
          useValue: {
            lists: () => of([]),
            updateMe,
            passwordResetRequests,
            business: () =>
              of({
                logo: '',
                name: '',
                address: '',
                taxId: '',
                footer: '',
                giftDays: 15,
                giftNote: '',
                voucherDays: 180,
                voucherNote: '',
              }),
          },
        },
      ],
    }).compileComponents();
  });

  function render(loggedIn: boolean) {
    if (loggedIn)
      TestBed.inject(AuthStore).user.set({
        id: 'a'.repeat(24),
        username: 'martin',
        theme: 'system',
        contrast: false,
        role: 'user',
        services: ['personal', 'management', 'restaurant'],
        mustChangePassword: false,
      });
    const fixture = TestBed.createComponent(App);
    return fixture.whenStable().then(() => fixture.nativeElement as HTMLElement);
  }

  it('with a session shows the brand and the main navigation', async () => {
    const el = await render(true);

    expect(el.querySelector('.brand')?.textContent).toContain('RayRecords');
    const links = [...el.querySelectorAll('nav a')].map((a) => a.textContent?.trim());
    expect(links).toEqual(['Notas', 'Listas', 'Calendario', 'Gastos']);
  });

  it('the first level offers the areas and marks the personal one', async () => {
    const el = await render(true);
    const tabs = [...el.querySelectorAll('header .areas a')];

    expect(tabs.map((a) => a.querySelector('.tab-text:not(.short)')?.textContent?.trim())).toEqual([
      'Personal',
      'Gestión',
      'Restauración',
    ]);
    expect(tabs[0]?.getAttribute('aria-current')).toBe('true');
    expect(tabs[1]?.getAttribute('aria-current')).toBeNull();
  });

  it('inside management the second level lists the management sections', async () => {
    TestBed.inject(AuthStore).user.set({
      id: 'a'.repeat(24),
      username: 'martin',
      theme: 'system',
      contrast: false,
      role: 'user',
      services: ['personal', 'management', 'restaurant'],
      mustChangePassword: false,
    });
    const router = TestBed.inject(Router);
    router.resetConfig([{ path: '**', children: [] }]);
    const fixture = TestBed.createComponent(App);
    await router.navigateByUrl('/gestion/stock');
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const links = [...el.querySelectorAll('header nav a')].map((a) => a.textContent?.trim());
    expect(links).toEqual([
      'Dashboard',
      'Stock',
      'Ventas',
      'Tickets',
      'Caja',
      'Compras',
      'Proveedores',
      'Exportación',
    ]);
    const tabs = [...el.querySelectorAll('header .areas a')];
    expect(tabs[1]?.getAttribute('aria-current')).toBe('true');
  });

  it('switching area returns to the last section visited in it', async () => {
    TestBed.inject(AuthStore).user.set({
      id: 'a'.repeat(24),
      username: 'martin',
      theme: 'system',
      contrast: false,
      role: 'user',
      services: ['personal', 'management', 'restaurant'],
      mustChangePassword: false,
    });
    const router = TestBed.inject(Router);
    router.resetConfig([{ path: '**', children: [] }]);
    const fixture = TestBed.createComponent(App);
    const el = fixture.nativeElement as HTMLElement;
    const hrefs = () =>
      [...el.querySelectorAll('header .areas a')].map((a) => a.getAttribute('href'));

    await router.navigateByUrl('/gastos');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(hrefs()).toEqual(['/gastos', '/gestion/dashboard', '/restauracion/reservas']);

    await router.navigateByUrl('/gestion/tickets');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(hrefs()).toEqual(['/gastos', '/gestion/tickets', '/restauracion/reservas']);
  });

  it('with a session includes the logout button and no capture bar', async () => {
    const el = await render(true);

    expect(el.querySelector('app-capture-bar')).toBeNull();
    expect(el.querySelector('header .logout')?.getAttribute('aria-label')).toContain('martin');
  });

  it('with a session offers the command palette, and the user at the far right of the bar', async () => {
    const el = await render(true);

    expect(el.querySelector('header .palette-trigger')?.textContent).toContain('Ctrl K');
    const end = el.querySelector('header .end')!;
    expect(end.lastElementChild?.classList.contains('user-menu')).toBe(true);
    expect(el.querySelector('header .user-button .avatar')?.textContent?.trim()).toBe('M');
    expect(el.querySelector('header .theme-choice')).not.toBeNull();
  });

  it('the theme can be light or dark, and an old account with the system one still shows', async () => {
    const el = await render(true);
    const buttons = [...el.querySelectorAll<HTMLButtonElement>('header .theme-choice button')];
    const choice = (label: string) => buttons.find((node) => node.textContent?.trim() === label)!;

    expect(buttons.map((node) => node.textContent?.trim())).toEqual(['Claro', 'Oscuro']);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    choice('Oscuro').click();
    TestBed.flushEffects();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(choice('Oscuro').getAttribute('aria-pressed')).toBe('true');
    choice('Claro').click();
    TestBed.flushEffects();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    // Each choice is saved in the account.
    expect(updateMe.mock.calls.map(([input]) => input.theme)).toEqual(['dark', 'light']);
  });

  it('the high contrast switch works with either theme and is saved in the account', async () => {
    TestBed.inject(AuthStore).user.set({
      id: 'a'.repeat(24),
      username: 'martin',
      theme: 'light',
      contrast: false,
      role: 'user',
      services: ['personal', 'management', 'restaurant'],
      mustChangePassword: false,
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const toggle = el.querySelector<HTMLButtonElement>('header .contrast-switch')!;
    const html = document.documentElement;

    expect(toggle.getAttribute('role')).toBe('switch');
    expect(toggle.textContent).toContain('Alto contraste');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(html.hasAttribute('data-contrast')).toBe(false);

    toggle.click();
    await fixture.whenStable();
    expect(html.getAttribute('data-contrast')).toBe('high');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(localStorage.getItem('rayrecords.contrast')).toBe('1');
    // The theme does not change with it.
    expect(html.getAttribute('data-theme')).toBe('light');

    toggle.click();
    await fixture.whenStable();
    expect(html.hasAttribute('data-contrast')).toBe(false);
    expect(updateMe.mock.calls.map(([input]) => input)).toEqual([
      { contrast: true },
      { contrast: false },
    ]);
  });

  it('uses the high contrast saved in the account', async () => {
    TestBed.inject(AuthStore).user.set({
      id: 'a'.repeat(24),
      username: 'martin',
      theme: 'dark',
      contrast: true,
      role: 'user',
      services: ['personal', 'management', 'restaurant'],
      mustChangePassword: false,
    });
    await render(false);
    TestBed.flushEffects();

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-contrast')).toBe('high');
    expect(updateMe).not.toHaveBeenCalled();
  });

  it('uses the theme saved in the account, whatever the system says', async () => {
    TestBed.inject(AuthStore).user.set({
      id: 'a'.repeat(24),
      username: 'martin',
      theme: 'dark',
      contrast: false,
      role: 'user',
      services: ['personal', 'management', 'restaurant'],
      mustChangePassword: false,
    });
    await render(false);
    TestBed.flushEffects();

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(updateMe).not.toHaveBeenCalled();
    // The browser keeps a copy so the next load paints it before the session is known.
    expect(localStorage.getItem('rayrecords.theme')).toBe('dark');
  });

  it('has no button to go back to the system theme', async () => {
    const el = await render(true);
    expect(el.querySelector('header .theme-system')).toBeNull();
    expect(el.textContent).not.toContain('Tema del sistema');
    expect(el.textContent).not.toContain('Sistema');
  });

  it('starts from the system theme when it is dark', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-color-scheme: dark'),
      addEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    try {
      await render(true);
      TestBed.flushEffects();

      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    } finally {
      window.matchMedia = original;
    }
  });

  it('the user button opens and closes the menu with the theme toggle and logout', async () => {
    TestBed.inject(AuthStore).user.set({
      id: 'a'.repeat(24),
      username: 'martin',
      theme: 'system',
      contrast: false,
      role: 'user',
      services: ['personal', 'management', 'restaurant'],
      mustChangePassword: false,
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = el.querySelector<HTMLElement>('header .user-button')!;
    const actions = el.querySelector('header .actions')!;
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');

    expect(actions.classList.contains('open')).toBe(false);
    button.click();
    fixture.detectChanges();
    expect(actions.classList.contains('open')).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(actions.querySelector('.theme-choice')).not.toBeNull();
    expect(actions.querySelector('.who')?.textContent?.trim()).toBe('martin');
    expect(actions.querySelector('.logout')).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled(); // opening the menu must not leave the screen

    button.click();
    fixture.detectChanges();
    expect(actions.classList.contains('open')).toBe(false);

    button.click();
    fixture.detectChanges(); // the outside-click listener is attached while the menu is open
    document.body.click(); // a tap outside closes it
    fixture.detectChanges();
    expect(actions.classList.contains('open')).toBe(false);
  });

  it('without a session shows no navigation', async () => {
    const el = await render(false);

    expect(el.querySelector('header')).toBeNull();
    expect(el.querySelector('app-capture-bar')).toBeNull();
  });

  it('offers the element inspector to an admin only', async () => {
    expect((await render(true)).querySelector('app-element-inspector')).toBeNull();

    TestBed.inject(AuthStore).user.set({
      id: 'a'.repeat(24),
      username: 'martin',
      theme: 'system',
      contrast: false,
      role: 'admin',
      services: ['personal', 'management', 'restaurant'],
      mustChangePassword: false,
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    // The tool is deferred until the browser is idle: the test asks for it right away. It is the
    // deferred block before the last one (the palette has its own before it, the toast after).
    const deferred = (await fixture.getDeferBlocks()).at(-2)!;
    await deferred.render(DeferBlockState.Complete);
    const el = fixture.nativeElement as HTMLElement;

    const fab = () => el.querySelector('app-element-inspector .fab');
    expect(fab()?.getAttribute('aria-label')).toBe('Seleccionar un elemento');

    // The user menu starts it too: it is the way in on a phone, where the button is hidden.
    el.querySelector<HTMLButtonElement>('.user-button')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.actions .inspect')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.actions')!.classList.contains('open')).toBe(false);
    expect(fab()?.getAttribute('aria-pressed')).toBe('true');
    TestBed.inject(InspectorService).picking.set(false);
  });

  describe('services and roles', () => {
    function renderAs(overrides: Record<string, unknown>) {
      TestBed.inject(AuthStore).user.set({
        id: 'b'.repeat(24),
        username: 'ana',
        theme: 'light',
        contrast: false,
        role: 'user',
        services: ['personal'],
        mustChangePassword: false,
        ...overrides,
      });
      // The shell sends a user to the screen they may be on; here the router has no routes.
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      const fixture = TestBed.createComponent(App);
      return fixture.whenStable().then(() => {
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
      });
    }

    it('a user only sees the sections of their services, and no area without any', async () => {
      const el = await renderAs({});
      const tabs = [...el.querySelectorAll('header .areas a')].map((a) => a.textContent?.trim());
      expect(tabs).toEqual(['Personal']);
      const links = [...el.querySelectorAll('header nav a')].map((a) => a.textContent?.trim());
      expect(links).toEqual(['Notas', 'Listas', 'Calendario', 'Gastos']);
    });

    it('a booking page shows no header, and keeps a user of any service', async () => {
      const router = TestBed.inject(Router);
      router.resetConfig([{ path: '**', children: [] }]);
      await router.navigateByUrl('/@peluqueria-lua');
      const el = await renderAs({ services: ['appointments'] });
      expect(el.querySelector('header')).toBeNull();
      expect(router.navigateByUrl).not.toHaveBeenCalled();
    });

    it('management and restaurant are separate areas, each of its own service', async () => {
      const el = await renderAs({ services: ['restaurant'] });
      const tabs = [...el.querySelectorAll('header .areas a .tab-text:not(.short)')].map((a) =>
        a.textContent?.trim(),
      );
      expect(tabs).toEqual(['Restauración']);
    });

    it('an admin also gets the administration area', async () => {
      const el = await renderAs({ role: 'admin', services: [...SERVICE_IDS] });
      // The full label; a phone shows the short one («Admin») instead.
      const tabs = [...el.querySelectorAll('header .areas a .tab-text:not(.short)')].map((a) =>
        a.textContent?.trim(),
      );
      expect(tabs).toEqual(['Personal', 'Gestión', 'Restauración', 'Citas', 'Administración']);
    });

    it('the user menu shows the name and email, «Mi cuenta» and, for admins, «Administración»', async () => {
      const el = await renderAs({ displayName: 'Ana García', email: 'ana@ejemplo.es' });
      expect(el.querySelector('.account .who')?.textContent).toContain('Ana García');
      expect(el.querySelector('.account .app-name')?.textContent).toContain('ana@ejemplo.es');
      expect(el.querySelector('.account-link')?.textContent).toContain('Mi cuenta');
      expect(el.querySelector('.admin-link')).toBeNull();
    });

    it('for an admin the menu leads to the administration', async () => {
      const el = await renderAs({ role: 'admin', services: [...SERVICE_IDS] });
      expect(el.querySelector('.admin-link')?.textContent).toContain('Administración');
      // On a phone the tab reads «Admin»; the full name stays for screen readers.
      const tab = el.querySelector('header .areas a[aria-label="Administración"]');
      expect(tab?.querySelector('.tab-text.short')?.textContent?.trim()).toBe('Admin');
    });

    it('a user who loses the service of the screen on view is moved, with one notice', async () => {
      vi.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue('/notas');
      await renderAs({});
      const navigate = TestBed.inject(Router).navigateByUrl;
      expect(navigate).not.toHaveBeenCalled();
      // An admin took personal away: the interceptor reads the user again, the shell follows.
      TestBed.inject(AuthStore).user.update(
        (user) => user && { ...user, services: ['restaurant'] },
      );
      TestBed.tick();
      expect(navigate).toHaveBeenCalledWith('/restauracion/reservas');
      expect(TestBed.inject(NoticeService).current()?.text).toBe(
        'Ya no tienes acceso a esa sección.',
      );
    });

    it('while a password change is pending there is no navigation nor palette', async () => {
      const el = await renderAs({ mustChangePassword: true, role: 'admin' });
      expect(TestBed.inject(Router).navigateByUrl).toHaveBeenCalledWith('/cuenta/contrasena');
      expect(el.querySelector('header .areas')).toBeNull();
      expect(el.querySelector('.palette-trigger')).toBeNull();
      expect(el.querySelector('app-command-palette')).toBeNull();
      expect(el.querySelector('.account-link')).toBeNull();
      expect(el.querySelector('app-element-inspector')).toBeNull();
      // Logging out stays available.
      expect(el.querySelector('.logout')).not.toBeNull();
    });
  });

  describe('pending password requests', () => {
    const ANA: PasswordResetRequestInfo = {
      id: 'c'.repeat(24),
      username: 'ana',
      displayName: 'Ana Martínez',
      requestedAt: '2026-12-10T09:00:00.000Z',
    };

    function enterAs(overrides: Record<string, unknown>) {
      TestBed.inject(AuthStore).user.set({
        id: 'a'.repeat(24),
        username: 'martin',
        theme: 'light',
        contrast: false,
        role: 'admin',
        services: [...SERVICE_IDS],
        mustChangePassword: false,
        ...overrides,
      });
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      const fixture = TestBed.createComponent(App);
      return fixture.whenStable().then(() => fixture);
    }

    it('one request names the person and opens their Seguridad tab', () => {
      expect(resetRequestsNotice([ANA])).toEqual({
        text: 'Ana Martínez ha solicitado restablecer su contraseña.',
        action: {
          label: 'Ver usuario',
          url: '/admin/usuarios/' + ANA.id,
          queryParams: { tab: 'seguridad' },
        },
      });
      const { displayName: _, ...plain } = ANA;
      expect(resetRequestsNotice([plain])?.text).toBe(
        'ana ha solicitado restablecer su contraseña.',
      );
    });

    it('several are counted and open the users list filtered by them', () => {
      expect(resetRequestsNotice([ANA, { ...ANA, id: 'd'.repeat(24) }])).toEqual({
        text: '2 usuarios han solicitado restablecer la contraseña.',
        action: {
          label: 'Ver usuarios',
          url: '/admin/usuarios',
          queryParams: { estado: 'reset-requested' },
        },
      });
      expect(resetRequestsNotice([])).toBeNull();
    });

    it('an admin entering the app gets the notice with its link, once', async () => {
      resetRequests = [ANA];
      const fixture = await enterAs({});
      expect(passwordResetRequests).toHaveBeenCalledTimes(1);
      const notices = TestBed.inject(NoticeService);
      expect(notices.current()).toMatchObject({
        text: 'Ana Martínez ha solicitado restablecer su contraseña.',
        icon: 'key',
      });

      await (await fixture.getDeferBlocks()).at(-1)!.render(DeferBlockState.Complete);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      const link = el.querySelector<HTMLAnchorElement>('app-toast .notice-action')!;
      expect(link.textContent?.trim()).toBe('Ver usuario');
      expect(link.getAttribute('href')).toBe('/admin/usuarios/' + ANA.id + '?tab=seguridad');

      // Reading the same user again (focus, an edit) does not ask again.
      TestBed.inject(AuthStore).user.update((user) => user && { ...user, theme: 'dark' });
      await fixture.whenStable();
      expect(passwordResetRequests).toHaveBeenCalledTimes(1);
    });

    it('nothing pending shows nothing', async () => {
      await enterAs({});
      expect(passwordResetRequests).toHaveBeenCalledTimes(1);
      expect(TestBed.inject(NoticeService).current()).toBeNull();
    });

    it('a plain user, or an admin who must change the password, is not asked', async () => {
      resetRequests = [ANA];
      await enterAs({ role: 'user', services: ['personal'] });
      expect(passwordResetRequests).not.toHaveBeenCalled();
      TestBed.inject(AuthStore).clear();
      await enterAs({ mustChangePassword: true });
      expect(passwordResetRequests).not.toHaveBeenCalled();
    });
  });
});
