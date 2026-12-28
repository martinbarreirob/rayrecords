import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import {
  type AdminUserDetail,
  type User,
  SECTION_IDS,
  SERVICE_IDS,
  expandSections,
  sectionsOf,
} from '@rayrecords/shared';
import { of } from 'rxjs';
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
  services: [...SERVICE_IDS],
  sections: [...SECTION_IDS],
  mustChangePassword: false,
};

function detail(overrides: Partial<AdminUserDetail> = {}): AdminUserDetail {
  return {
    id: TARGET_ID,
    username: 'luis',
    role: 'user',
    services: ['management', 'restaurant'],
    sections: expandSections(['management', 'restaurant']),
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

/* «Rol y servicios» on the user page: the service cards with the role switch and its refusals. */
describe('UserPage services (tester)', () => {
  async function setup(user: AdminUserDetail = detail()) {
    const api = {
      adminUser: vi.fn(() => of(user)),
      audit: vi.fn(() => of({ events: [] })),
      updateUser: vi.fn((_id: string, changes: Partial<AdminUserDetail>) =>
        of({ ...user, ...changes }),
      ),
      me: vi.fn(() => of(ME)),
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
  function click(fixture: Fixture, selector: string): void {
    el(fixture).querySelector<HTMLElement>(selector)!.click();
    fixture.detectChanges();
  }
  function role(fixture: Fixture, label: string): void {
    [...el(fixture).querySelectorAll<HTMLButtonElement>('#user-role button')]
      .find((button) => button.textContent?.trim() === label)!
      .click();
    fixture.detectChanges();
  }
  const checked = (fixture: Fixture) =>
    [...el(fixture).querySelectorAll<HTMLInputElement>('app-service-cards input')]
      .filter((input) => input.checked)
      .map((input) => input.id.replace('user-service-', ''));

  afterEach(() => document.querySelectorAll('.p-dialog-mask').forEach((node) => node.remove()));

  it('a refused save without services marks the cards and points them to the message', async () => {
    const { fixture, api } = await setup(detail({ sections: sectionsOf('restaurant') }));
    click(fixture, '#user-service-restaurant');
    click(fixture, '.save-access');
    expect(api.updateUser).not.toHaveBeenCalled();
    const group = el(fixture).querySelector('app-service-cards [role="group"]')!;
    expect(group.getAttribute('aria-invalid')).toBe('true');
    const describedBy = group.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(el(fixture).querySelector(`#${describedBy}`)?.textContent).toContain(
      'Marca al menos una sección.',
    );
  });

  it('keeps the selection across admin and back; unchanged, there is nothing to save', async () => {
    const { fixture } = await setup();
    expect(checked(fixture)).toEqual(['management', 'restaurant']);
    role(fixture, 'Administrador');
    expect(checked(fixture)).toEqual(['management', 'restaurant']);
    expect(el(fixture).querySelector('.admin-note')).not.toBeNull();
    role(fixture, 'Usuario');
    expect(checked(fixture)).toEqual(['management', 'restaurant']);
    expect(el(fixture).querySelector<HTMLButtonElement>('.save-access')!.disabled).toBe(true);
  });

  it('demoting an admin starts from what they have and sends the role with the list', async () => {
    const { fixture, api } = await setup(
      detail({ role: 'admin', sections: expandSections(['personal', 'management', 'restaurant']) }),
    );
    role(fixture, 'Usuario');
    expect(checked(fixture)).toEqual(['personal', 'management', 'restaurant']);
    click(fixture, '#user-service-personal');
    click(fixture, '.save-access');
    expect(api.updateUser).toHaveBeenCalledWith(TARGET_ID, {
      role: 'user',
      sections: expandSections(['management', 'restaurant']),
    });
  });

  it('leaves one section out, and shows it so once saved', async () => {
    const { fixture, api } = await setup();
    click(fixture, '[data-section="management.exports"]');
    click(fixture, '.save-access');
    const sections = expandSections(['management', 'restaurant']).filter(
      (id) => id !== 'management.exports',
    );
    expect(api.updateUser).toHaveBeenCalledWith(TARGET_ID, { sections });
    const off = el(fixture).querySelectorAll('.sections [aria-pressed="false"]');
    expect([...off].map((chip) => chip.getAttribute('data-section'))).toEqual([
      'management.exports',
    ]);
    // Saved: there is nothing left to save nor to cancel.
    expect(el(fixture).querySelector<HTMLButtonElement>('.save-access')!.disabled).toBe(true);
    expect(el(fixture).querySelector<HTMLButtonElement>('.cancel-access')!.disabled).toBe(true);
  });

  it('an admin changes their own sections, and the app reads who they are again', async () => {
    const { fixture, api } = await setup(
      detail({ id: ADMIN_ID, username: 'martin', role: 'admin', sections: [...SECTION_IDS] }),
    );
    click(fixture, '#user-service-personal');
    click(fixture, '#user-service-restaurant');
    click(fixture, '#user-service-appointments');
    click(fixture, '.save-access');
    expect(api.updateUser).toHaveBeenCalledWith(ADMIN_ID, { sections: sectionsOf('management') });
    expect(api.me).toHaveBeenCalled();
  });

  it('shows every service off for a user left without services by a legacy list', async () => {
    const { fixture } = await setup(detail({ sections: [], services: [] }));
    expect(checked(fixture)).toEqual([]);
  });
});
