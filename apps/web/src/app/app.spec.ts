import { DeferBlockState, TestBed } from '@angular/core/testing';
import { SERVICE_IDS, expandSections } from '@rayrecords/shared';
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
      sections: expandSections([...SERVICE_IDS]),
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
        sections: expandSections(['personal', 'management', 'restaurant']),
        mustChangePassword: false,
      });
    const fixture = TestBed.createComponent(App);
    return fixture.whenStable().then(() => fixture.nativeElement as HTMLElement);
  }

  const screens = (el: HTMLElement) =>
    [...el.querySelectorAll('nav a .name')].map((name) => name.textContent?.trim());

  it('with a session shows the brand and the main navigation', async () => {
    const el = await render(true);

    expect(el.querySelector('.brand')?.textContent).toContain('RayRecords');
    const nav = el.querySelector('nav')!;
    expect(nav.getAttribute('aria-label')).toBe('Pantallas');
    expect(screens(el)).toEqual([
      ...['Notas', 'Listas', 'Calendario', 'Gastos'],
      ...['Dashboard', 'Stock', 'Ventas', 'Tickets'],
      ...['Caja', 'Compras', 'Proveedores', 'Exportación'],
      ...['Reservas', 'Servicio', 'Plano', 'Ajustes'],
    ]);
    // The page is the only scroller, beside the bar.
    expect(el.querySelector('.shell > app-side-bar + main')?.id).toBe('app-content');
  });

  it('marks the page once it has moved, for the fade under the top bar', async () => {
    const main = (await render(true)).querySelector('main')!;
    const scrollTo = (top: number) => {
      main.scrollTop = top;
      main.dispatchEvent(new Event('scroll'));
      return main.classList.contains('scrolled');
    };
    Object.defineProperty(main, 'scrollTop', { value: 0, writable: true });
    expect(scrollTo(40)).toBe(true);
    expect(scrollTo(0)).toBe(false);
  });

  it('with a session includes the logout button and no capture bar', async () => {
    const el = await render(true);

    expect(el.querySelector('app-capture-bar')).toBeNull();
    expect(el.querySelector('app-side-bar .logout')?.getAttribute('aria-label')).toContain(
      'martin',
    );
  });

  it('with a session offers the command palette, and the user at the foot of the bar', async () => {
    const el = await render(true);

    expect(el.querySelector('app-side-bar .palette-trigger')?.textContent).toContain('Ctrl K');
    expect(el.querySelector('.bar')?.lastElementChild?.tagName).toBe('APP-USER-MENU');
    expect(el.querySelector('app-side-bar .user-button .avatar')?.textContent?.trim()).toBe('M');
    expect(el.querySelector('app-side-bar .theme-choice')).not.toBeNull();
  });

  it('the theme can be light or dark, and an old account with the system one still shows', async () => {
    const el = await render(true);
    const buttons = [
      ...el.querySelectorAll<HTMLButtonElement>('app-side-bar .theme-choice button'),
    ];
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

  it('fades the page when the user picks a theme, and not when it comes with the account', async () => {
    const start = vi.fn((change: () => void) => {
      change();
      return { ready: Promise.resolve(), finished: Promise.resolve() };
    });
    Object.assign(document, { startViewTransition: start });
    try {
      const el = await render(true);
      expect(start).not.toHaveBeenCalled();
      const dark = [
        ...el.querySelectorAll<HTMLButtonElement>('app-side-bar .theme-choice button'),
      ].find((node) => node.textContent?.trim() === 'Oscuro')!;
      dark.click();
      expect(start).toHaveBeenCalledOnce();
      // Already changed when the browser takes the picture of the new look.
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    } finally {
      Reflect.deleteProperty(document, 'startViewTransition');
    }
  });

  it('the high contrast switch works with either theme and is saved in the account', async () => {
    TestBed.inject(AuthStore).user.set({
      id: 'a'.repeat(24),
      username: 'martin',
      theme: 'light',
      contrast: false,
      role: 'user',
      services: ['personal', 'management', 'restaurant'],
      sections: expandSections(['personal', 'management', 'restaurant']),
      mustChangePassword: false,
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const toggle = el.querySelector<HTMLInputElement>(
      'app-side-bar .contrast-switch [role=switch]',
    )!;
    const html = document.documentElement;

    expect(toggle.labels?.[0]?.textContent).toContain('Alto contraste');
    expect(toggle.checked).toBe(false);
    expect(html.hasAttribute('data-contrast')).toBe(false);

    toggle.click();
    await fixture.whenStable();
    expect(html.getAttribute('data-contrast')).toBe('high');
    expect(toggle.checked).toBe(true);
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
      sections: expandSections(['personal', 'management', 'restaurant']),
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
      sections: expandSections(['personal', 'management', 'restaurant']),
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
    expect(el.querySelector('app-side-bar .theme-system')).toBeNull();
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
      sections: expandSections(['personal', 'management', 'restaurant']),
      mustChangePassword: false,
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = el.querySelector<HTMLElement>('app-side-bar .user-button')!;
    const actions = el.querySelector('app-side-bar .actions')!;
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

    expect(el.querySelector('app-side-bar')).toBeNull();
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
      sections: expandSections(['personal', 'management', 'restaurant']),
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
    // Nothing floats over the page until the user menu starts it.
    expect(fab()).toBeNull();
    el.querySelector<HTMLButtonElement>('.user-button')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.actions .inspect')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.actions')!.classList.contains('open')).toBe(false);
    expect(fab()?.getAttribute('aria-label')).toBe('Dejar de seleccionar');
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
        sections: expandSections(['personal']),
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

    const groups = (el: HTMLElement) =>
      [...el.querySelectorAll('nav [role="group"]')].map((group) =>
        group.getAttribute('aria-label'),
      );

    it('a user only sees the sections of their services', async () => {
      const el = await renderAs({});
      expect(groups(el)).toEqual(['Personal']);
      expect(screens(el)).toEqual(['Notas', 'Listas', 'Calendario', 'Gastos']);
    });

    it('a booking page shows no side bar, and keeps a user of any service', async () => {
      const router = TestBed.inject(Router);
      router.resetConfig([{ path: '**', children: [] }]);
      await router.navigateByUrl('/peluqueria-lua');
      const el = await renderAs({ sections: expandSections(['appointments']) });
      expect(el.querySelector('app-side-bar')).toBeNull();
      expect(router.navigateByUrl).not.toHaveBeenCalled();
    });

    it('management and restaurant are separate areas, each of its own service', async () => {
      const el = await renderAs({ sections: expandSections(['restaurant']) });
      expect(groups(el)).toEqual(['Restauración']);
    });

    it('an admin also gets the administration area', async () => {
      const el = await renderAs({ role: 'admin', sections: expandSections([...SERVICE_IDS]) });
      expect(groups(el)).toEqual([
        'Personal',
        'Negocio',
        'Gestión',
        'Restauración',
        'Citas',
        'Administración',
      ]);
    });

    it('the user menu shows the name and email, and «Mi cuenta»', async () => {
      const el = await renderAs({ displayName: 'Ana García', email: 'ana@ejemplo.es' });
      expect(el.querySelector('.account .who')?.textContent).toContain('Ana García');
      expect(el.querySelector('.account .app-name')?.textContent).toContain('ana@ejemplo.es');
      expect(el.querySelector('.account-link')?.textContent).toContain('Mi cuenta');
    });

    it('a user who loses the service of the screen on view is moved, with one notice', async () => {
      vi.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue('/notas');
      await renderAs({});
      const navigate = TestBed.inject(Router).navigateByUrl;
      expect(navigate).not.toHaveBeenCalled();
      // An admin took personal away: the interceptor reads the user again, the shell follows.
      TestBed.inject(AuthStore).user.update(
        (user) => user && { ...user, sections: expandSections(['restaurant']) },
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
      expect(el.querySelector('nav')).toBeNull();
      expect(el.querySelector('.brand')).not.toBeNull();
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
        sections: expandSections([...SERVICE_IDS]),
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
      await enterAs({ role: 'user', sections: expandSections(['personal']) });
      expect(passwordResetRequests).not.toHaveBeenCalled();
      TestBed.inject(AuthStore).clear();
      await enterAs({ mustChangePassword: true });
      expect(passwordResetRequests).not.toHaveBeenCalled();
    });
  });
});
