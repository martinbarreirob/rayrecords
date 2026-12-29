import type {
  AccountState,
  AdminUserDetail,
  AdminUserSummary,
  UserStatus,
} from '@rayrecords/shared';
import type { UserDoc } from '../../db/documents';
import { accessOf, isLocked } from '../auth/users';

/** The fields a row of the users table reads: the list loads only these. */
export const SUMMARY_PROJECTION = {
  username: 1,
  displayName: 1,
  email: 1,
  phone: 1,
  role: 1,
  sections: 1,
  services: 1,
  status: 1,
  lastLoginAt: 1,
  createdAt: 1,
  lockedUntil: 1,
  mustChangePassword: 1,
  passwordResetRequestedAt: 1,
  demo: 1,
} as const;

export function accountState(doc: Pick<UserDoc, 'role' | 'status'>): AccountState {
  return { role: doc.role ?? 'user', status: statusOf(doc) };
}

export function statusOf(doc: Pick<UserDoc, 'status'>): UserStatus {
  return doc.status ?? 'active';
}

/** A row of the users table. */
export function toAdminSummary(
  doc: Pick<UserDoc, '_id' | 'createdAt' | 'username'> & Partial<UserDoc>,
  activeSessions: number,
  now = new Date(),
): AdminUserSummary {
  return {
    id: doc._id.toHexString(),
    username: doc.username,
    ...(doc.displayName !== undefined && { displayName: doc.displayName }),
    ...(doc.email !== undefined && { email: doc.email }),
    ...(doc.phone !== undefined && { phone: doc.phone }),
    role: doc.role ?? 'user',
    ...accessOf(doc),
    status: statusOf(doc),
    ...(doc.lastLoginAt && { lastLoginAt: doc.lastLoginAt.toISOString() }),
    createdAt: doc.createdAt.toISOString(),
    activeSessions,
    locked: isLocked(doc, now),
    mustChangePassword: doc.mustChangePassword ?? false,
    // A disabled account cannot use a link: its request waits, hidden, until it is enabled again.
    ...(doc.passwordResetRequestedAt &&
      statusOf(doc) === 'active' && {
        passwordResetRequestedAt: doc.passwordResetRequestedAt.toISOString(),
      }),
    ...(doc.demo && { demo: true }),
  };
}

/** Everything the admin sees of one account, the internal note included. */
export function toAdminDetail(
  doc: UserDoc,
  extra: {
    activeSessions: number;
    lastActiveAdmin: boolean;
    createdBy?: { id: string; username?: string } | undefined;
  },
  now = new Date(),
): AdminUserDetail {
  const { activeSessions, lastActiveAdmin, createdBy } = extra;
  return {
    ...toAdminSummary(doc, activeSessions, now),
    ...(doc.address !== undefined && { address: doc.address }),
    ...(doc.notes !== undefined && { notes: doc.notes }),
    ...(doc.updatedAt && { updatedAt: doc.updatedAt.toISOString() }),
    ...(doc.passwordChangedAt && { passwordChangedAt: doc.passwordChangedAt.toISOString() }),
    ...(createdBy && { createdBy }),
    ...(isLocked(doc, now) && { lockedUntil: doc.lockedUntil!.toISOString() }),
    failedLogins: doc.failedLogins ?? 0,
    primary: doc.dataPrefix === undefined,
    lastActiveAdmin,
  };
}
