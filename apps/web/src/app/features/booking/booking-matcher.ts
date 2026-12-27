import { UrlSegment, type UrlMatcher } from '@angular/router';

/** `/@barberia-pepe` and everything under it, with the name as the `slug` parameter. */
export const bookingMatcher: UrlMatcher = (segments) => {
  const first = segments[0];
  if (!first || !/^@./.test(first.path)) return null;
  return { consumed: [first], posParams: { slug: new UrlSegment(first.path.slice(1), {}) } };
};
