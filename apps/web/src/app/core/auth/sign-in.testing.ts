import { TestBed } from '@angular/core/testing';
import { BASE_SECTIONS, expandSections, servicesOf, type User } from '@rayrecords/shared';
import { AuthStore } from './auth.store';

/**
 * For specs only: signs a user in with everything (or the overrides) in the AuthStore. `sections` and
 * `services` follow each other: giving one is enough.
 */
export function signIn(overrides: Partial<User> = {}): User {
  const sections =
    overrides.sections ??
    (overrides.services ? expandSections(overrides.services) : [...BASE_SECTIONS]);
  const user: User = {
    id: 'a'.repeat(24),
    username: 'martin',
    theme: 'system',
    contrast: false,
    role: 'user',
    mustChangePassword: false,
    ...overrides,
    sections,
    services: servicesOf(sections),
  };
  TestBed.inject(AuthStore).user.set(user);
  return user;
}
