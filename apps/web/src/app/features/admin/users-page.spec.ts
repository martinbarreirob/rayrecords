import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import {
  type AdminCreateUser,
  type AdminUserDetail,
  type AdminUserSummary,
  expandSections,
  BASE_SECTIONS,
  SECTION_IDS,
  SERVICE_IDS,
  sectionsOf,
} from '@rayrecords/shared';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ApiClient } from '../../core/api/api-client';
import { providePrimeNgTheme } from '../../core/theme/provide-primeng';
import { UsersPage } from './users-page';

function summary(overrides: Partial<AdminUserSummary>): AdminUserSummary {
  return {
    id: '1'.repeat(24),
    username: 'ana',
    role: 'user',
    services: ['personal'],
    sections: expandSections(['personal']),
    status: 'active',
    createdAt: '2026-11-01T00:00:00.000Z',
    activeSessions: 1,
    locked: false,
    mustChangePassword: false,
    ...overrides,
  };
}

const USERS = [
  summary({ displayName: 'Ana García', email: 'ana@ejemplo.es' }),
  summary({
    id: '2'.repeat(24),
    username: 'luis',
    services: ['management'],
    sections: expandSections(['management']),
    locked: true,
    passwordResetRequestedAt: '2026-12-10T09:00:00.000Z',
  }),
  summary({
    id: '3'.repeat(24),
    username: 'martin',
    role: 'admin',
    services: [...SERVICE_IDS],
    sections: [...SECTION_IDS],
    lastLoginAt: '2026-12-09T08:00:00.000Z',
  }),
];

function detail(input: AdminCreateUser): AdminUserDetail {
  return {
    ...summary({ id: '9'.repeat(24), username: input.username, sections: input.sections ?? [] }),
    ...(input.displayName && { displayName: input.displayName }),
    activeSessions: 0,
    failedLogins: 0,
    primary: false,
    lastActiveAdmin: false,
    mustChangePassword: input.access.mode === 'password',
  };
}

