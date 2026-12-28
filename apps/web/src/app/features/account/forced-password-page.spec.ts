import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { type User, expandSections } from '@rayrecords/shared';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { ForcedPasswordPage } from './forced-password-page';

const USER: User = {
  id: 'a'.repeat(24),
  username: 'luis',
  theme: 'light',
  contrast: false,
  role: 'user',
  services: ['management'],
  sections: expandSections(['management']),
  mustChangePassword: true,
  displayName: 'Luis',
};

describe('ForcedPasswordPage', () => {
  function setup() {
    const api = { changePassword: vi.fn(() => of(undefined)) };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ApiClient, useValue: api }],
    });
    const auth = TestBed.inject(AuthStore);
    auth.user.set(USER);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ForcedPasswordPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const type = (selector: string, text: string) => {
      const input = el.querySelector<HTMLInputElement>(selector)!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { fixture, el, api, auth, navigate, type };
  }

  it('greets the user and only offers the change', () => {
    const { el } = setup();
    expect(el.textContent).toContain('Hola, Luis');
    expect(el.querySelectorAll('input')).toHaveLength(3);
    expect(el.querySelector('button[type="submit"]')?.textContent).toContain('Guardar y continuar');
  });

  it('refuses a password with the username', () => {
    const { el, type } = setup();
    type('#forced-password-current', 'temporal-1234-abcd');
    type('#forced-password-new', 'luis-es-mi-nombre');
    type('#forced-password-confirm', 'luis-es-mi-nombre');
    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
  });

  it('after the change the user is free and goes to their first section', () => {
    const { el, api, auth, navigate, type } = setup();
    type('#forced-password-current', 'temporal-1234-abcd');
    type('#forced-password-new', 'mi frase nueva y larga');
    type('#forced-password-confirm', 'mi frase nueva y larga');
    el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();

    expect(api.changePassword).toHaveBeenCalledWith({
      currentPassword: 'temporal-1234-abcd',
      newPassword: 'mi frase nueva y larga',
    });
    expect(auth.user()?.mustChangePassword).toBe(false);
    expect(navigate).toHaveBeenCalledWith('/gestion/dashboard');
  });
});
