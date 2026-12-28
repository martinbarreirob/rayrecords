import { HttpErrorResponse } from '@angular/common/http';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { type AdminUserDetail, type User, expandSections } from '@rayrecords/shared';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { providePrimeNgTheme } from '../../core/theme/provide-primeng';
import { UserPage } from './user-page';

const ADMIN_ID = 'a'.repeat(24);
const TARGET_ID = '1'.repeat(24);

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
    id: TARGET_ID,
    username: 'ana',
    email: 'ana@ejemplo.es',
    role: 'user',
    services: ['personal'],
    sections: expandSections(['personal']),
    status: 'active',
    createdAt: '2026-11-01T00:00:00.000Z',
    activeSessions: 0,
    locked: false,
    mustChangePassword: false,
    failedLogins: 0,
    primary: false,
    lastActiveAdmin: false,
    ...overrides,
  };
}

/*
 * The user page: refusals of the server shown where they belong, and deletion of an account made
 * from the command line, whose username keeps its case (spec section 3: "existing usernames are not
 * migrated"; `create-user` stores the name as typed).
 */
describe('UserPage (tester)', () => {
  async function setup(user: AdminUserDetail, overrides: Record<string, unknown> = {}) {
    const api = {
      adminUser: vi.fn(() => of(user)),
      audit: vi.fn(() => of({ events: [] })),
      updateUser: vi.fn(() => of(user)),
      deleteUser: vi.fn(() => of(undefined)),
      me: vi.fn(() => of(ME)),
      ...overrides,
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), providePrimeNgTheme(), { provide: ApiClient, useValue: api }],
    });
    TestBed.inject(AuthStore).user.set(ME);
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(UserPage);
    fixture.componentRef.setInput('id', user.id);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, api };
  }

  type Fixture = ComponentFixture<UserPage>;
  const el = (fixture: Fixture) => fixture.nativeElement as HTMLElement;
  function type(root: ParentNode, selector: string, text: string, fixture: Fixture): void {
    const input = root.querySelector<HTMLInputElement>(selector)!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  afterEach(() => document.querySelectorAll('.p-dialog-mask').forEach((node) => node.remove()));

  it('a 409 email_taken on the profile marks the email field', async () => {
    const taken = new HttpErrorResponse({
      status: 409,
      error: { error: { code: 'email_taken', message: 'Ese correo ya lo usa otra cuenta' } },
    });
    const { fixture } = await setup(detail(), {
      updateUser: vi.fn(() => throwError(() => taken)),
    });
    el(fixture).querySelector<HTMLButtonElement>('.edit-profile')!.click();
    fixture.detectChanges();
    type(el(fixture), '#user-email', 'luis@ejemplo.es', fixture);
    el(fixture)
      .querySelector<HTMLButtonElement>(
        'form[aria-labelledby="user-profile"] button[type="submit"]',
      )!
      .click();
    fixture.detectChanges();
    expect(
      el(fixture).querySelector('form[aria-labelledby="user-profile"] [role="alert"]')?.textContent,
    ).toContain('Ese correo ya lo usa otra cuenta');
    expect(el(fixture).querySelector('#user-email')?.getAttribute('aria-invalid')).toBe('true');
    // A refused save keeps the card open with what was typed.
    expect(el(fixture).querySelector<HTMLInputElement>('#user-email')?.value).toBe(
      'luis@ejemplo.es',
    );
  });

  it('a 409 last_admin from the server is shown in the role card', async () => {
    const lastAdmin = new HttpErrorResponse({
      status: 409,
      error: {
        error: { code: 'last_admin', message: 'Tiene que quedar al menos un administrador activo' },
      },
    });
    const { fixture } = await setup(detail({ role: 'admin' }), {
      updateUser: vi.fn(() => throwError(() => lastAdmin)),
      // The page believes there is another admin (`lastActiveAdmin` is false): only the server
      // knows better.
    });
    const userButton = [
      ...el(fixture).querySelectorAll<HTMLButtonElement>(
        'form[aria-labelledby="user-access"] .segmented button',
      ),
    ].find((button) => button.textContent?.includes('Usuario'))!;
    userButton.click();
    fixture.detectChanges();
    el(fixture).querySelector<HTMLButtonElement>('.save-access')!.click();
    fixture.detectChanges();
    expect(
      el(fixture).querySelector('form[aria-labelledby="user-access"] [role="alert"]')?.textContent,
    ).toContain('Tiene que quedar al menos un administrador activo');
  });

  it('deletes an account whose username has capitals when it is typed as shown', async () => {
    const { fixture, api } = await setup(detail({ username: 'Pepe' }));
    el(fixture).querySelector<HTMLButtonElement>('#user-tab-seguridad')!.click();
    fixture.detectChanges();
    el(fixture).querySelector<HTMLButtonElement>('.delete')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const dialog = document.querySelector<HTMLElement>('.delete-user-dialog')!;
    type(dialog, '#delete-confirm', 'Pepe', fixture);
    const confirm = document.querySelector<HTMLButtonElement>('.confirm-delete')!;
    expect(confirm.disabled).toBe(false);
    confirm.click();
    fixture.detectChanges();
    // The server compares the confirmation with the stored username exactly.
    expect(api.deleteUser).toHaveBeenCalledWith(TARGET_ID, 'Pepe');
  });
});