describe('UsersPage', () => {
  async function setup(estado?: string) {
    const api = {
      adminUsers: vi.fn(() => of(USERS)),
      createUser: vi.fn((input: AdminCreateUser) =>
        of({
          user: detail(input),
          ...(input.access.mode === 'invite' && {
            invite: {
              url: 'https://rayrecords.local/restablecer?token=abc',
              expiresAt: '2026-12-16T10:00:00.000Z',
            },
          }),
        }),
      ),
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), providePrimeNgTheme(), { provide: ApiClient, useValue: api }],
    });
    const fixture = TestBed.createComponent(UsersPage);
    if (estado !== undefined) fixture.componentRef.setInput('estado', estado);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, api };
  }

  type Fixture = ComponentFixture<UsersPage>;
  const el = (fixture: Fixture) => fixture.nativeElement as HTMLElement;
  const names = (fixture: Fixture) =>
    [...el(fixture).querySelectorAll('tbody a.name')].map((a) => a.textContent?.trim());
  const dialog = () => document.querySelector<HTMLElement>('.new-user-dialog');

  /** The menu of filters, opened if it was not. */
  function filters(fixture: Fixture): HTMLElement {
    if (!document.querySelector('.filter-fields')) {
      el(fixture).querySelector<HTMLButtonElement>('app-filter-menu button')!.click();
      fixture.detectChanges();
    }
    return document.querySelector<HTMLElement>('.filter-fields')!;
  }

  function select(fixture: Fixture, id: string, value: string): void {
    const box = filters(fixture).querySelector<HTMLSelectElement>(id)!;
    box.value = value;
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function typeIn(root: ParentNode, selector: string, text: string, fixture: Fixture): void {
    const input = root.querySelector<HTMLInputElement>(selector)!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  async function openDialog(fixture: Fixture): Promise<HTMLElement> {
    el(fixture).querySelector<HTMLButtonElement>('app-add-button button')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    return dialog()!;
  }

  afterEach(() => document.querySelectorAll('.p-dialog-mask').forEach((node) => node.remove()));

  it('lists the users, admins first, with their role, services and state', async () => {
    const { fixture } = await setup();
    expect(names(fixture)).toEqual(['martin', 'Ana García', 'luis']);
    const text = el(fixture).querySelector('tbody')!.textContent ?? '';
    expect(text).toContain('Administrador');
    expect(text).toContain('Todos');
    expect(text).toContain('Personal');
    expect(text).toContain('Gestión');
    expect(text).toContain('Bloqueado');
    expect(text).toContain('Nunca');
    expect(el(fixture).querySelector('.shown')?.textContent).toContain('3 usuarios');
    expect(el(fixture).querySelector('tbody a')?.getAttribute('href')).toBe(
      `/admin/usuarios/${'3'.repeat(24)}`,
    );
  });

  it('a click anywhere on a row opens that user', async () => {
    const { fixture } = await setup();
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const row = el(fixture).querySelectorAll<HTMLElement>('tbody tr')[1]!;
    row.querySelector<HTMLElement>('.c-role')!.click();
    expect(navigate).toHaveBeenCalledWith(['/admin/usuarios', '1'.repeat(24)]);
  });

  it('a click on the name link is left to the link', async () => {
    const { fixture } = await setup();
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const byUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    el(fixture).querySelector<HTMLAnchorElement>('tbody a.name')!.click();
    expect(byUrl).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('searches and filters by role, state and service', async () => {
    const { fixture } = await setup();
    typeIn(el(fixture), '.search input', 'garcia', fixture);
    expect(names(fixture)).toEqual(['Ana García']);
    expect(el(fixture).querySelector('.shown')?.textContent).toContain('1 de 3 usuarios');

    typeIn(el(fixture), '.search input', '', fixture);
    select(fixture, '#users-status', 'locked');
    expect(names(fixture)).toEqual(['luis']);

    select(fixture, '#users-status', '');
    select(fixture, '#users-role', 'admin');
    expect(names(fixture)).toEqual(['martin']);

    select(fixture, '#users-role', '');
    select(fixture, '#users-service', 'personal');
    expect(names(fixture)).toEqual(['martin', 'Ana García']);
    select(fixture, '#users-service', 'restaurant');
    expect(names(fixture)).toEqual(['martin']);
    const options = [...filters(fixture).querySelectorAll('#users-service option')].map((o) =>
      o.textContent?.trim(),
    );
    expect(options.slice(1)).toEqual(['Personal', 'Gestión', 'Restauración', 'Citas']);
  });

  it('with no match offers to clear the filters', async () => {
    const { fixture } = await setup();
    typeIn(el(fixture), '.search input', 'nadie', fixture);
    const clear = el(fixture).querySelector<HTMLButtonElement>('.none .btn')!;
    expect(clear.textContent).toContain('Quitar filtros');
    clear.click();
    fixture.detectChanges();
    expect(names(fixture)).toHaveLength(3);
  });

  it('creates a user with an invitation and shows the link once, with a copy button', async () => {
    const { fixture, api } = await setup();
    const box = await openDialog(fixture);
    // One card per service, Personal marked to start with.
    const cards = [...box.querySelectorAll<HTMLInputElement>('app-service-cards input')];
    expect(cards.map((input) => input.id)).toEqual([
      'new-user-service-personal',
      'new-user-service-management',
      'new-user-service-restaurant',
      'new-user-service-appointments',
    ]);
    expect(cards.map((input) => input.checked)).toEqual([true, false, false, false]);

    typeIn(box, '#new-user-username', 'Rosa', fixture);
    typeIn(box, 'input[name="displayName"]', 'Rosa Pérez', fixture);
    document.querySelector<HTMLButtonElement>('.new-user-dialog button[type="submit"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(api.createUser).toHaveBeenCalledWith({
      username: 'rosa',
      displayName: 'Rosa Pérez',
      role: 'user',
      sections: sectionsOf('personal'),
      access: { mode: 'invite' },
    });
    const link = dialog()!.querySelector<HTMLInputElement>('#new-user-invite')!;
    expect(link.value).toBe('https://rayrecords.local/restablecer?token=abc');
    expect(link.readOnly).toBe(true);
    expect(dialog()!.querySelector('.copy')?.textContent).toContain('Copiar');
    // The new user is in the table at once.
    expect(names(fixture)).toContain('Rosa Pérez');

    // «Listo» closes it, and the link is not shown again when it opens.
    dialog()!.querySelector<HTMLButtonElement>('.foot .btn.primary')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const again = await openDialog(fixture);
    expect(again.querySelector('#new-user-invite')).toBeNull();
    expect(again.querySelector('#new-user-username')).not.toBeNull();
  });

  it('an admin starts with every service on, and a note about the administration', async () => {
    const { fixture, api } = await setup();
    const box = await openDialog(fixture);
    typeIn(box, '#new-user-username', 'jefa', fixture);
    const adminButton = [...box.querySelectorAll<HTMLButtonElement>('.segmented button')].find(
      (button) => button.textContent?.trim() === 'Administrador',
    )!;
    adminButton.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const cards = [...dialog()!.querySelectorAll<HTMLInputElement>('app-service-cards input')];
    expect(cards.every((input) => input.checked && !input.disabled)).toBe(true);
    expect(dialog()!.querySelector('app-service-cards')?.textContent).toContain(
      'un administrador la tiene siempre',
    );

    document.querySelector<HTMLButtonElement>('.new-user-dialog button[type="submit"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(api.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'admin',
        sections: BASE_SECTIONS,
      }),
    );
  });

  it('a temporary password comes generated and is sent with the request', async () => {
    const { fixture, api } = await setup();
    const box = await openDialog(fixture);
    typeIn(box, '#new-user-username', 'pepe', fixture);
    const passwordButton = [...box.querySelectorAll<HTMLButtonElement>('.segmented button')].find(
      (button) => button.textContent?.includes('Contraseña temporal'),
    )!;
    passwordButton.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const generated = dialog()!.querySelector<HTMLInputElement>('#new-user-password-input')!.value;
    expect(generated).toMatch(/^[a-zA-Z2-9]{4}(-[a-zA-Z2-9]{4}){3}$/);

    document.querySelector<HTMLButtonElement>('.new-user-dialog button[type="submit"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(api.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ access: { mode: 'password', password: generated } }),
    );
    expect(dialog()!.querySelector<HTMLInputElement>('#new-user-password')?.value).toBe(generated);
  });

  it('refuses a malformed username before asking the server', async () => {
    const { fixture, api } = await setup();
    const box = await openDialog(fixture);
    typeIn(box, '#new-user-username', 'a b', fixture);
    document.querySelector<HTMLButtonElement>('.new-user-dialog button[type="submit"]')!.click();
    fixture.detectChanges();
    expect(api.createUser).not.toHaveBeenCalled();
    expect(dialog()!.querySelector('[role="alert"]')?.textContent).toContain('El usuario lleva');
  });

  it('Escape with something typed asks before closing, and closes empty at once', async () => {
    const { fixture } = await setup();
    const escape = async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const box = await openDialog(fixture);
    typeIn(box, '#new-user-username', 'rosa', fixture);
    await escape();
    expect(dialog()).not.toBeNull();
    expect(dialog()!.querySelector('.leaving')?.textContent).toContain('Se perderá');

    // «Seguir aquí» keeps what was typed.
    dialog()!.querySelector<HTMLButtonElement>('.stay')!.click();
    fixture.detectChanges();
    expect(dialog()!.querySelector('.leaving')).toBeNull();
    expect(dialog()!.querySelector<HTMLInputElement>('#new-user-username')!.value).toBe('rosa');

    await escape();
    dialog()!.querySelector<HTMLButtonElement>('.leave')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(document.querySelector('.new-user-dialog .leaving')).toBeNull();

    // Opened again with nothing typed, Escape closes it straight away.
    await openDialog(fixture);
    expect(dialog()!.querySelector<HTMLInputElement>('#new-user-username')!.value).toBe('');
    await escape();
    expect(document.querySelector('.new-user-dialog .leaving')).toBeNull();
    expect((fixture.componentInstance as unknown as { dialogOpen(): boolean }).dialogOpen()).toBe(
      false,
    );
  });

  it('labels a pending password request and opens filtered by it from the address', async () => {
    const { fixture } = await setup('reset-requested');
    expect(names(fixture)).toEqual(['luis']);
    const badges = [...el(fixture).querySelectorAll('tbody .c-status .badge')].map((b) =>
      b.textContent?.trim(),
    );
    expect(badges).toEqual(['Bloqueado', 'Pide contraseña']);
    expect(filters(fixture).querySelector<HTMLSelectElement>('#users-status')?.value).toBe(
      'reset-requested',
    );
  });

  it('applies the filter again when only the address changes (the notice opened on this page)', async () => {
    const { fixture } = await setup();
    expect(names(fixture).length).toBeGreaterThan(1);
    fixture.componentRef.setInput('estado', 'reset-requested');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(names(fixture)).toEqual(['luis']);
  });
});
