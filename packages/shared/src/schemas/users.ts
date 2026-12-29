import { z } from 'zod';
import { AUDIT_ACTIONS, AUDIT_MAX_PAGE_SIZE, AUDIT_PAGE_SIZE } from '../audit-constants';
import {
  ADDRESS_MAX_LENGTHS,
  DISPLAY_NAME_MAX_LENGTH,
  EMAIL_MAX_LENGTH,
  EMAIL_RE,
  INTERNAL_NOTES_MAX_LENGTH,
  PHONE_MAX_LENGTH,
  PHONE_MIN_LENGTH,
  PHONE_RE,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  USERNAME_RE,
} from '../contact-rules';
import { MAX_PASSWORD_LENGTH } from '../password-rules';
import { SectionIdSchema, ServiceIdSchema, UserRoleSchema, UserStatusSchema } from './auth';
import { DateOnlySchema, IsoDateTime, ObjectIdString, Text } from './common';

/*
 * Accounts: the user's own profile (`/account`), the administration of users (`/admin`), one-time
 * password links and the audit log. The password rules themselves live in `password-rules.ts`
 * (no Zod) and are checked by the API, so the error can say which rule failed.
 */

/** The login id: immutable once created, lowercased, so `Ana` and `ana` cannot both exist. */
export const UsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(USERNAME_MIN_LENGTH)
  .max(USERNAME_MAX_LENGTH)
  .regex(USERNAME_RE, 'Only letters, digits, dots, dashes and underscores');

export const DisplayNameSchema = Text(DISPLAY_NAME_MAX_LENGTH);
/** Lowercased, so the unique index treats `Ana@x.es` and `ana@x.es` as the same address. */
export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(EMAIL_MAX_LENGTH)
  .regex(EMAIL_RE, 'Invalid email');
export const PhoneSchema = z
  .string()
  .trim()
  .min(PHONE_MIN_LENGTH)
  .max(PHONE_MAX_LENGTH)
  .regex(PHONE_RE, 'Only digits, spaces and + ( ) -');

const max = ADDRESS_MAX_LENGTHS;
export const AddressSchema = z.object({
  line1: Text(max.line1),
  line2: Text(max.line2).optional(),
  postalCode: Text(max.postalCode),
  city: Text(max.city),
  province: Text(max.province).optional(),
  country: Text(max.country),
});
export type Address = z.infer<typeof AddressSchema>;

/** The admin's internal note about a user: never shown to the user themself. */
export const InternalNotesSchema = z.string().trim().max(INTERNAL_NOTES_MAX_LENGTH);

const PasswordInput = z.string().min(1).max(MAX_PASSWORD_LENGTH);

// --- Own account -------------------------------------------------------------------------------

export const AccountProfileSchema = z.object({
  id: ObjectIdString,
  username: z.string(),
  displayName: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  address: AddressSchema.optional(),
  role: UserRoleSchema,
  services: z.array(ServiceIdSchema),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime.optional(),
  lastLoginAt: IsoDateTime.optional(),
  passwordChangedAt: IsoDateTime.optional(),
});
export type AccountProfile = z.infer<typeof AccountProfileSchema>;

/** Contact fields; `null` clears one. At least one field. */
const ContactChangesSchema = z.object({
  displayName: DisplayNameSchema.nullable().optional(),
  email: EmailSchema.nullable().optional(),
  phone: PhoneSchema.nullable().optional(),
  address: AddressSchema.nullable().optional(),
});

const notEmpty = (input: object) => Object.values(input).some((value) => value !== undefined);

export const UpdateProfileSchema = ContactChangesSchema.refine(notEmpty, {
  message: 'Nothing to change',
});
export type UpdateProfile = z.infer<typeof UpdateProfileSchema>;

export const ChangePasswordInputSchema = z.object({
  currentPassword: PasswordInput,
  newPassword: PasswordInput,
});
export type ChangePasswordInput = z.infer<typeof ChangePasswordInputSchema>;

/** A session as its owner sees it: `id` is a public id, never the stored token hash. */
export const SessionInfoSchema = z.object({
  id: z.string(),
  createdAt: IsoDateTime,
  lastSeenAt: IsoDateTime,
  userAgent: z.string().optional(),
  /** The session making the request: it is closed with logout, not from the list. */
  current: z.boolean(),
});
export type SessionInfo = z.infer<typeof SessionInfoSchema>;

