import { describe, expect, it } from 'vitest';
import {
  AdminCreateUserSchema,
  AdminUpdateUserSchema,
  EmailSchema,
  PhoneSchema,
  UpdateProfileSchema,
  UsernameSchema,
} from './users';

describe('user schemas', () => {
  it('lowercases and checks the username', () => {
    expect(UsernameSchema.parse('  Ana.Garcia ')).toBe('ana.garcia');
    for (const bad of ['ab', 'con espacio', 'ñu', 'a/b', 'x'.repeat(65)]) {
      expect(UsernameSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('lowercases the email so the unique index sees one address', () => {
    expect(EmailSchema.parse(' Ana@Example.ES ')).toBe('ana@example.es');
    expect(EmailSchema.safeParse('no-at-sign').success).toBe(false);
  });

  it('accepts phones with digits, spaces and + ( ) -', () => {
    expect(PhoneSchema.parse('+34 (600) 123-456')).toBe('+34 (600) 123-456');
    expect(PhoneSchema.safeParse('12345').success).toBe(false);
    expect(PhoneSchema.safeParse('600 abc 123').success).toBe(false);
  });

  it('refuses an empty change and allows null to clear a field', () => {
    expect(UpdateProfileSchema.safeParse({}).success).toBe(false);
    expect(UpdateProfileSchema.parse({ email: null })).toEqual({ email: null });
    expect(AdminUpdateUserSchema.safeParse({}).success).toBe(false);
    expect(AdminUpdateUserSchema.parse({ status: 'disabled' })).toEqual({ status: 'disabled' });
  });

  it('creates a user with an invite or a temporary password', () => {
    const base = { username: 'luis', role: 'user', sections: ['management.sales'] };
    expect(AdminCreateUserSchema.safeParse({ ...base, access: { mode: 'invite' } }).success).toBe(
      true,
    );
    expect(
      AdminCreateUserSchema.safeParse({ ...base, access: { mode: 'password', password: 'x' } })
        .success,
    ).toBe(true);
    expect(AdminCreateUserSchema.safeParse({ ...base, access: { mode: 'magic' } }).success).toBe(
      false,
    );
    expect(
      AdminCreateUserSchema.safeParse({ ...base, sections: ['chess'], access: { mode: 'invite' } })
        .success,
    ).toBe(false);
  });

  it('accepts only the current section ids on writes, never the legacy ones', () => {
    const base = { username: 'luis', role: 'user', access: { mode: 'invite' } };
    expect(
      AdminCreateUserSchema.safeParse({
        ...base,
        sections: ['personal.notes', 'management.stock'],
      }).success,
    ).toBe(true);
    for (const legacy of ['notes', 'lists', 'calendar', 'expenses']) {
      expect(AdminCreateUserSchema.safeParse({ ...base, sections: [legacy] }).success).toBe(false);
      expect(AdminUpdateUserSchema.safeParse({ sections: [legacy] }).success).toBe(false);
    }
    expect(AdminUpdateUserSchema.safeParse({ sections: ['restaurant.plan'] }).success).toBe(true);
  });
});
