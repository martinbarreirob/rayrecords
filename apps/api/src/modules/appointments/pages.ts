import { effectiveServices, type BookingPage } from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import type { Collections, Database } from '../../db/client';
import type { BookingPageDoc, UserDoc } from '../../db/documents';
import { ApiError } from '../../http/errors';

/**
 * The data of the public demo account, whose password anyone knows: it never sends an email and its
 * page cannot be changed, or it would send and publish whatever a stranger wrote.
 */
export const DEMO_DATA_PREFIX = 'demo_';

/** How many earlier addresses keep leading to the page. */
export const KEPT_SLUGS = 5;

export function toPage(doc: BookingPageDoc): BookingPage {
  return {
    slug: doc.slugs?.[0] ?? '',
    enabled: doc.enabled,
    name: doc.name,
    intro: doc.intro,
    address: doc.address,
    phone: doc.phone,
    email: doc.email,
  };
}

/** The page of a user, or what a new one starts from: the business and contact data they have. */
export async function pageOf(shared: Collections, userId: string): Promise<BookingPage> {
  const _id = new ObjectId(userId);
  const doc = await shared.bookingPages.findOne({ userId: _id });
  if (doc) return toPage(doc);
  const user = await shared.users.findOne(
    { _id },
    { projection: { 'business.name': 1, displayName: 1, phone: 1, email: 1 } },
  );
  return {
    slug: '',
    enabled: false,
    name: user?.business?.name || user?.displayName || '',
    intro: '',
    address: '',
    phone: user?.phone ?? '',
    email: user?.email ?? '',
  };
}

export interface OpenPage {
  page: BookingPageDoc;
  user: Pick<UserDoc, '_id' | 'dataPrefix' | 'business'>;
  /** The data of that business, and only of it. */
  data: Collections;
  demo: boolean;
}

/**
 * The page at an address and the data behind it, for requests without a session. The same 404
 * whether the address does not exist, its account is disabled or it no longer has the service.
 */
export async function openPage(db: Database, slug: string): Promise<OpenPage> {
  const shared = db.collections;
  const page = await shared.bookingPages.findOne({ slugs: slug.toLowerCase() });
  const user =
    page &&
    (await shared.users.findOne(
      { _id: page.userId },
      { projection: { dataPrefix: 1, business: 1, status: 1, role: 1, services: 1 } },
    ));
  if (
    !page ||
    !user ||
    user.status === 'disabled' ||
    !effectiveServices(user.role, user.services).includes('appointments')
  ) {
    throw new ApiError(404, 'not_found', 'No existe esa página');
  }
  return {
    page,
    user,
    data: await db.forUser(user.dataPrefix),
    demo: user.dataPrefix === DEMO_DATA_PREFIX,
  };
}