export const SessionsClosedSchema = z.object({ closed: z.number().int().nonnegative() });
export type SessionsClosed = z.infer<typeof SessionsClosedSchema>;

// --- One-time password links ---------------------------------------------------------------------

export const PasswordTokenPurposeSchema = z.enum(['invite', 'reset']);
export type PasswordTokenPurpose = z.infer<typeof PasswordTokenPurposeSchema>;

/** What the public page shows before the new password is typed. */
export const PasswordTokenInfoSchema = z.object({
  purpose: PasswordTokenPurposeSchema,
  username: z.string(),
  displayName: z.string().optional(),
  expiresAt: IsoDateTime,
});
export type PasswordTokenInfo = z.infer<typeof PasswordTokenInfoSchema>;

export const SetPasswordWithTokenSchema = z.object({ password: PasswordInput });
export type SetPasswordWithToken = z.infer<typeof SetPasswordWithTokenSchema>;

/** «¿Has olvidado la contraseña?» on the login: asks an admin for a reset link. Public. */
export const PasswordResetRequestSchema = z.object({ username: z.string().trim().min(1).max(64) });
export type PasswordResetRequest = z.infer<typeof PasswordResetRequestSchema>;

/** A link the admin copies and sends: the raw token is in it and is never shown again. */
export const PasswordLinkSchema = z.object({ url: z.string(), expiresAt: IsoDateTime });
export type PasswordLink = z.infer<typeof PasswordLinkSchema>;

// --- Administration ------------------------------------------------------------------------------

export const AdminUserSummarySchema = z.object({
  id: ObjectIdString,
  username: z.string(),
  displayName: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  role: UserRoleSchema,
  /** What the account really has, and the services with at least one of those sections. */
  sections: z.array(SectionIdSchema),
  services: z.array(ServiceIdSchema),
  status: UserStatusSchema,
  lastLoginAt: IsoDateTime.optional(),
  createdAt: IsoDateTime,
  activeSessions: z.number().int().nonnegative(),
  /** Too many failed logins: sign-in is refused until `lockedUntil` or an admin unlocks it. */
  locked: z.boolean(),
  mustChangePassword: z.boolean(),
  /** The user asked for a reset from the login and no admin or new password has resolved it yet. */
  passwordResetRequestedAt: IsoDateTime.optional(),
  /** An account to show the app with: an admin can make links that open it without a password. */
  demo: z.boolean().optional(),
});
export type AdminUserSummary = z.infer<typeof AdminUserSummarySchema>;

export const AdminUserDetailSchema = AdminUserSummarySchema.extend({
  address: AddressSchema.optional(),
  notes: z.string().optional(),
  updatedAt: IsoDateTime.optional(),
  passwordChangedAt: IsoDateTime.optional(),
  createdBy: z.object({ id: ObjectIdString, username: z.string().optional() }).optional(),
  lockedUntil: IsoDateTime.optional(),
  failedLogins: z.number().int().nonnegative(),
  /**
   * The first account, whose data are the unprefixed collections: it cannot be deleted (there is no
   * prefix to tell its collections apart from the shared ones).
   */
  primary: z.boolean(),
  /**
   * This is an active admin and no other one exists: it cannot be demoted, disabled or deleted
   * (there must always be an active admin).
   */
  lastActiveAdmin: z.boolean(),
});
export type AdminUserDetail = z.infer<typeof AdminUserDetailSchema>;

/** A pending «forgot password» request, for the notice an admin gets on entering the app. */
export const PasswordResetRequestInfoSchema = z.object({
  id: ObjectIdString,
  username: z.string(),
  displayName: z.string().optional(),
  requestedAt: IsoDateTime,
});
export type PasswordResetRequestInfo = z.infer<typeof PasswordResetRequestInfoSchema>;

export const AdminUsersQuerySchema = z.object({
  role: UserRoleSchema.optional(),
  status: UserStatusSchema.optional(),
});
export type AdminUsersQuery = z.infer<typeof AdminUsersQuerySchema>;

/** How a new user gets in: a link to choose the password, or a temporary one to change at once. */
export const NewUserAccessSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('invite') }),
  z.object({ mode: z.literal('password'), password: PasswordInput }),
]);
export type NewUserAccess = z.infer<typeof NewUserAccessSchema>;

