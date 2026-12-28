import { HttpErrorResponse } from '@angular/common/http';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  type AccountProfile,
  type SessionInfo,
  type User,
  expandSections,
} from '@rayrecords/shared';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { NoticeService } from '../../core/ui/notice.service';
import { AccountPage } from './account-page';

const PROFILE: AccountProfile = {
  id: 'a'.repeat(24),
  username: 'ana',
  displayName: 'Ana',
  email: 'ana@ejemplo.es',
  role: 'user',
  services: ['personal', 'restaurant'],
  createdAt: '2026-11-01T10:00:00.000Z',
  passwordChangedAt: '2026-11-02T10:00:00.000Z',
};

const USER: User = {
  id: 'a'.repeat(24),
  username: 'ana',
  theme: 'light',
  contrast: false,
  role: 'user',
  services: ['personal', 'restaurant'],
  sections: expandSections(['personal', 'restaurant']),
  mustChangePassword: false,
  displayName: 'Ana',
  email: 'ana@ejemplo.es',
};

const SESSIONS: SessionInfo[] = [
  {
    id: 'other',
    createdAt: '2026-12-01T09:00:00.000Z',
    lastSeenAt: '2026-12-08T09:00:00.000Z',
    userAgent:
      'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36',
    current: false,
  },
  {
    id: 'this',
    createdAt: '2026-12-09T09:00:00.000Z',
    lastSeenAt: '2026-12-09T09:30:00.000Z',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/130.0 Safari/537.36',
    current: true,
  },
];

