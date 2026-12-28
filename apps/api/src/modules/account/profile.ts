import type { AccountProfile, Address } from '@rayrecords/shared';
import type { UpdateFilter } from 'mongodb';
import type { UserDoc } from '../../db/documents';
import { ApiError } from '../../http/errors';
import { isDuplicateKey } from '../../http/mongo';
import { accessOf } from '../auth/users';

/** The account as its owner sees it: never the admin's internal note. */
export function toAccountProfile(doc: Omit<UserDoc, 'passwordHash'>): AccountProfile {
  return {
    id: doc._id.toHexString(),
    username: doc.username,
    ...(doc.displayName !== undefined && { displayName: doc.displayName }),
    ...(doc.email !== undefined && { email: doc.email }),
    ...(doc.phone !== undefined && { phone: doc.phone }),
    ...(doc.address !== undefined && { address: doc.address }),
    role: doc.role ?? 'user',
    services: accessOf(doc).services,
    createdAt: doc.createdAt.toISOString(),
    ...(doc.updatedAt && { updatedAt: doc.updatedAt.toISOString() }),
    ...(doc.lastLoginAt && { lastLoginAt: doc.lastLoginAt.toISOString() }),
    ...(doc.passwordChangedAt && { passwordChangedAt: doc.passwordChangedAt.toISOString() }),
  };
}

/** Fields a value of `null` clears. */
export interface FieldChanges {
  displayName?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: Address | null;
  notes?: string | null;
}

/**
 * The Mongo update for the contact fields sent (`null` or an empty note clears one) and the names of
 * the fields that really change, for the audit log (names only, never the values).
 */
export function fieldChanges(
  current: Pick<UserDoc, keyof FieldChanges>,
  input: FieldChanges,
  now = new Date(),
): { update: UpdateFilter<UserDoc>; changed: string[] } {
  const $set: Partial<UserDoc> = {};
  const $unset: Record<string, ''> = {};
  const changed: string[] = [];
  for (const key of ['displayName', 'email', 'phone', 'address', 'notes'] as const) {
    const value = input[key];
    if (value === undefined) continue;
    const clear = value === null || value === '';
    if (clear) {
      if (current[key] === undefined) continue;
      $unset[key] = '';
    } else {
      if (JSON.stringify(current[key]) === JSON.stringify(value)) continue;
      ($set as Record<string, unknown>)[key] = value;
    }
    changed.push(key);
  }
  if (changed.length > 0) $set.updatedAt = now;
  return {
    update: {
      ...(Object.keys($set).length > 0 && { $set }),
      ...(Object.keys($unset).length > 0 && { $unset }),
    },
    changed,
  };
}

/** Maps a clash on the unique email index to a 409; anything else is rethrown. */
export function rethrowEmailTaken(error: unknown): never {
  if (isDuplicateKey(error, 'email_unique')) {
    throw new ApiError(409, 'email_taken', 'Ese correo ya lo usa otra cuenta');
  }
  throw error;
}
