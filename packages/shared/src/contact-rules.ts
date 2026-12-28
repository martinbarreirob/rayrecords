/**
 * Limits and formats of an account's contact data, with no dependencies: the API validates with the
 * Zod schemas built from them (`schemas/users.ts`) and the web forms can check the same rules while
 * the user types, so they live apart from the schemas (the package is `sideEffects: false`).
 */

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 64;
/** Lowercase letters, digits, dots, dashes and underscores (checked after lowercasing). */
export const USERNAME_RE = /^[a-z0-9._-]+$/;

export const DISPLAY_NAME_MAX_LENGTH = 80;

export const EMAIL_MAX_LENGTH = 254;
/** Something, an at sign, something with a dot: the real check is the link the user receives. */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const PHONE_MIN_LENGTH = 6;
export const PHONE_MAX_LENGTH = 32;
/** Digits, spaces and + ( ) -. */
export const PHONE_RE = /^[0-9 +()-]+$/;

/** A phone as the API accepts it, already trimmed. */
export const isPhone = (text: string): boolean =>
  text.length >= PHONE_MIN_LENGTH && text.length <= PHONE_MAX_LENGTH && PHONE_RE.test(text);

export const isEmail = (text: string): boolean =>
  text.length <= EMAIL_MAX_LENGTH && EMAIL_RE.test(text);

/** Maximum length of each address field. */
export const ADDRESS_MAX_LENGTHS = {
  line1: 120,
  line2: 120,
  postalCode: 16,
  city: 80,
  province: 80,
  country: 80,
} as const;

/** The admin's internal note about a user. */
export const INTERNAL_NOTES_MAX_LENGTH = 1000;
