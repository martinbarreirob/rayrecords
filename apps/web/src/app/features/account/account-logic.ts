import {
  ADDRESS_MAX_LENGTHS,
  DISPLAY_NAME_MAX_LENGTH,
  EMAIL_MAX_LENGTH,
  EMAIL_RE,
  PHONE_MAX_LENGTH,
  PHONE_MIN_LENGTH,
  checkPasswordRules,
  type Address,
  type PasswordContext,
  type PasswordRuleCheck,
  isPhone,
} from '@rayrecords/shared';

/*
 * Pure logic of the account screens (and of the administration, which edits the same contact
 * data): the form drafts, what changed, the live password checklist and how a session is named.
 * No Angular and no Zod: the server validates again with the shared schemas.
 */

/** The contact data as the form holds them: every field a string, empty when missing. */
export interface ContactDraft {
  displayName: string;
  email: string;
  phone: string;
  line1: string;
  line2: string;
  postalCode: string;
  city: string;
  province: string;
  country: string;
}

export type ContactField = keyof ContactDraft;

/** What an account has stored (the profile, or an admin's view of a user). */
export interface ContactSource {
  displayName?: string;
  email?: string;
  phone?: string;
  address?: Address;
}

/** The changes to send; `null` clears a field. */
export interface ContactChanges {
  displayName?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: Address | null;
}

/** Longest value of each field, as the API accepts it. */
export const CONTACT_LIMITS: Readonly<Record<ContactField, number>> = {
  displayName: DISPLAY_NAME_MAX_LENGTH,
  email: EMAIL_MAX_LENGTH,
  phone: PHONE_MAX_LENGTH,
  ...ADDRESS_MAX_LENGTHS,
};

export function contactDraftOf(source: ContactSource | null | undefined): ContactDraft {
  const address = source?.address;
  return {
    displayName: source?.displayName ?? '',
    email: source?.email ?? '',
    phone: source?.phone ?? '',
    line1: address?.line1 ?? '',
    line2: address?.line2 ?? '',
    postalCode: address?.postalCode ?? '',
    city: address?.city ?? '',
    province: address?.province ?? '',
    country: address?.country ?? '',
  };
}

/** The four parts an address cannot go without, with the name the error uses. */
const REQUIRED_ADDRESS: readonly [ContactField, string][] = [
  ['line1', 'la dirección'],
  ['postalCode', 'el código postal'],
  ['city', 'la ciudad'],
  ['country', 'el país'],
];

const ADDRESS_FIELDS: readonly ContactField[] = [
  'line1',
  'line2',
  'postalCode',
  'city',
  'province',
  'country',
];

/** "a, b y c". */
function listOf(parts: readonly string[]): string {
  return parts.length < 2
    ? (parts[0] ?? '')
    : `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`;
}

/** The address typed, or `null` when every one of its fields is empty. */
function addressOf(draft: ContactDraft): Address | null {
  const value = (field: ContactField) => draft[field].trim();
  if (ADDRESS_FIELDS.every((field) => value(field) === '')) return null;
  return {
    line1: value('line1'),
    ...(value('line2') && { line2: value('line2') }),
    postalCode: value('postalCode'),
    city: value('city'),
    ...(value('province') && { province: value('province') }),
    country: value('country'),
  };
}

function sameAddress(a: Address | null | undefined, b: Address | null): boolean {
  if (!a || !b) return !a && !b;
  return (
    a.line1 === b.line1 &&
    (a.line2 ?? '') === (b.line2 ?? '') &&
    a.postalCode === b.postalCode &&
    a.city === b.city &&
    (a.province ?? '') === (b.province ?? '') &&
    a.country === b.country
  );
}

export interface ContactResult {
  changes: ContactChanges;
  /** What keeps the form from being sent, in Spanish, with the field to focus. */
  error?: { field: ContactField; message: string };
}

/**
 * What changed between the stored data and the form: emptied fields are cleared (`null`), the
 * address goes whole or not at all. Checks what the server would refuse, so the message is clear:
 * a malformed email or phone, or an address with some but not all of its required parts.
 */
export function contactChanges(source: ContactSource | null, draft: ContactDraft): ContactResult {
  const changes: ContactChanges = {};
  const displayName = draft.displayName.trim();
  const email = draft.email.trim().toLowerCase();
  const phone = draft.phone.trim();

  if (email && !EMAIL_RE.test(email)) {
    return { changes, error: { field: 'email', message: 'El correo no parece válido.' } };
  }
  if (phone && !isPhone(phone)) {
    return {
      changes,
      error: {
        field: 'phone',
        message: `El teléfono admite de ${PHONE_MIN_LENGTH} a ${PHONE_MAX_LENGTH} caracteres: cifras, espacios y + ( ) -.`,
      },
    };
  }
  const address = addressOf(draft);
  if (address) {
    const missing = REQUIRED_ADDRESS.filter(([field]) => draft[field].trim() === '');
    if (missing.length) {
      return {
        changes,
        error: {
          field: missing[0]![0],
          message: `Para guardar la dirección falta ${listOf(missing.map(([, name]) => name))}.`,
        },
      };
    }
  }

  if (displayName !== (source?.displayName ?? '')) changes.displayName = displayName || null;
  if (email !== (source?.email ?? '')) changes.email = email || null;
  if (phone !== (source?.phone ?? '')) changes.phone = phone || null;
  if (!sameAddress(source?.address, address)) changes.address = address;
  return { changes };
}

/** Whether there is anything to send. */
export function hasChanges(changes: object): boolean {
  return Object.values(changes).some((value) => value !== undefined);
}

// --- Passwords -----------------------------------------------------------------------------------

/** One line of the live checklist: the shared rules plus "matches the confirmation". */
export interface PasswordCheck {
  id: PasswordRuleCheck['id'] | 'match';
  label: string;
  ok: boolean;
}

/** The checklist shown under a new password while it is typed. */
export function passwordChecklist(
  password: string,
  confirmation: string,
  context: PasswordContext,
): PasswordCheck[] {
  return [
    ...checkPasswordRules(password, context),
    {
      id: 'match',
      label: 'Coincide con la confirmación',
      ok: confirmation.length > 0 && confirmation === password,
    },
  ];
}

export function checklistPasses(checks: readonly PasswordCheck[]): boolean {
  return checks.every((check) => check.ok);
}

// --- Sessions ------------------------------------------------------------------------------------

function browserOf(userAgent: string): string | null {
  if (/Edg\//.test(userAgent)) return 'Edge';
  if (/OPR\//.test(userAgent)) return 'Opera';
  if (/Firefox\//.test(userAgent)) return 'Firefox';
  if (/Chrome\//.test(userAgent)) return 'Chrome';
  if (/Safari\//.test(userAgent)) return 'Safari';
  return null;
}

function systemOf(userAgent: string): string | null {
  if (/iPhone|iPad|iPod/.test(userAgent)) return 'iOS';
  if (/Android/.test(userAgent)) return 'Android';
  if (/Windows/.test(userAgent)) return 'Windows';
  if (/Mac OS X|Macintosh/.test(userAgent)) return 'macOS';
  if (/Linux/.test(userAgent)) return 'Linux';
  return null;
}

/** A session's device in words, from its user agent: "Chrome en Windows". */
export function describeDevice(userAgent: string | undefined): string {
  if (!userAgent) return 'Dispositivo desconocido';
  const browser = browserOf(userAgent);
  const system = systemOf(userAgent);
  if (browser && system) return `${browser} en ${system}`;
  return browser ?? system ?? 'Dispositivo desconocido';
}
