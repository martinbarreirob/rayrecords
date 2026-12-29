import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import {
  type AdminUserDetail,
  type AuditEvent,
  type User,
  expandSections,
} from '@rayrecords/shared';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { PageReload } from '../../core/auth/page-reload';
import { providePrimeNgTheme } from '../../core/theme/provide-primeng';
import { NoticeService } from '../../core/ui/notice.service';
import { UserPage } from './user-page';

const ADMIN_ID = 'a'.repeat(24);
const ANA_ID = '1'.repeat(24);

const ME: User = {
  id: ADMIN_ID,
  username: 'martin',
  theme: 'light',
  contrast: false,
  role: 'admin',
  services: ['personal', 'management', 'restaurant'],
  sections: expandSections(['personal', 'management', 'restaurant']),
  mustChangePassword: false,
};

function detail(overrides: Partial<AdminUserDetail> = {}): AdminUserDetail {
  return {
    id: ANA_ID,
    username: 'ana',
    displayName: 'Ana García',
    email: 'ana@ejemplo.es',
    role: 'user',
    services: ['personal'],
    sections: expandSections(['personal']),
    status: 'active',
    createdAt: '2026-11-01T00:00:00.000Z',
    activeSessions: 2,
    locked: false,
    mustChangePassword: false,
    failedLogins: 0,
    primary: false,
    lastActiveAdmin: false,
    ...overrides,
  };
}

const EVENTS: AuditEvent[] = [
  {
    id: 'e'.repeat(24),
    at: '2026-12-09T08:00:00.000Z',
    action: 'login.success',
    actorId: ANA_ID,
    actorUsername: 'ana',
    targetId: ANA_ID,
    targetUsername: 'ana',
  },
];