describe('AccountPage', () => {
  async function setup(overrides: Partial<Record<keyof ApiClient, unknown>> = {}) {
    const api = {
      profile: vi.fn(() => of(PROFILE)),
      updateProfile: vi.fn((changes: Partial<AccountProfile>) => of({ ...PROFILE, ...changes })),
      changePassword: vi.fn(() => of(undefined)),
      sessions: vi.fn(() => of(SESSIONS)),
      revokeSession: vi.fn(() => of(undefined)),
      revokeOtherSessions: vi.fn(() => of({ closed: 1 })),
      ...overrides,
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ApiClient, useValue: api }],
    });
    TestBed.inject(AuthStore).user.set(USER);
    const fixture = TestBed.createComponent(AccountPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, api, notices: TestBed.inject(NoticeService) };
  }

  type Fixture = ComponentFixture<AccountPage>;
  const el = (fixture: Fixture) => fixture.nativeElement as HTMLElement;

  function type(fixture: Fixture, selector: string, text: string): void {
    const input = el(fixture).querySelector<HTMLInputElement>(selector)!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function open(fixture: Fixture, label: string): void {
    const button = [
      ...el(fixture).querySelectorAll<HTMLButtonElement>('app-side-menu button'),
    ].find((candidate) => candidate.textContent?.trim() === label)!;
    button.click();
    fixture.detectChanges();
  }

  const submitButton = (fixture: Fixture) =>
    el(fixture).querySelector<HTMLButtonElement>('button[type="submit"]')!;

  it('shows the profile with what only an admin can change', async () => {
    const { fixture } = await setup();
    const text = el(fixture).textContent ?? '';
    expect(text).toContain('Mi cuenta');
    expect(text).toContain('Personal');
    expect(text).toContain('Restauración');
    expect(el(fixture).querySelector<HTMLInputElement>('#account-email')?.value).toBe(
      'ana@ejemplo.es',
    );
    // Nothing changed yet: nothing to save.
    expect(submitButton(fixture).disabled).toBe(true);
  });

  it('saves only the changed fields and updates the name in the shell', async () => {
    const { fixture, api, notices } = await setup();
    type(fixture, '#account-displayName', 'Ana García');
    type(fixture, '#account-phone', '600 123 456');
    submitButton(fixture).click();
    fixture.detectChanges();

    expect(api.updateProfile).toHaveBeenCalledWith({
      displayName: 'Ana García',
      phone: '600 123 456',
    });
    expect(TestBed.inject(AuthStore).user()?.displayName).toBe('Ana García');
    expect(notices.current()?.text).toBe('Perfil guardado.');
  });

  it('a half address is not sent and says what is missing', async () => {
    const { fixture, api } = await setup();
    type(fixture, '#account-line1', 'Calle Mayor 1');
    submitButton(fixture).click();
    fixture.detectChanges();

    expect(api.updateProfile).not.toHaveBeenCalled();
    expect(el(fixture).querySelector('[role="alert"]')?.textContent).toContain(
      'falta el código postal, la ciudad y el país',
    );
    expect(el(fixture).querySelector('#account-postalCode')?.getAttribute('aria-invalid')).toBe(
      'true',
    );
  });

  it('shows the server refusal (email taken)', async () => {
    const { fixture } = await setup({
      updateProfile: () =>
        throwError(
          () =>
            new HttpErrorResponse({
              status: 409,
              error: {
                error: { code: 'email_taken', message: 'Ese correo ya lo usa otra cuenta' },
              },
            }),
        ),
    });
    type(fixture, '#account-email', 'otra@ejemplo.es');
    submitButton(fixture).click();
    fixture.detectChanges();
    expect(el(fixture).querySelector('[role="alert"]')?.textContent).toContain(
      'Ese correo ya lo usa otra cuenta',
    );
  });

  it('changes the password with the rules ticked live', async () => {
    const { fixture, api, notices } = await setup();
    open(fixture, 'Seguridad');
    const rules = () =>
      [...el(fixture).querySelectorAll('app-password-checklist li')].map((li) =>
        li.classList.contains('ok'),
      );

    type(fixture, '#account-password-current', 'clave vieja larga');
    type(fixture, '#account-password-new', 'corta');
    expect(rules()).toEqual([false, true, true, true, false]);
    expect(submitButton(fixture).disabled).toBe(true);

    type(fixture, '#account-password-new', 'una frase bastante larga');
    type(fixture, '#account-password-confirm', 'una frase bastante larga');
    expect(rules()).toEqual([true, true, true, true, true]);
    expect(submitButton(fixture).disabled).toBe(false);

    submitButton(fixture).click();
    fixture.detectChanges();
    expect(api.changePassword).toHaveBeenCalledWith({
      currentPassword: 'clave vieja larga',
      newPassword: 'una frase bastante larga',
    });
    expect(notices.current()?.text).toMatch(/Contraseña cambiada/);
    // The boxes empty for the next time.
    expect(el(fixture).querySelector<HTMLInputElement>('#account-password-new')?.value).toBe('');
  });

  it('a wrong current password is explained', async () => {
    const { fixture } = await setup({
      changePassword: () =>
        throwError(
          () =>
            new HttpErrorResponse({
              status: 400,
              error: { error: { code: 'invalid_password', message: 'x' } },
            }),
        ),
    });
    open(fixture, 'Seguridad');
    type(fixture, '#account-password-current', 'mal');
    type(fixture, '#account-password-new', 'una frase bastante larga');
    type(fixture, '#account-password-confirm', 'una frase bastante larga');
    submitButton(fixture).click();
    fixture.detectChanges();
    expect(el(fixture).querySelector('[role="alert"]')?.textContent).toContain(
      'La contraseña actual no es correcta.',
    );
  });

  it('lists the sessions, this one first, and closes another', async () => {
    const { fixture, api, notices } = await setup();
    open(fixture, 'Sesiones');
    const rows = () => [...el(fixture).querySelectorAll('li.session')];
    const names = rows().map((row) => row.querySelector('.name')?.textContent ?? '');
    expect(names[0]).toContain('Chrome en Windows');
    expect(names[0]).toContain('Esta sesión');
    expect(names[1]).toContain('Chrome en Android');
    expect(rows()[0]?.querySelector('button')).toBeNull();

    rows()[1]!.querySelector<HTMLButtonElement>('button')!.click();
    fixture.detectChanges();
    expect(api.revokeSession).toHaveBeenCalledWith('other');
    expect(rows()).toHaveLength(1);
    expect(notices.current()?.text).toBe('Sesión cerrada.');
    // No other session left: no «Cerrar las demás».
    expect(el(fixture).querySelector('.revoke-others')).toBeNull();
  });

  it('closes every other session at once', async () => {
    const { fixture, api, notices } = await setup();
    open(fixture, 'Sesiones');
    el(fixture).querySelector<HTMLButtonElement>('.revoke-others')!.click();
    fixture.detectChanges();
    expect(api.revokeOtherSessions).toHaveBeenCalledOnce();
    expect(el(fixture).querySelectorAll('li.session')).toHaveLength(1);
    expect(notices.current()?.text).toBe('Se ha cerrado 1 sesión.');
  });

  it('?apartado=sesiones opens that group', async () => {
    const { fixture } = await setup();
    fixture.componentRef.setInput('apartado', 'sesiones');
    fixture.detectChanges();
    expect(el(fixture).querySelector('app-account-sessions')).not.toBeNull();
  });
});
