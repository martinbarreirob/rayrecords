import {
  MIN_PASSWORD_LENGTH,
  SECTION_IDS,
  accountChangeProblem,
  impersonationProblem,
  passwordProblems,
  type AccountChange,
  type AccountState,
  type Address,
  type AdminUserSummary,
  type SectionId,
  type ServiceId,
  type UserRole,
} from '@rayrecords/shared';
import { normalizeText } from '../../core/text';
import { shownName } from '../../core/user-name';

/*
 * Pure logic of the administration of users: how a user's state is shown, the filters of the
 * table, the temporary-password generator and why an action is not offered. No Angular, no Zod.
 */

/** What the status filter offers: the stored status plus the states worth finding. */
export type StatusFilter = 'active' | 'disabled' | 'locked' | 'must-change' | 'reset-requested';

export const STATUS_FILTERS: readonly { id: StatusFilter; label: string }[] = [
  { id: 'active', label: 'Activo' },
  { id: 'disabled', label: 'Desactivado' },
  { id: 'locked', label: 'Bloqueado' },
  { id: 'must-change', label: 'Debe cambiar contraseña' },
  { id: 'reset-requested', label: 'Pide contraseña' },
];

/** The status filter an address asks for (`?estado=`, the admin notice links to one), or `null`. */
export function statusFilterOf(value: string | null | undefined): StatusFilter | null {
  return STATUS_FILTERS.find((option) => option.id === value)?.id ?? null;
}

export type BadgeTone = 'success' | 'warning' | 'danger' | 'neutral';

export interface StatusBadge {
  label: string;
  tone: BadgeTone;
}

type UserState = Pick<
  AdminUserSummary,
  'status' | 'locked' | 'mustChangePassword' | 'passwordResetRequestedAt' | 'demo'
>;

/**
 * The badges of a user's state, the most important first: disabled, locked by failed logins,
 * waiting for a password change; «Activo» when none applies. A pending «forgot password» request
 * from the login is added after them, and whether it is a demo account.
 */
export function statusBadges(user: UserState): StatusBadge[] {
  const badges: StatusBadge[] = [];
  if (user.status === 'disabled') badges.push({ label: 'Desactivado', tone: 'danger' });
  if (user.locked) badges.push({ label: 'Bloqueado', tone: 'warning' });
  if (user.mustChangePassword) badges.push({ label: 'Debe cambiar contraseña', tone: 'neutral' });
  if (!badges.length) badges.push({ label: 'Activo', tone: 'success' });
  if (user.passwordResetRequestedAt) badges.push({ label: 'Pide contraseña', tone: 'warning' });
  if (user.demo) badges.push({ label: 'Demostración', tone: 'neutral' });
  return badges;
}

export interface UserFilters {
  q: string;
  role: UserRole | null;
  status: StatusFilter | null;
  service: ServiceId | null;
}

export const NO_FILTERS: UserFilters = { q: '', role: null, status: null, service: null };

function matchesStatus(user: UserState, status: StatusFilter): boolean {
  switch (status) {
    case 'active':
      return user.status === 'active';
    case 'disabled':
      return user.status === 'disabled';
    case 'locked':
      return user.locked;
    case 'must-change':
      return user.mustChangePassword;
    case 'reset-requested':
      return user.passwordResetRequestedAt !== undefined;
  }
}

/** A user with what the search looks at, folded once (lowercase, no accents). */
export interface IndexedUser {
  user: AdminUserSummary;
  /** Name, username, email and phone. */
  text: string;
}

/**
 * The users in table order (admins first, then by name to show) with their folded search text:
 * worked out once per list, so typing in the search only filters.
 */
export function indexUsers(users: readonly AdminUserSummary[]): IndexedUser[] {
  return sortUsers(users).map((user) => ({
    user,
    text: normalizeText(
      [user.username, user.displayName, user.email, user.phone].filter(Boolean).join(' '),
    ),
  }));
}

/** The users that pass the search (name, username, email, phone) and every filter set, in order. */
export function filterUsers(
  users: readonly IndexedUser[],
  filters: UserFilters,
): AdminUserSummary[] {
  const words = normalizeText(filters.q).split(/\s+/).filter(Boolean);
  return users
    .filter(({ user, text }) => {
      if (filters.role && user.role !== filters.role) return false;
      if (filters.status && !matchesStatus(user, filters.status)) return false;
      if (filters.service && !user.services.includes(filters.service)) return false;
      return words.every((word) => text.includes(word));
    })
    .map(({ user }) => user);
}

/** Admins first, then by name to show (or username); each sort key is folded once. */
export function sortUsers<T extends Pick<AdminUserSummary, 'role' | 'displayName' | 'username'>>(
  users: readonly T[],
): T[] {
  return users
    .map((user) => ({ user, admin: user.role === 'admin', name: normalizeText(shownName(user)) }))
    .sort((a, b) => Number(b.admin) - Number(a.admin) || a.name.localeCompare(b.name))
    .map(({ user }) => user);
}

// --- Temporary passwords -------------------------------------------------------------------------

