import { randomBytes } from 'node:crypto';
import { DEMO_LINK_DAYS, DEMO_SESSION_MINUTES } from '@rayrecords/shared';
import type { ObjectId } from 'mongodb';
import type { Collections } from '../../db/client';
import type { DemoLinkDoc, UserDoc } from '../../db/documents';
import { hashToken } from './sessions';

/** The page of the web app that opens a demo link. */
export const DEMO_LINK_PATH = '/demostracion';

const DAY_MS = 24 * 60 * 60 * 1000;
export const DEMO_SESSION_MS = DEMO_SESSION_MINUTES * 60 * 1000;

/** Which accounts a link may open: the demo ones, and never one with the administration. */
export function opensWithLink(user: Pick<UserDoc, 'demo' | 'role' | 'status'>): boolean {
  return user.demo === true && user.role !== 'admin' && user.status !== 'disabled';
}

/** A new link. The earlier ones go on working: each is for somebody. */
export async function createDemoLink(
  c: Collections,
  userId: ObjectId,
  createdBy: ObjectId,
  now = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + DEMO_LINK_DAYS * DAY_MS);
  await c.demoLinks.insertOne({
    _id: hashToken(token),
    userId,
    createdBy,
    createdAt: now,
    expiresAt,
  });
  return { token, expiresAt };
}

/**
 * The link of `token`, whose `expiresAt` is the end of the visit: the first time it is opened the
 * clock starts, atomically, and no later opening moves it. `null` when it no longer works.
 */
export async function openDemoLink(
  c: Collections,
  token: string,
  now = new Date(),
): Promise<DemoLinkDoc | null> {
  const _id = hashToken(token);
  const alive = { _id, expiresAt: { $gt: now } };
  const first = await c.demoLinks.findOneAndUpdate(
    { ...alive, openedAt: { $exists: false } },
    { $set: { openedAt: now, expiresAt: new Date(now.getTime() + DEMO_SESSION_MS) } },
    { returnDocument: 'after' },
  );
  return first ?? c.demoLinks.findOne(alive);
}