export const AdminCreateUserSchema = z.object({
  username: UsernameSchema,
  displayName: DisplayNameSchema.optional(),
  email: EmailSchema.optional(),
  phone: PhoneSchema.optional(),
  address: AddressSchema.optional(),
  role: UserRoleSchema,
  /** At least one for a `user` (checked by the API). */
  sections: z.array(SectionIdSchema).max(100),
  notes: InternalNotesSchema.optional(),
  access: NewUserAccessSchema,
});
export type AdminCreateUser = z.infer<typeof AdminCreateUserSchema>;

export const AdminCreateUserResponseSchema = z.object({
  user: AdminUserDetailSchema,
  /** Only in invite mode: the link to send to the new user. */
  invite: PasswordLinkSchema.optional(),
});
export type AdminCreateUserResponse = z.infer<typeof AdminCreateUserResponseSchema>;

export const AdminUpdateUserSchema = ContactChangesSchema.extend({
  notes: InternalNotesSchema.nullable().optional(),
  role: UserRoleSchema.optional(),
  sections: z.array(SectionIdSchema).max(100).optional(),
  /**
   * What an earlier version sent instead of the sections. Refused and not ignored: a page left open
   * from then would take an admin's role and leave them every section.
   */
  services: z.never().optional(),
  status: UserStatusSchema.optional(),
}).refine(notEmpty, { message: 'Nothing to change' });
export type AdminUpdateUser = z.infer<typeof AdminUpdateUserSchema>;

/** Viewing the app as a user: read-only unless `allowWrites`. */
export const StartImpersonationSchema = z.object({ allowWrites: z.boolean().default(false) });
export type StartImpersonation = z.input<typeof StartImpersonationSchema>;

/** A new reset link, with the account as it is after creating it (its pending request resolved). */
/** Closing a user's sessions from the administration: how many, and the account as it is now. */
export const AdminSessionsClosedSchema = z.object({
  closed: z.number().int().nonnegative(),
  user: AdminUserDetailSchema,
});
export type AdminSessionsClosed = z.infer<typeof AdminSessionsClosedSchema>;

export const AdminResetLinkResponseSchema = PasswordLinkSchema.extend({
  user: AdminUserDetailSchema,
});
export type AdminResetLinkResponse = z.infer<typeof AdminResetLinkResponseSchema>;

export const AdminSetPasswordSchema = z.object({ password: PasswordInput });
export type AdminSetPassword = z.infer<typeof AdminSetPasswordSchema>;

/** Deleting asks for the username typed again, so a slip of the mouse cannot do it. */
export const AdminDeleteUserSchema = z.object({
  confirmUsername: z.string().trim().min(1).max(64),
});
export type AdminDeleteUser = z.infer<typeof AdminDeleteUserSchema>;

// --- Audit log -----------------------------------------------------------------------------------

export const AuditActionSchema = z.enum(AUDIT_ACTIONS);

/** Extra facts of an event: names of changed fields, a reason. Never secrets. */
export const AuditDetailsSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
);
export type AuditDetails = z.infer<typeof AuditDetailsSchema>;

export const AuditEventSchema = z.object({
  id: ObjectIdString,
  at: IsoDateTime,
  actorId: ObjectIdString.optional(),
  actorUsername: z.string().optional(),
  action: AuditActionSchema,
  targetId: ObjectIdString.optional(),
  targetUsername: z.string().optional(),
  ip: z.string().optional(),
  userAgent: z.string().optional(),
  details: AuditDetailsSchema.optional(),
});
export type AuditEvent = z.infer<typeof AuditEventSchema>;

export const AuditQuerySchema = z.object({
  /** Events where the user is the actor or the target. */
  userId: ObjectIdString.optional(),
  action: AuditActionSchema.optional(),
  /** Days in the app's time zone, both included. */
  from: DateOnlySchema.optional(),
  to: DateOnlySchema.optional(),
  limit: z.coerce.number().int().min(1).max(AUDIT_MAX_PAGE_SIZE).default(AUDIT_PAGE_SIZE),
  /** `nextCursor` of the previous page. */
  before: z.string().max(80).optional(),
});
export type AuditQuery = z.infer<typeof AuditQuerySchema>;

export const AuditPageSchema = z.object({
  events: z.array(AuditEventSchema),
  /** Present while there are older events. */
  nextCursor: z.string().optional(),
});
export type AuditPage = z.infer<typeof AuditPageSchema>;