describe('UserPage', () => {
  async function setup(user = detail(), tab?: string) {
    const api = {
      adminUser: vi.fn(() => of(user)),
      audit: vi.fn(() => of({ events: EVENTS })),
      updateUser: vi.fn((_id: string, changes: Partial<AdminUserDetail>) =>
        of({ ...user, ...changes }),
      ),
      resetLink: vi.fn(() =>
        of({
          url: 'https://rr.local/restablecer?token=xyz',
          expiresAt: '2026-12-10T10:00:00.000Z',
          user: { ...user, passwordResetRequestedAt: undefined },
        }),
      ),
      createDemoLink: vi.fn(() =>
        of({
          url: 'https://rr.local/demostracion?token=abc',
          expiresAt: '2026-12-17T10:00:00.000Z',
        }),
      ),
      setTemporaryPassword: vi.fn(() =>
        of({ ...user, mustChangePassword: true, activeSessions: 0 }),
      ),
      unlockUser: vi.fn(() => of({ ...user, locked: false })),
      revokeUserSessions: vi.fn(() => of({ closed: 2, user: { ...user, activeSessions: 0 } })),
      deleteUser: vi.fn(() => of(undefined)),
      me: vi.fn(() => of(ME)),
      impersonate: vi.fn(() => of({ ...ME, id: user.id, role: 'user' as const })),
    };
    const reload = { go: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        providePrimeNgTheme(),
        { provide: ApiClient, useValue: api },
        { provide: PageReload, useValue: reload },
      ],
    });
    TestBed.inject(AuthStore).user.set(ME);
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const navigateTab = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(UserPage);
    fixture.componentRef.setInput('id', user.id);
    if (tab !== undefined) fixture.componentRef.setInput('tab', tab);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return {
      fixture,
      api,
      navigate,
      navigateTab,
      reload,
      notices: TestBed.inject(NoticeService),
    };
  }

  type Fixture = ComponentFixture<UserPage>;
  const el = (fixture: Fixture) => fixture.nativeElement as HTMLElement;
  const button = (fixture: Fixture, selector: string) =>
    el(fixture).querySelector<HTMLButtonElement>(selector)!;
  function click(fixture: Fixture, selector: string): void {
    button(fixture, selector).click();
    fixture.detectChanges();
  }
  function type(root: ParentNode, selector: string, text: string, fixture: Fixture): void {
    const input = root.querySelector<HTMLInputElement>(selector)!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }
  /** Opens a card for editing and waits for its fields to take the stored values. */
  async function edit(fixture: Fixture, card: string): Promise<void> {
    click(fixture, '.edit-' + card);
    await fixture.whenStable();
    fixture.detectChanges();
  }
  /** Opens a tab with a click, as a person would. */
  function openTab(fixture: Fixture, tab: string): void {
    click(fixture, '#user-tab-' + tab);
  }
  const panel = (fixture: Fixture) => el(fixture).querySelector<HTMLElement>('[role="tabpanel"]')!;
  const selected = (fixture: Fixture) =>
    el(fixture).querySelector('[role="tab"][aria-selected="true"]')?.id;
  /** The read-mode value under a label: «label over value» pairs of a dl. */
  function readValue(fixture: Fixture, label: string): string | undefined {
    const pair = [...el(fixture).querySelectorAll('.fields > div')].find(
      (node) => node.querySelector('dt')?.textContent?.trim() === label,
    );
    return pair?.querySelector('dd')?.textContent?.trim();
  }

  afterEach(() => document.querySelectorAll('.p-dialog-mask').forEach((node) => node.remove()));

  it('shows the user, their state, sessions and recent activity', async () => {
    const { fixture, api } = await setup();
    expect(el(fixture).querySelector('h1')?.textContent).toContain('Ana García');
    // The summary header: initials, @username, role and state, contact.
    const summary = el(fixture).querySelector<HTMLElement>('.summary')!;
    expect(summary.querySelector('.avatar')?.textContent?.trim()).toBe('AG');
    expect(summary.textContent).toContain('@ana');
    expect(summary.querySelector('.role-badge')?.textContent?.trim()).toBe('Usuario');
    expect(summary.textContent).toContain('Activo');
    expect(summary.querySelector('.meta')?.textContent).toContain('ana@ejemplo.es');
    // Perfil reads as text: no field until «Editar».
    expect(readValue(fixture, 'Correo electrónico')).toBe('ana@ejemplo.es');
    expect(el(fixture).querySelector('#user-email')).toBeNull();
    await edit(fixture, 'profile');
    expect(el(fixture).querySelector<HTMLInputElement>('#user-email')?.value).toBe(
      'ana@ejemplo.es',
    );

    openTab(fixture, 'seguridad');
    expect(el(fixture).querySelector('.sessions-count')?.textContent).toContain('2 sesiones');
    // Not locked: no «Desbloquear».
    expect(el(fixture).querySelector('.revoke-sessions')).not.toBeNull();
    expect(el(fixture).querySelector('.unlock')).toBeNull();

    openTab(fixture, 'actividad');
    expect(api.audit).toHaveBeenCalledWith({ userId: ANA_ID, limit: 10 });
    expect(el(fixture).querySelector('app-audit-table')?.textContent).toContain('Inicio de sesión');
  });

  it('reads each field as a small label over its value', async () => {
    const { fixture } = await setup(
      detail({
        phone: '600 111 222',
        address: {
          line1: 'Calle Mayor 12',
          postalCode: '28013',
          city: 'Madrid',
          country: 'España',
        },
      }),
    );
    const pairs = [...panel(fixture).querySelectorAll('.profile-fields > div')];
    expect(pairs.map((pair) => pair.querySelector('dt')?.textContent?.trim())).toEqual([
      'Nombre visible',
      'Correo electrónico',
      'Teléfono',
      'Dirección postal',
    ]);
    for (const pair of pairs) {
      // The label comes first and the value after it, in the same block.
      expect([...pair.children].map((child) => child.tagName)).toEqual(['DT', 'DD']);
    }
    expect(readValue(fixture, 'Nombre visible')).toBe('Ana García');
    expect(readValue(fixture, 'Teléfono')).toBe('600 111 222');
    const address = [...panel(fixture).querySelectorAll('.address span')].map((line) =>
      line.textContent?.trim(),
    );
    expect(address).toEqual(['Calle Mayor 12', '28013 Madrid', 'España']);
    // The role and the services are not read but ready to change, before the contact data.
    expect(panel(fixture).querySelector('h2')?.textContent).toBe('Rol y servicios');
    expect(
      panel(fixture).querySelector('#user-role [aria-pressed="true"]')?.textContent?.trim(),
    ).toBe('Usuario');
    const on = [...panel(fixture).querySelectorAll('app-service-cards input')].filter(
      (input) => (input as HTMLInputElement).checked,
    );
    expect(on.map((input) => input.id)).toEqual(['user-service-personal']);
    expect(
      panel(fixture).querySelector('.profile-fields input, .profile-fields textarea'),
    ).toBeNull();
  });

  it('switches tabs with a click and writes the tab to the address', async () => {
    const { fixture, navigateTab } = await setup();
    expect(selected(fixture)).toBe('user-tab-perfil');
    expect(panel(fixture).dataset['tab']).toBe('perfil');

    for (const tab of ['acceso', 'seguridad', 'actividad', 'perfil']) {
      openTab(fixture, tab);
      expect(selected(fixture)).toBe('user-tab-' + tab);
      expect(panel(fixture).dataset['tab']).toBe(tab);
      expect(panel(fixture).getAttribute('aria-labelledby')).toBe('user-tab-' + tab);
      expect(navigateTab).toHaveBeenLastCalledWith(
        [],
        expect.objectContaining({ queryParams: { tab }, queryParamsHandling: 'merge' }),
      );
    }
    // Each tab shows its own cards only.
    openTab(fixture, 'acceso');
    expect(el(fixture).querySelector('#user-active')).not.toBeNull();
    expect(el(fixture).querySelector('[aria-labelledby="user-notes"]')).not.toBeNull();
    expect(el(fixture).querySelector('[aria-labelledby="user-profile"]')).toBeNull();
    expect(el(fixture).querySelector('.reset-link')).toBeNull();
    // Clicking the open tab again navigates nowhere.
    const calls = navigateTab.mock.calls.length;
    openTab(fixture, 'acceso');
    expect(navigateTab.mock.calls.length).toBe(calls);
  });

  it('opens the tab named in the address, follows it back and ignores unknown ones', async () => {
    const { fixture } = await setup(detail(), 'seguridad');
    expect(selected(fixture)).toBe('user-tab-seguridad');
    expect(el(fixture).querySelector('.reset-link')).not.toBeNull();

    // «Back» to an address with another tab, or none.
    fixture.componentRef.setInput('tab', 'actividad');
    fixture.detectChanges();
    expect(selected(fixture)).toBe('user-tab-actividad');
    fixture.componentRef.setInput('tab', undefined);
    fixture.detectChanges();
    expect(selected(fixture)).toBe('user-tab-perfil');
    fixture.componentRef.setInput('tab', 'nada');
    fixture.detectChanges();
    expect(selected(fixture)).toBe('user-tab-perfil');
  });

  it('moves between tabs with the arrow keys, Home and End, keeping one tab in the tab order', async () => {
    const { fixture } = await setup();
    const tablist = el(fixture).querySelector<HTMLElement>('[role="tablist"]')!;
    const press = (key: string) => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      fixture.detectChanges();
    };
    el(fixture).querySelector<HTMLElement>('#user-tab-perfil')!.focus();
    press('ArrowRight');
    expect(selected(fixture)).toBe('user-tab-acceso');
    expect(document.activeElement?.id).toBe('user-tab-acceso');
    press('ArrowLeft');
    press('ArrowLeft');
    expect(selected(fixture)).toBe('user-tab-actividad');
    expect(document.activeElement?.id).toBe('user-tab-actividad');
    press('Home');
    expect(selected(fixture)).toBe('user-tab-perfil');
    press('End');
    expect(selected(fixture)).toBe('user-tab-actividad');
    const inOrder = [...tablist.querySelectorAll('[role="tab"]')].filter(
      (tab) => tab.getAttribute('tabindex') === '0',
    );
    expect(inOrder.map((tab) => tab.id)).toEqual(['user-tab-actividad']);
  });

  it('edits the profile in place: read, edit, save and back to reading', async () => {
    const { fixture, api, notices } = await setup();
    click(fixture, '.edit-profile');
    expect(el(fixture).querySelector('.edit-profile')).toBeNull();
    const save = () => button(fixture, '.save-profile');
    // Nothing changed yet: nothing to save.
    expect(save().disabled).toBe(true);
    type(el(fixture), '#user-phone', '600 111 222', fixture);
    expect(save().disabled).toBe(false);
    click(fixture, 'form[aria-labelledby="user-profile"] button[type="submit"]');
    expect(api.updateUser).toHaveBeenCalledWith(ANA_ID, { phone: '600 111 222' });
    expect(notices.current()?.text).toBe('Perfil guardado.');
    // Back to reading, with the saved value.
    expect(el(fixture).querySelector('#user-phone')).toBeNull();
    expect(readValue(fixture, 'Teléfono')).toBe('600 111 222');
    expect(el(fixture).querySelector('.edit-profile')).not.toBeNull();
  });

  it('cancelling an edit drops what was typed and shows the stored values', async () => {
    const { fixture, api } = await setup();
    click(fixture, '.edit-profile');
    type(el(fixture), '#user-displayName', 'Otra Persona', fixture);
    type(el(fixture), '#user-email', 'otra@ejemplo.es', fixture);
    click(fixture, '.cancel-profile');
    expect(api.updateUser).not.toHaveBeenCalled();
    expect(readValue(fixture, 'Nombre visible')).toBe('Ana García');
    expect(readValue(fixture, 'Correo electrónico')).toBe('ana@ejemplo.es');
    // Editing again starts from the stored values, not from what was dropped.
    await edit(fixture, 'profile');
    expect(el(fixture).querySelector<HTMLInputElement>('#user-displayName')?.value).toBe(
      'Ana García',
    );
    expect(el(fixture).querySelector<HTMLInputElement>('#user-email')?.value).toBe(
      'ana@ejemplo.es',
    );

    // The same for the role and services, always open, and for the notes.
    el(fixture).querySelector<HTMLInputElement>('#user-service-restaurant')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(button(fixture, '.save-access').disabled).toBe(false);
    click(fixture, '.cancel-access');
    expect(el(fixture).querySelector<HTMLInputElement>('#user-service-restaurant')!.checked).toBe(
      false,
    );
    expect(button(fixture, '.save-access').disabled).toBe(true);

    openTab(fixture, 'acceso');
    click(fixture, '.edit-notes');
    type(el(fixture), '#user-notes-text', 'Algo que no se guarda', fixture);
    click(fixture, '.cancel-notes');
    expect(el(fixture).querySelector('#user-notes-text')).toBeNull();
    expect(el(fixture).textContent).not.toContain('Algo que no se guarda');
    expect(api.updateUser).not.toHaveBeenCalled();
  });

  it('saves the profile and the services', async () => {
    const { fixture, api, notices } = await setup();
    click(fixture, '.edit-profile');
    type(el(fixture), '#user-phone', '600 111 222', fixture);
    click(fixture, 'form[aria-labelledby="user-profile"] button[type="submit"]');
    expect(api.updateUser).toHaveBeenCalledWith(ANA_ID, { phone: '600 111 222' });
    expect(notices.current()?.text).toBe('Perfil guardado.');

    el(fixture).querySelector<HTMLInputElement>('#user-service-restaurant')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    click(fixture, '.save-access');
    expect(api.updateUser).toHaveBeenLastCalledWith(ANA_ID, {
      sections: expandSections(['personal', 'restaurant']),
    });
    expect(button(fixture, '.save-access').disabled).toBe(true);
  });

  it('saving one card keeps what is being typed in the other', async () => {
    const { fixture, api } = await setup();
    await edit(fixture, 'profile');
    type(el(fixture), '#user-phone', '600 999 888', fixture);
    el(fixture).querySelector<HTMLInputElement>('#user-service-restaurant')!.click();
    fixture.detectChanges();
    click(fixture, '.save-access');
    expect(api.updateUser).toHaveBeenCalledWith(ANA_ID, {
      sections: expandSections(['personal', 'restaurant']),
    });
    expect(el(fixture).querySelector<HTMLInputElement>('#user-phone')?.value).toBe('600 999 888');
  });

  it('what is chosen in the services waits while the contact data are saved', async () => {
    const { fixture } = await setup();
    await edit(fixture, 'profile');
    type(el(fixture), '#user-phone', '600 999 888', fixture);
    const management = () =>
      el(fixture).querySelector<HTMLInputElement>('#user-service-management')!.checked;
    click(fixture, '#user-service-management');
    click(fixture, '.save-profile');
    expect(readValue(fixture, 'Teléfono')).toBe('600 999 888');
    expect(management()).toBe(true);
    expect(button(fixture, '.save-access').disabled).toBe(false);
  });

  it('edits the services as cards, for an admin too', async () => {
    const { fixture, api } = await setup();
    const cards = () => [
      ...el(fixture).querySelectorAll<HTMLInputElement>('app-service-cards input'),
    ];
    expect(cards().map((input) => input.id)).toEqual([
      'user-service-personal',
      'user-service-management',
      'user-service-restaurant',
      'user-service-appointments',
    ]);
    expect(cards().map((input) => input.checked)).toEqual([true, false, false, false]);

    // Taking the only service away is refused on saving.
    el(fixture).querySelector<HTMLInputElement>('#user-service-personal')!.click();
    fixture.detectChanges();
    click(fixture, '.save-access');
    expect(el(fixture).textContent).toContain('Marca al menos una sección.');
    expect(api.updateUser).not.toHaveBeenCalled();

    const admin = [...el(fixture).querySelectorAll<HTMLButtonElement>('#user-role button')].find(
      (b) => b.textContent?.trim() === 'Administrador',
    )!;
    admin.click();
    fixture.detectChanges();
    expect(cards().every((input) => !input.checked && !input.disabled)).toBe(true);
    expect(el(fixture).querySelector('app-service-cards')?.textContent).toContain(
      'un administrador la tiene siempre',
    );
    click(fixture, '.save-access');
    expect(api.updateUser).toHaveBeenLastCalledWith(ANA_ID, { role: 'admin', sections: [] });
  });

  it('saves the internal notes from the access tab', async () => {
    const { fixture, api, notices } = await setup();
    openTab(fixture, 'acceso');
    expect(el(fixture).querySelector('[aria-labelledby="user-notes"]')?.textContent).toContain(
      'Sin notas',
    );
    click(fixture, '.edit-notes');
    type(el(fixture), '#user-notes-text', '  Encargada de la tienda  ', fixture);
    click(fixture, '.save-notes');
    expect(api.updateUser).toHaveBeenCalledWith(ANA_ID, { notes: 'Encargada de la tienda' });
    expect(notices.current()?.text).toBe('Notas guardadas.');
    expect(el(fixture).querySelector('.notes-text')?.textContent).toContain(
      'Encargada de la tienda',
    );
  });

  it('the header shortcut creates the reset link and shows it in Seguridad', async () => {
    const { fixture, api } = await setup();
    click(fixture, '.head-reset');
    expect(api.resetLink).toHaveBeenCalledWith(ANA_ID);
    expect(selected(fixture)).toBe('user-tab-seguridad');
    expect(el(fixture).querySelector<HTMLInputElement>('#user-reset-link')?.value).toBe(
      'https://rr.local/restablecer?token=xyz',
    );
  });

  it('a demo account gives a link to enter without a password instead', async () => {
    const { fixture, api } = await setup(detail({ demo: true }));
    expect(el(fixture).querySelector('.head-reset')).toBeNull();
    expect(el(fixture).querySelector('.badges')?.textContent).toContain('Demostración');
    click(fixture, 'app-demo-link-action .create');
    expect(api.createDemoLink).toHaveBeenCalledWith(ANA_ID);
    expect(document.querySelector<HTMLInputElement>('#demo-link')?.value).toBe(
      'https://rr.local/demostracion?token=abc',
    );
    fixture.destroy();
  });

  it('the header shortcut works from Seguridad too, and opening the tab again creates nothing', async () => {
    const { fixture, api } = await setup(detail(), 'seguridad');
    click(fixture, '.head-reset');
    expect(api.resetLink).toHaveBeenCalledTimes(1);
    expect(el(fixture).querySelector('#user-reset-link')).not.toBeNull();
    openTab(fixture, 'perfil');
    openTab(fixture, 'seguridad');
    expect(api.resetLink).toHaveBeenCalledTimes(1);
    expect(el(fixture).querySelector('#user-reset-link')).toBeNull();
  });

  it('a pending password request is a callout in Seguridad that the reset link resolves', async () => {
    const { fixture, api } = await setup(
      detail({ passwordResetRequestedAt: '2026-12-10T09:00:00.000Z' }),
      'seguridad',
    );
    const callout = () => panel(fixture).querySelector<HTMLElement>('.reset-request');
    expect(callout()?.textContent).toContain('Solicitó restablecer la contraseña el');
    expect(el(fixture).querySelector('.summary')?.textContent).toContain('Pide contraseña');

    callout()!.querySelector('button')!.click();
    fixture.detectChanges();
    expect(api.resetLink).toHaveBeenCalledWith(ANA_ID);
    expect(callout()).toBeNull();
    expect(el(fixture).querySelector<HTMLInputElement>('#user-reset-link')?.value).toBe(
      'https://rr.local/restablecer?token=xyz',
    );
  });

  it('creates a reset link and shows it to copy', async () => {
    const { fixture, api } = await setup();
    openTab(fixture, 'seguridad');
    click(fixture, '.reset-link');
    expect(api.resetLink).toHaveBeenCalledWith(ANA_ID);
    expect(el(fixture).querySelector<HTMLInputElement>('#user-reset-link')?.value).toBe(
      'https://rr.local/restablecer?token=xyz',
    );
  });

  it('assigns a generated temporary password and keeps it visible to copy', async () => {
    const { fixture, api } = await setup();
    openTab(fixture, 'seguridad');
    click(fixture, '.temp-password');
    await fixture.whenStable();
    fixture.detectChanges();
    const password = el(fixture).querySelector<HTMLInputElement>('#user-temp-password')!.value;
    expect(password).toMatch(/^[a-zA-Z2-9]{4}(-[a-zA-Z2-9]{4}){3}$/);
    click(fixture, 'form.confirm-form button[type="submit"]');
    expect(api.setTemporaryPassword).toHaveBeenCalledWith(ANA_ID, password);
    expect(el(fixture).querySelector<HTMLInputElement>('#user-assigned')?.value).toBe(password);
    expect(el(fixture).textContent).toContain('Debe cambiar contraseña');
  });

  it('unlocks a locked user and closes their sessions', async () => {
    const { fixture, api, notices } = await setup(detail({ locked: true }));
    openTab(fixture, 'seguridad');
    click(fixture, '.unlock');
    expect(api.unlockUser).toHaveBeenCalledWith(ANA_ID);
    expect(el(fixture).querySelector('.unlock')).toBeNull();

    click(fixture, '.revoke-sessions');
    expect(api.revokeUserSessions).toHaveBeenCalledWith(ANA_ID);
    expect(notices.current()?.text).toBe('Se han cerrado 2 sesiones.');
    expect(el(fixture).querySelector('.sessions-count')?.textContent).toContain('0 sesiones');
  });

  describe('viewing the app as the user', () => {
    const confirm = () => document.querySelector<HTMLButtonElement>('.confirm-impersonate')!;

    it('opens it read-only by default, after a dialog that explains it', async () => {
      const { fixture, api, reload } = await setup();
      click(fixture, '.impersonate');
      await fixture.whenStable();
      const dialog = document.querySelector<HTMLElement>('.impersonate-dialog')!;
      expect(dialog.textContent).toContain('Ana García');
      expect(dialog.textContent).toContain('60 minutos');
      expect(dialog.querySelector<HTMLInputElement>('.allow-writes')!.checked).toBe(false);

      confirm().click();
      fixture.detectChanges();
      expect(api.impersonate).toHaveBeenCalledWith(ANA_ID, false);
      // The app opens again from scratch, as her.
      expect(reload.go).toHaveBeenCalledWith('/');
    });

    it('allows changes only when the box is ticked', async () => {
      const { fixture, api } = await setup();
      click(fixture, '.impersonate');
      await fixture.whenStable();
      const box = document.querySelector<HTMLInputElement>('.impersonate-dialog .allow-writes')!;
      box.checked = true;
      box.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      confirm().click();
      expect(api.impersonate).toHaveBeenCalledWith(ANA_ID, true);
    });

    it('is not offered for oneself, admins or disabled accounts, and says why', async () => {
      for (const [user, reason] of [
        [detail({ id: ADMIN_ID, username: 'martin', role: 'admin' }), 'propia cuenta'],
        [detail({ role: 'admin' }), 'administrador'],
        [detail({ status: 'disabled' }), 'desactivada'],
      ] as const) {
        const { fixture } = await setup(user);
        const action = button(fixture, '.impersonate');
        expect(action.disabled).toBe(true);
        expect(action.title).toContain(reason);
        TestBed.resetTestingModule();
      }
    });
  });

  it('deletes only after the username is typed again', async () => {
    const { fixture, api, navigate } = await setup();
    openTab(fixture, 'seguridad');
    click(fixture, '.delete');
    await fixture.whenStable();
    const dialog = document.querySelector<HTMLElement>('.delete-user-dialog')!;
    const confirm = () => document.querySelector<HTMLButtonElement>('.confirm-delete')!;
    expect(confirm().disabled).toBe(true);

    type(dialog, '#delete-confirm', 'otra', fixture);
    expect(confirm().disabled).toBe(true);
    type(dialog, '#delete-confirm', 'ana', fixture);
    expect(confirm().disabled).toBe(false);
    confirm().click();
    fixture.detectChanges();

    expect(api.deleteUser).toHaveBeenCalledWith(ANA_ID, 'ana');
    expect(navigate).toHaveBeenCalledWith('/admin/usuarios');
  });

  it('the own account explains why it cannot be disabled, demoted or deleted', async () => {
    const { fixture } = await setup(detail({ id: ADMIN_ID, username: 'martin', role: 'admin' }));
    expect(el(fixture).querySelector('.demote-reason')?.textContent).toContain('propia cuenta');
    const userRole = [...el(fixture).querySelectorAll<HTMLButtonElement>('#user-role button')].find(
      (option) => option.textContent?.includes('Usuario'),
    )!;
    expect(userRole.disabled).toBe(true);
    // The header shortcut is not offered either, and says why.
    expect(button(fixture, '.head-reset').disabled).toBe(true);
    expect(el(fixture).querySelector('.head-reason')?.textContent).toContain('Mi cuenta');

    openTab(fixture, 'acceso');
    expect(el(fixture).querySelector('.disable-reason')?.textContent).toContain('propia cuenta');
    expect(el(fixture).querySelector<HTMLInputElement>('#user-active')?.disabled).toBe(true);

    openTab(fixture, 'seguridad');
    expect(button(fixture, '.delete').disabled).toBe(true);
    expect(el(fixture).querySelector('.delete-reason')?.textContent).toContain('propia cuenta');
    // Its security is handled from «Mi cuenta».
    expect(button(fixture, '.reset-link').disabled).toBe(true);
    expect(button(fixture, '.revoke-sessions').disabled).toBe(true);
  });

  it('the last active admin cannot be disabled or deleted', async () => {
    const other = detail({
      id: '7'.repeat(24),
      username: 'jefa',
      role: 'admin',
      lastActiveAdmin: true,
    });
    const { fixture } = await setup(other);
    openTab(fixture, 'acceso');
    expect(el(fixture).querySelector('.disable-reason')?.textContent).toContain(
      'último administrador',
    );
    openTab(fixture, 'seguridad');
    expect(button(fixture, '.delete').disabled).toBe(true);
  });

  it('the primary account has no danger zone', async () => {
    const { fixture } = await setup(detail({ primary: true }));
    openTab(fixture, 'seguridad');
    // The security tab is on view, only without the danger zone.
    expect(el(fixture).querySelector('.reset-link')).not.toBeNull();
    expect(el(fixture).querySelector('.danger-zone')).toBeNull();
  });
});
