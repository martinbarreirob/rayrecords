import { passwordProblems, type AdminUserSummary, expandSections } from '@rayrecords/shared';
import {
  NO_FILTERS,
  addressLines,
  siblingTab,
  userTabOf,
  deleteBlockedReason,
  filterUsers,
  indexUsers,
  generatePassword,
  impersonationReason,
  protectedReason,
  sortUsers,
  statusBadges,
  statusFilterOf,
  toggleSections,
} from './users-logic';

function summary(overrides: Partial<AdminUserSummary>): AdminUserSummary {
  return {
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
    ...overrides,
  };
}

const ANA = summary({ displayName: 'Ana García', email: 'ana@ejemplo.es' });
const LUIS = summary({
  id: '2'.repeat(24),
  username: 'luis',
  services: ['management'],
  sections: expandSections(['management']),
  locked: true,
  phone: '600 111 222',
});
const ROOT = summary({
  id: '3'.repeat(24),
  username: 'martin',
  role: 'admin',
  services: ['personal', 'management', 'restaurant'],
  sections: expandSections(['personal', 'management', 'restaurant']),
});
const OFF = summary({
  id: '4'.repeat(24),
  username: 'baja',
  status: 'disabled',
  mustChangePassword: true,
});
const ALL = [ANA, LUIS, ROOT, OFF];
const INDEXED = indexUsers(ALL);

describe('statusBadges', () => {
  it('shows every state that applies, else «Activo»', () => {
    expect(statusBadges(ANA)).toEqual([{ label: 'Activo', tone: 'success' }]);
    expect(statusBadges(LUIS).map((badge) => badge.label)).toEqual(['Bloqueado']);
    expect(statusBadges(OFF).map((badge) => badge.label)).toEqual([
      'Desactivado',
      'Debe cambiar contraseña',
    ]);
  });

  it('adds a pending password request after the state', () => {
    const asking = summary({ passwordResetRequestedAt: '2026-12-10T09:00:00.000Z' });
    expect(statusBadges(asking)).toEqual([
      { label: 'Activo', tone: 'success' },
      { label: 'Pide contraseña', tone: 'warning' },
    ]);
  });
});

describe('statusFilterOf', () => {
  it('reads a known status filter from the address and ignores the rest', () => {
    expect(statusFilterOf('reset-requested')).toBe('reset-requested');
    expect(statusFilterOf('locked')).toBe('locked');
    expect(statusFilterOf('nope')).toBeNull();
    expect(statusFilterOf(undefined)).toBeNull();
  });
});

describe('filterUsers', () => {
  const ids = (users: AdminUserSummary[]) => users.map((user) => user.username);

  it('searches name, username, email and phone, ignoring accents and case', () => {
    expect(ids(filterUsers(INDEXED, { ...NO_FILTERS, q: 'garcia' }))).toEqual(['ana']);
    expect(ids(filterUsers(INDEXED, { ...NO_FILTERS, q: 'EJEMPLO' }))).toEqual(['ana']);
    expect(ids(filterUsers(INDEXED, { ...NO_FILTERS, q: '111' }))).toEqual(['luis']);
  });

  it('filters by role, service and state, including locked and pending change', () => {
    expect(ids(filterUsers(INDEXED, { ...NO_FILTERS, role: 'admin' }))).toEqual(['martin']);
    // In table order: admins first.
    expect(ids(filterUsers(INDEXED, { ...NO_FILTERS, service: 'management' }))).toEqual([
      'martin',
      'luis',
    ]);
    expect(ids(filterUsers(INDEXED, { ...NO_FILTERS, service: 'restaurant' }))).toEqual(['martin']);
    expect(ids(filterUsers(INDEXED, { ...NO_FILTERS, status: 'locked' }))).toEqual(['luis']);
    expect(ids(filterUsers(INDEXED, { ...NO_FILTERS, status: 'must-change' }))).toEqual(['baja']);
    expect(ids(filterUsers(INDEXED, { ...NO_FILTERS, status: 'disabled' }))).toEqual(['baja']);
    expect(filterUsers(INDEXED, { ...NO_FILTERS, status: 'active' })).toHaveLength(3);
    const asking = summary({ id: '5'.repeat(24), username: 'pide', passwordResetRequestedAt: 'x' });
    expect(
      ids(filterUsers(indexUsers([...ALL, asking]), { ...NO_FILTERS, status: 'reset-requested' })),
    ).toEqual(['pide']);
  });

  it('sorts admins first, then by name', () => {
    expect(ids(sortUsers(ALL))).toEqual(['martin', 'ana', 'baja', 'luis']);
    expect(ids(filterUsers(INDEXED, NO_FILTERS))).toEqual(['martin', 'ana', 'baja', 'luis']);
  });
});

