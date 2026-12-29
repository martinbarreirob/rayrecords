import { z } from 'zod';
import { SECTION_IDS, SERVICE_IDS, type SectionId } from '../services';
import { IsoDateTime, ObjectIdString } from './common';

/**
 * Which theme the user wants. `system` (follow the device) is no longer offered, but accounts that
 * saved it keep working.
 */
export const ThemePreferenceSchema = z.enum(['system', 'light', 'dark']);
export type ThemePreference = z.infer<typeof ThemePreferenceSchema>;

/**
 * What an account may do besides its sections: `admin` also has the administration area and the
 * element inspector.
 */
export const UserRoleSchema = z.enum(['admin', 'user']);
export type UserRole = z.infer<typeof UserRoleSchema>;

/** The parts of the app an account may use (see `services.ts`). */
export const ServiceIdSchema = z.enum(SERVICE_IDS);
export const SectionIdSchema = z.enum(SECTION_IDS as readonly [SectionId, ...SectionId[]]);

/** A disabled account cannot sign in; missing means active. */
export const UserStatusSchema = z.enum(['active', 'disabled']);
export type UserStatus = z.infer<typeof UserStatusSchema>;

/**
 * An admin viewing the app as another user: the session answers as that user until it ends (by
 * hand or at `expiresAt`). Without `allowWrites` only reading is allowed.
 */
export const ImpersonationSchema = z.object({
  by: z.object({
    id: ObjectIdString,
    username: z.string(),
    displayName: z.string().optional(),
  }),
  allowWrites: z.boolean(),
  startedAt: IsoDateTime,
  expiresAt: IsoDateTime,
});
export type Impersonation = z.infer<typeof ImpersonationSchema>;

export const UserSchema = z.object({
  id: ObjectIdString,
  username: z.string(),
  theme: ThemePreferenceSchema,
  /** High contrast: stronger borders, text and surfaces, for screens that wash out the soft greys. */
  contrast: z.boolean(),
  role: UserRoleSchema,
  /** The sections the account really has (see `effectiveSections`). */
  sections: z.array(SectionIdSchema),
  /** The services with at least one of those sections. */
  services: z.array(ServiceIdSchema),
  /** While true the API only answers `/auth/me`, `/auth/logout` and `/account/password`. */
  mustChangePassword: z.boolean(),
  /** For the header of the user menu; missing until it is filled in. */
  displayName: z.string().optional(),
  email: z.string().optional(),
  /** Present while an admin views the app as this user (the session is the admin's). */
  impersonation: ImpersonationSchema.optional(),
  /** Present in a session opened with a demo link: when it closes. It is never made longer. */
  demoEndsAt: IsoDateTime.optional(),
});
export type User = z.infer<typeof UserSchema>;

/** What a user can change about their own account: any of its preferences, at least one. */
export const UpdateUserSchema = z
  .object({ theme: ThemePreferenceSchema.optional(), contrast: z.boolean().optional() })
  .refine((input) => input.theme !== undefined || input.contrast !== undefined, {
    message: 'Nothing to change',
  });
export type UpdateUser = z.infer<typeof UpdateUserSchema>;

export const LoginInputSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(256),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

/**
 * Error format shared by the whole API. `details` only appears on validation errors; `conflict` on
 * some 409s, with the record in the way (the reservation holding a table, for example).
 */
export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
    conflict: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorSchema>;
