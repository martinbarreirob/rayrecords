import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { type AccountProfile, type User, expandSections } from '@rayrecords/shared';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { AccountPage } from './account-page';

/* «Mi cuenta»: a refusal of the server lands on the field it is about (spec section 11). */
describe('AccountPage server errors (tester)', () => {
  const PROFILE: AccountProfile = {
    id: 'a'.repeat(24),
    username: 'ana',
    email: 'ana@ejemplo.es',
    role: 'user',
    services: ['personal'],
    createdAt: '2026-11-01T10:00:00.000Z',
  };
  const USER: User = {
    id: 'a'.repeat(24),
    username: 'ana',
    theme: 'light',
    contrast: false,
    role: 'user',
    services: ['personal'],
    sections: expandSections(['personal']),
    mustChangePassword: false,
  };

  it('409 email_taken shows the message and marks the email field', async () => {
    const taken = new HttpErrorResponse({
      status: 409,
      error: { error: { code: 'email_taken', message: 'Ese correo ya lo usa otra cuenta' } },
    });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: ApiClient,
          useValue: {
            profile: vi.fn(() => of(PROFILE)),
            updateProfile: vi.fn(() => throwError(() => taken)),
            sessions: vi.fn(() => of([])),
          },
        },
      ],
    });
    TestBed.inject(AuthStore).user.set(USER);
    const fixture = TestBed.createComponent(AccountPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    const email = root.querySelector<HTMLInputElement>('#account-email')!;
    email.value = 'luis@ejemplo.es';
    email.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    fixture.detectChanges();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'Ese correo ya lo usa otra cuenta',
    );
    expect(root.querySelector('#account-email')?.getAttribute('aria-invalid')).toBe('true');
  });
});
