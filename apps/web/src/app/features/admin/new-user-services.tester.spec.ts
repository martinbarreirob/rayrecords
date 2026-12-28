import { expandSections } from '@rayrecords/shared';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ApiClient } from '../../core/api/api-client';
import { providePrimeNgTheme } from '../../core/theme/provide-primeng';
import { UsersPage } from './users-page';

/*
 * «Nuevo usuario» and its service cards: the default, the refusal of a user with no service (the
 * API refuses it too, `services_required`) and the selection kept across a role round trip.
 */
describe('UsersPage new user services (tester)', () => {
  async function setup() {
    const api = {
      adminUsers: vi.fn(() => of([])),
      createUser: vi.fn(() =>
        of({
          user: {
            id: '1'.repeat(24),
            username: 'rosa',
            role: 'user',
            services: [],
            sections: [],
          },
        }),
      ),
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
  const box = (service: string) =>
    dialog().querySelector<HTMLInputElement>(`#new-user-service-${service}`)!;
  const checked = () =>
    ['personal', 'management', 'restaurant', 'appointments'].filter(
      (service) => box(service).checked,
    );
  function typeIn(selector: string, text: string, fixture: ComponentFixture<UsersPage>): void {
    const input = dialog().querySelector<HTMLInputElement>(selector)!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }
  function role(label: string, fixture: ComponentFixture<UsersPage>): void {
    [...dialog().querySelectorAll<HTMLButtonElement>('[aria-labelledby="new-user-role"] button')]
      .find((button) => button.textContent?.trim() === label)!
      .click();
    fixture.detectChanges();
  }
  async function submit(fixture: ComponentFixture<UsersPage>): Promise<void> {
    dialog().querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => document.querySelectorAll('.p-dialog-mask').forEach((node) => node.remove()));

  it('starts with Personal only, as a user', async () => {
    await setup();
    expect(checked()).toEqual(['personal']);
    expect(box('personal').disabled).toBe(false);
  });

  it('refuses a user with no service before asking the server, and marks the cards', async () => {
    const { fixture, api } = await setup();
    typeIn('#new-user-username', 'rosa', fixture);
    box('personal').click();
    fixture.detectChanges();
    await submit(fixture);
    expect(api.createUser).not.toHaveBeenCalled();
    expect(dialog().querySelector('#new-user-error')?.textContent).toContain(
      'Marca al menos una sección.',
    );
    const group = dialog().querySelector('app-service-cards [role="group"]')!;
    expect(group.getAttribute('aria-invalid')).toBe('true');
    expect(group.getAttribute('aria-describedby')).toBe('new-user-error');
  });

  it('keeps the chosen services across admin and back, and sends them', async () => {
    const { fixture, api } = await setup();
    typeIn('#new-user-username', 'rosa', fixture);
    box('restaurant').click();
    fixture.detectChanges();
    expect(checked()).toEqual(['personal', 'restaurant']);

    role('Administrador', fixture);
    expect(checked()).toEqual(['personal', 'restaurant']);

    role('Usuario', fixture);
    expect(checked()).toEqual(['personal', 'restaurant']);

    await submit(fixture);
    expect(api.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'user',
        sections: expandSections(['personal', 'restaurant']),
      }),
    );
  });

  it('an admin starts with everything, unless the cards were touched before', async () => {
    const { fixture, api } = await setup();
    typeIn('#new-user-username', 'jefa', fixture);
    role('Administrador', fixture);
    expect(checked()).toEqual(['personal', 'management', 'restaurant', 'appointments']);
    // One off, for an admin too; with none at all they would keep the administration.
    box('restaurant').click();
    fixture.detectChanges();
    await submit(fixture);
    expect(api.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'admin',
        sections: expandSections(['personal', 'management', 'appointments']),
      }),
    );
  });

  describe('Escape', () => {
    async function escape(fixture: ComponentFixture<UsersPage>): Promise<void> {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    }
    const leaving = () => document.querySelector('.new-user-dialog .leaving');
    const isOpen = (fixture: ComponentFixture<UsersPage>) =>
      (fixture.componentInstance as unknown as { dialogOpen(): boolean }).dialogOpen();

    it('asks before closing when only the role was changed', async () => {
      const { fixture } = await setup();
      role('Administrador', fixture);
      await escape(fixture);
      expect(leaving()?.textContent).toContain('Se perderá');
      expect(isOpen(fixture)).toBe(true);
    });

    it('asks before closing when only the services were changed', async () => {
      const { fixture } = await setup();
      box('restaurant').click();
      fixture.detectChanges();
      await escape(fixture);
      expect(leaving()?.textContent).toContain('Se perderá');
      expect(isOpen(fixture)).toBe(true);

      // «Seguir aquí» keeps the choice.
      dialog().querySelector<HTMLButtonElement>('.stay')!.click();
      fixture.detectChanges();
      expect(checked()).toEqual(['personal', 'restaurant']);
    });

    it('asks too when Personal was unticked, leaving no service', async () => {
      const { fixture } = await setup();
      box('personal').click();
      fixture.detectChanges();
      await escape(fixture);
      expect(leaving()).not.toBeNull();
    });

    it('closes at once when the role and services are back to the defaults', async () => {
      const { fixture } = await setup();
      box('management').click();
      fixture.detectChanges();
      box('management').click();
      role('Administrador', fixture);
      role('Usuario', fixture);
      expect(checked()).toEqual(['personal']);
      await escape(fixture);
      expect(leaving()).toBeNull();
      expect(isOpen(fixture)).toBe(false);
    });
  });
});
