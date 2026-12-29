/**
 * The invariants of accounts, with no dependencies: the API enforces them and the administration
 * screens can tell beforehand why a change would be refused, so they live apart from the Zod
 * schemas (the package is `sideEffects: false`).
 */
import type { UserRole, UserStatus } from './schemas/auth';

export interface AccountState {
  role: UserRole;
  status: UserStatus;
}

/** An admin that can sign in: the kind of account there must always be one of. */
export function isActiveAdmin(state: AccountState): boolean {
  return state.role === 'admin' && state.status === 'active';
}

export type AccountChange = 'update' | 'delete';

/**
 * Why an admin may not make a change to an account, or `null` when it is allowed:
 * - `self_action`: an admin cannot disable, demote or delete themself (they would lock themself out
 *   halfway through, and another admin should be the one to decide it).
 * - `last_admin`: there must always be an active admin, or nobody could manage the accounts again
 *   without the command line.
 * `next` is the state after an update (ignored for a delete); `otherActiveAdmins` counts the active
 * admins besides the target.
 */
export function accountChangeProblem(input: {
  self: boolean;
  current: AccountState;
  next: AccountState;
  change: AccountChange;
  otherActiveAdmins: number;
}): 'self_action' | 'last_admin' | null {
  const { self, current, next, change, otherActiveAdmins } = input;
  const removesAccess =
    change === 'delete' ||
    (current.role === 'admin' && next.role !== 'admin') ||
    (current.status === 'active' && next.status === 'disabled');
  if (!removesAccess) return null;
  if (self) return 'self_action';
  const loses =
    change === 'delete' ? isActiveAdmin(current) : isActiveAdmin(current) && !isActiveAdmin(next);
  if (loses && otherActiveAdmins === 0) return 'last_admin';
  return null;
}

/** How long an admin may view the app as another user before it ends on its own. */
export const IMPERSONATION_MINUTES = 60;

/**
 * Why an admin may not view the app as an account, or `null` when they may:
 * - `self`: it is their own account already.
 * - `admin`: another admin sees everything anyway, and acting as one would reach the administration.
 * - `disabled`: the account cannot sign in, so there is nothing of theirs to look at live.
 */
export function impersonationProblem(input: {
  self: boolean;
  target: AccountState;
}): 'self' | 'admin' | 'disabled' | null {
  if (input.self) return 'self';
  if (input.target.role === 'admin') return 'admin';
  if (input.target.status === 'disabled') return 'disabled';
  return null;
}

/**
 * Response header with whose app a session shows: the API sends it on every signed-in answer, so a
 * page left open in another tab (or restored by the browser's back button) notices that the session
 * switched to viewing as another user, or back, and opens again from scratch.
 */
export const SESSION_VIEW_HEADER = 'x-session-view';

/** The value of `SESSION_VIEW_HEADER`: the user, and the admin viewing the app as them, if any. */
export function sessionView(user: { id: string; impersonation?: { by: { id: string } } }): string {
  return user.impersonation ? `${user.id} as-viewed-by ${user.impersonation.by.id}` : user.id;
}

/** A demo link: how many days it waits to be opened, and the minutes it gives from then on. */
export const DEMO_LINK_DAYS = 7;
export const DEMO_SESSION_MINUTES = 20;