/** No look-alike characters (0/O, 1/l/I), so it can be read out or copied by hand. */
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const GENERATED_PASSWORD_LENGTH = Math.max(16, MIN_PASSWORD_LENGTH);

/**
 * A random temporary password in groups of four ("abcd-efgh-…"), drawn with the browser's
 * cryptographic generator and checked against the rules for `username`.
 */
export function generatePassword(
  username: string,
  random: (length: number) => readonly number[] = (length) => [
    ...crypto.getRandomValues(new Uint8Array(length)),
  ],
): string {
  for (;;) {
    const bytes = random(GENERATED_PASSWORD_LENGTH);
    // 56 symbols: the modulo bias over a byte is small and irrelevant for a temporary password.
    const chars = [...bytes].map((byte) => ALPHABET[byte % ALPHABET.length]!);
    const groups: string[] = [];
    for (let at = 0; at < chars.length; at += 4) groups.push(chars.slice(at, at + 4).join(''));
    const password = groups.join('-');
    if (passwordProblems(password, { username }).length === 0) return password;
  }
}

// --- What an admin may do ------------------------------------------------------------------------

/** The account on screen, as the rules of `accountChangeProblem` look at it. */
type Target = AccountState & { id: string; primary?: boolean; lastActiveAdmin?: boolean };

const PROBLEM_REASONS = {
  self_action: 'Es tu propia cuenta: otro administrador tiene que hacerlo.',
  last_admin: 'Es el último administrador activo: antes tiene que haber otro.',
} as const;

/** The shared rule for taking the target's access away (disabling and demoting it, or deleting it). */
function changeReason(target: Target, selfId: string, change: AccountChange): string | null {
  const problem = accountChangeProblem({
    self: target.id === selfId,
    current: target,
    next: { role: 'user', status: 'disabled' },
    change,
    // The server tells whether this is the last active admin (and checks again anyway).
    otherActiveAdmins: target.lastActiveAdmin ? 0 : 1,
  });
  return problem && PROBLEM_REASONS[problem];
}

/**
 * Why the user on screen cannot be disabled or demoted, or `null` when they can: one's own account,
 * or the last active admin. The server's rule, so the button can say why.
 */
export function protectedReason(target: Target, selfId: string): string | null {
  return changeReason(target, selfId, 'update');
}

/** Why the user cannot be deleted (the primary account, or the reasons above), or `null`. */
export function deleteBlockedReason(target: Target, selfId: string): string | null {
  if (target.primary)
    return 'Es la cuenta principal: sus datos no se pueden separar de los comunes.';
  return changeReason(target, selfId, 'delete');
}

const IMPERSONATION_REASONS = {
  self: 'Es tu propia cuenta.',
  admin: 'Es un administrador: solo se puede ver la aplicación como un usuario.',
  disabled: 'La cuenta está desactivada.',
} as const;

/** Why the app cannot be viewed as the user on screen, or `null` when it can. The server's rule. */
export function impersonationReason(target: Target, selfId: string): string | null {
  const problem = impersonationProblem({ self: target.id === selfId, target });
  return problem && IMPERSONATION_REASONS[problem];
}

/** `sections` with `changed` added or taken out, in the canonical order. */
export function toggleSections(
  sections: readonly SectionId[],
  changed: readonly SectionId[],
  on: boolean,
): SectionId[] {
  return SECTION_IDS.filter((id) => (changed.includes(id) ? on : sections.includes(id)));
}

/** Same sections, whatever the order. */
export function sameSections(a: readonly SectionId[], b: readonly SectionId[]): boolean {
  return a.length === b.length && a.every((section) => b.includes(section));
}

// --- The user page -------------------------------------------------------------------------------

/** The tabs of the user page, in order, as they go in the address (`?tab=`). */
export const USER_TABS = [
  { id: 'perfil', label: 'Perfil' },
  { id: 'acceso', label: 'Acceso' },
  { id: 'seguridad', label: 'Seguridad' },
  { id: 'actividad', label: 'Actividad' },
] as const;

export type UserTab = (typeof USER_TABS)[number]['id'];

/** The tab an address asks for; anything unknown (or nothing) is the first one. */
export function userTabOf(value: string | null | undefined): UserTab {
  return USER_TABS.find((tab) => tab.id === value)?.id ?? 'perfil';
}

/** The tab `step` places away from `current` (wrapping around), for the arrow keys. */
export function siblingTab(current: UserTab, step: number): UserTab {
  const index = USER_TABS.findIndex((tab) => tab.id === current);
  const count = USER_TABS.length;
  return USER_TABS[(((index + step) % count) + count) % count].id;
}

/** A postal address as the lines it is read in: street, floor, postal code and city, country. */
export function addressLines(address: Address | null | undefined): string[] {
  if (!address) return [];
  const town = [address.postalCode, address.city].filter(Boolean).join(' ');
  const place =
    address.province && address.province !== address.city ? `${town} (${address.province})` : town;
  return [address.line1, address.line2, place, address.country].filter(
    (line): line is string => !!line,
  );
}
