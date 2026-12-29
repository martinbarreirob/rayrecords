import { randomBytes } from 'node:crypto';
import type { PasswordTokenPurpose } from '@rayrecords/shared';
import type { FastifyRequest } from 'fastify';
import type { ObjectId } from 'mongodb';
import type { Collections } from '../../db/client';
import type { PasswordTokenDoc } from '../../db/documents';
import { hashToken } from './sessions';

/** How long a link stays valid: a week to accept an invitation, a day to reset a password. */
export const PASSWORD_TOKEN_TTL_MS: Readonly<Record<PasswordTokenPurpose, number>> = {
  invite: 7 * 24 * 60 * 60 * 1000,
  reset: 24 * 60 * 60 * 1000,
};

/** The page of the web app that opens a link. */
export const PASSWORD_LINK_PATH = '/restablecer';

/**
 * Creates a one-time link token for `userId` and voids the earlier unused ones, so only the last
 * link sent works. Only the hash is stored: the raw token is returned once, to build the link. A
 * reset link resolves the user's pending «forgot password» request: an admin is about to send it.
 */
export async function createPasswordToken(
  c: Collections,
  userId: ObjectId,
  purpose: PasswordTokenPurpose,
  createdBy?: ObjectId,
  now = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + PASSWORD_TOKEN_TTL_MS[purpose]);
  await Promise.all([
    c.passwordTokens.deleteMany({ userId, usedAt: { $exists: false } }),
    purpose === 'reset' &&
      c.users.updateOne({ _id: userId }, { $unset: { passwordResetRequestedAt: '' } }),
  ]);
  await c.passwordTokens.insertOne({
    _id: hashToken(token),
    userId,
    purpose,
    expiresAt,
    ...(createdBy && { createdBy }),
    createdAt: now,
  });
  return { token, expiresAt };
}

/**
 * The link to send: on the origin the admin is using (already checked against the host by the
 * guard), so it opens the same installation whatever its address.
 */
export function linkUrl(request: FastifyRequest, token: string, path = PASSWORD_LINK_PATH): string {
  const origin = request.headers.origin ?? `${request.protocol}://${request.host}`;
  return `${origin}${path}?token=${encodeURIComponent(token)}`;
}

export type PasswordTokenLookup =
  { state: 'valid'; doc: PasswordTokenDoc } | { state: 'missing' | 'expired' | 'used' };

/** The token's document and whether it can still be used. Mongo's TTL lags, so expiry is checked. */
export async function lookUpPasswordToken(
  c: Collections,
  token: string,
  now = new Date(),
): Promise<PasswordTokenLookup> {
  const doc = await c.passwordTokens.findOne({ _id: hashToken(token) });
  if (!doc) return { state: 'missing' };
  if (doc.usedAt) return { state: 'used' };
  if (doc.expiresAt <= now) return { state: 'expired' };
  return { state: 'valid', doc };
}
