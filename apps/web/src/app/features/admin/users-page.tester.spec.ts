import { HttpErrorResponse } from '@angular/common/http';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { type AdminUserSummary, expandSections } from '@rayrecords/shared';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ApiClient } from '../../core/api/api-client';
import { providePrimeNgTheme } from '../../core/theme/provide-primeng';
import { UsersPage } from './users-page';

/*
 * «Nuevo usuario»: the refusals of the server land on the field they are about (spec section 11,
 * "409 username_taken / email_taken, validation details shown on the right fields").
 */
describe('UsersPage new user errors (tester)', () => {
  const USERS: AdminUserSummary[] = [
    {
      id: '1'.repeat(24),
      username: 'ana',
      role: 'user',
      services: ['personal'],
      sections: expandSections(['personal']),
      status: 'active',
      createdAt: '2026-11-01T00:00:00.000Z',
      activeSessions: 0,
      locked: false,
      mustChangePassword: false,
    },
  ];

  const conflict = (code: string, message: string) =>
    new HttpErrorResponse({ status: 409, error: { error: { code, message } } });

  async function setup(error?: HttpErrorResponse) {
    const api = {
      adminUsers: vi.fn(() => of(USERS)),
      createUser: vi.fn(() => (error ? throwError(() => error) : of({}))),
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), providePrimeNgTheme(), { provide: ApiClient, useValue: api }],
    });
    const fixture = TestBed.createComponent(UsersPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('app-add-button button')!
      .click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    return { fixture, api };
  }

  const dialog = () => document.querySelector<HTMLElement>('.new-user-dialog')!;
  function typeIn(selector: string, text: string, fixture: ComponentFixture<UsersPage>): void {
    const input = dialog().querySelector<HTMLInputElement>(selector)!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }
  async function submit(fixture: ComponentFixture<UsersPage>): Promise<void> {
    document.querySelector<HTMLButtonElement>('.new-user-dialog button[type="submit"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => document.querySelectorAll('.p-dialog-mask').forEach((node) => node.remove()));

  it('409 username_taken shows the message and marks the username field', async () => {
    const { fixture } = await setup(conflict('username_taken', 'Ese nombre de usuario ya existe'));
    typeIn('#new-user-username', 'ana', fixture);
    await submit(fixture);
    expect(dialog().querySelector('[role="alert"]')?.textContent).toContain(
      'Ese nombre de usuario ya existe',
    );
    expect(dialog().querySelector('#new-user-username')?.getAttribute('aria-invalid')).toBe('true');
  });

  it('409 email_taken shows the message and marks the email field', async () => {
    const { fixture } = await setup(conflict('email_taken', 'Ese correo ya lo usa otra cuenta'));
    typeIn('#new-user-username', 'rosa', fixture);
    typeIn('input[name="email"]', 'ana@ejemplo.es', fixture);
    await submit(fixture);
    expect(dialog().querySelector('[role="alert"]')?.textContent).toContain(
      'Ese correo ya lo usa otra cuenta',
    );
    expect(dialog().querySelector('input[name="email"]')?.getAttribute('aria-invalid')).toBe(
      'true',
    );
  });

  it('with no service marked it does not blame the username field', async () => {
    const { fixture, api } = await setup();
    typeIn('#new-user-username', 'rosa', fixture);
    for (const box of dialog().querySelectorAll<HTMLInputElement>(
      'app-service-cards input:checked',
    )) {
      box.click();
      fixture.detectChanges();
      await fixture.whenStable();
    }
    await submit(fixture);
    expect(api.createUser).not.toHaveBeenCalled();
    expect(dialog().querySelector('[role="alert"]')?.textContent).toContain('al menos una sección');
    expect(dialog().querySelector('#new-user-username')?.getAttribute('aria-invalid')).toBeNull();
  });
});