describe('generatePassword', () => {
  it('makes a password that meets the rules, in groups of four', () => {
    const password = generatePassword('ana');
    expect(password).toMatch(/^[a-zA-Z2-9]{4}(-[a-zA-Z2-9]{4}){3}$/);
    expect(passwordProblems(password, { username: 'ana' })).toEqual([]);
  });

  it('draws again when the result would contain the username', () => {
    // The first draw spells "abcd..." for the user "abcd"; the second one does not.
    const draws = [
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
      Array.from({ length: 16 }, () => 30),
    ];
    let call = 0;
    const password = generatePassword('abcd', () => draws[call++]!);
    expect(call).toBe(2);
    expect(password.includes('abcd')).toBe(false);
  });
});

describe('protectedReason', () => {
  const selfId = ROOT.id;

  it('the own account cannot be disabled, demoted or deleted', () => {
    expect(protectedReason(ROOT, selfId)).toMatch(/propia cuenta/);
    expect(deleteBlockedReason(ROOT, selfId)).toMatch(/propia cuenta/);
  });

  it('the last active admin is protected; with another one it is not', () => {
    const other = { ...ROOT, id: '9'.repeat(24) };
    expect(protectedReason({ ...other, lastActiveAdmin: true }, selfId)).toMatch(
      /último administrador/,
    );
    expect(deleteBlockedReason({ ...other, lastActiveAdmin: true }, selfId)).toMatch(
      /último administrador/,
    );
    expect(protectedReason({ ...other, lastActiveAdmin: false }, selfId)).toBeNull();
  });

  it('a plain user is never protected, and the primary one cannot be deleted', () => {
    expect(protectedReason(ANA, selfId)).toBeNull();
    expect(deleteBlockedReason({ ...ANA, primary: true }, selfId)).toMatch(/cuenta principal/);
    expect(deleteBlockedReason(ANA, selfId)).toBeNull();
  });
});

describe('impersonationReason', () => {
  const selfId = ROOT.id;

  it('a plain active user can be viewed', () => {
    expect(impersonationReason(ANA, selfId)).toBeNull();
  });

  it('not oneself, another admin or a disabled account', () => {
    expect(impersonationReason(ROOT, selfId)).toMatch(/propia cuenta/);
    expect(impersonationReason({ ...ROOT, id: '9'.repeat(24) }, selfId)).toMatch(/administrador/);
    expect(impersonationReason({ ...ANA, status: 'disabled' }, selfId)).toMatch(/desactivada/);
  });
});

describe('toggleSections', () => {
  it('adds or takes out one or several, in the canonical order', () => {
    const some = toggleSections(['restaurant.plan'], ['management.cash', 'personal.notes'], true);
    expect(some).toEqual(['personal.notes', 'management.cash', 'restaurant.plan']);
    expect(toggleSections(some, ['management.cash'], false)).toEqual([
      'personal.notes',
      'restaurant.plan',
    ]);
    expect(toggleSections(some, ['personal.notes'], true)).toEqual(some);
  });
});

describe('userTabOf and siblingTab', () => {
  it('reads the tab of the address and falls back to the profile', () => {
    expect(userTabOf('seguridad')).toBe('seguridad');
    expect(userTabOf('actividad')).toBe('actividad');
    expect(userTabOf('otra')).toBe('perfil');
    expect(userTabOf(undefined)).toBe('perfil');
  });

  it('moves to the next or previous tab, wrapping around', () => {
    expect(siblingTab('perfil', 1)).toBe('acceso');
    expect(siblingTab('perfil', -1)).toBe('actividad');
    expect(siblingTab('actividad', 1)).toBe('perfil');
  });
});

describe('addressLines', () => {
  it('reads the address in lines, with the province only when it adds something', () => {
    expect(
      addressLines({
        line1: 'Calle Mayor 12',
        line2: '2.º B',
        postalCode: '28013',
        city: 'Madrid',
        province: 'Madrid',
        country: 'España',
      }),
    ).toEqual(['Calle Mayor 12', '2.º B', '28013 Madrid', 'España']);
    expect(
      addressLines({
        line1: 'Rúa Nova 3',
        postalCode: '15705',
        city: 'Santiago',
        province: 'A Coruña',
        country: 'España',
      }),
    ).toEqual(['Rúa Nova 3', '15705 Santiago (A Coruña)', 'España']);
    expect(addressLines(undefined)).toEqual([]);
  });
});
