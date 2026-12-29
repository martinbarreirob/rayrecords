import {
  LoginInputSchema,
  PasswordResetRequestSchema,
  PasswordTokenInfoSchema,
  SetPasswordWithTokenSchema,
  UpdateUserSchema,
  UserSchema,
} from '@rayrecords/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { USERNAME_COLLATION } from '../../db/indexes';
import { ApiError } from '../../http/errors';
import { auditParty, recordAudit } from '../audit/audit';
import { setSessionCookie } from './guard';
import { endImpersonation } from './impersonation';
import { openDemoLink, opensWithLink } from './demo-links';
import { DUMMY_HASH, verifyPassword } from './password';
import { registerFailedPassword } from './lockout';
import { lookUpPasswordToken, type PasswordTokenLookup } from './password-tokens';
import { SESSION_COOKIE, createSession, deleteSession } from './sessions';
import { assertPasswordAcceptable, isLocked, publicUser, storePassword, toUser } from './users';

/**
 * 10 attempts per IP every 15 minutes: enough for real use, useless for brute force. Typing the
 * current password to change it has the same limit, so guessing it there is as slow.
 */
export const LOGIN_RATE_LIMIT = { max: 10, timeWindow: '15 minutes' };
/** The public link pages: the token is 256 random bits, the limit only stops hammering. */
const PASSWORD_TOKEN_RATE_LIMIT = { max: 30, timeWindow: '15 minutes' };
/** «¿Has olvidado la contraseña?»: a person asks once or twice; more only fills the admin's queue. */
const RESET_REQUEST_RATE_LIMIT = { max: 5, timeWindow: '15 minutes' };
/** A repeated request only refreshes its date; the audit log records it at most once an hour. */
const RESET_REQUEST_AUDIT_GAP_MS = 60 * 60 * 1000;

const accountDisabled = () => new ApiError(403, 'account_disabled', 'Esta cuenta está desactivada');

const invalidCredentials = () =>
  new ApiError(401, 'invalid_credentials', 'Usuario o contraseña incorrectos');

function tokenError(state: Exclude<PasswordTokenLookup['state'], 'valid'>): ApiError {
  if (state === 'missing') return new ApiError(404, 'token_not_found', 'El enlace no es válido');
  return state === 'used'
    ? new ApiError(410, 'token_used', 'Este enlace ya se ha usado')
    : new ApiError(410, 'token_expired', 'Este enlace ha caducado');
}

const TokenParams = z.object({ token: z.string().min(1).max(200) });

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const c = app.db.collections;

  app.post(
    '/auth/login',
    {
      config: { public: true, rateLimit: LOGIN_RATE_LIMIT },
      schema: { body: LoginInputSchema, response: { 200: UserSchema } },
    },
    async (request, reply) => {
      const { username, password } = request.body;
      const now = new Date();
      // Usernames ignore case (older ones are kept as typed): the unique index guarantees one match.
      const user = await c.users.findOne({ username }, { collation: USERNAME_COLLATION });

      // A locked account answers like a wrong password, without checking it (a filler hash keeps
      // the timing the same), so guessing cannot go on and the lock is not revealed.
      if (user && isLocked(user, now)) {
        await verifyPassword(password, DUMMY_HASH);
        await recordAudit(
          c,
          {
            action: 'login.failed',
            target: auditParty(user),
            details: { reason: 'locked' },
          },
          request,
        );
        throw invalidCredentials();
      }

      // Always verify (against a filler hash if the user does not exist) and answer the same way,
      // so neither the message nor the timing reveals whether the user exists.
      const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
      if (!user || !valid) {
        // An unknown username is not stored: people type their password in that field by mistake.
        if (user) await registerFailedPassword(c, user, request, 'login', now);
        else
          await recordAudit(
            c,
            { action: 'login.failed', details: { reason: 'unknown_user' } },
            request,
          );
        throw invalidCredentials();
      }

      // Only someone who knows the password learns that the account is disabled.
      if (user.status === 'disabled') {
        await recordAudit(
          c,
          {
            action: 'login.failed',
            target: auditParty(user),
            details: { reason: 'disabled' },
          },
          request,
        );
        throw accountDisabled();
      }

      const [, { token, expiresAt }] = await Promise.all([
        c.users.updateOne(
          { _id: user._id },
          { $set: { lastLoginAt: now }, $unset: { failedLogins: '', lockedUntil: '' } },
        ),
        createSession(c, user._id, request.headers['user-agent'], now),
      ]);
      setSessionCookie(reply, token, expiresAt, request.protocol === 'https');
      const self = auditParty(user);
      await recordAudit(c, { action: 'login.success', actor: self, target: self }, request);
      return toUser(user);
    },
  );

  app.post(
    '/auth/logout',
    {
      config: { allowedWhilePasswordChangeRequired: true, allowedWhileImpersonating: true },
      schema: { response: { 204: z.null() } },
    },
    async (request, reply) => {
      const token = request.cookies[SESSION_COOKIE];
      if (token) await deleteSession(c, token);
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      // While viewing the app as another user, the session that closes is the admin's.
      const viewer = request.impersonation?.admin;
      const user = viewer ? auditParty(viewer) : request.user!;
      await recordAudit(c, { action: 'logout', target: user }, request);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/auth/me',
    {
      config: { allowedWhilePasswordChangeRequired: true, allowedWhileImpersonating: true },
      schema: { response: { 200: UserSchema } },
    },
    async (request) => publicUser(request.user!),
  );

  /**
   * Ends viewing the app as another user: the session is the admin's again, and the answer is the
   * admin. Without an impersonation (it may have ended on its own) it only answers the user.
   */
  app.delete(
    '/auth/impersonation',
    {
      config: { allowedWhileImpersonating: true },
      schema: { response: { 200: UserSchema } },
    },
    async (request) => {
      const active = request.impersonation;
      if (!active) return publicUser(request.user!);
      // Ended meanwhile by another request (its time ran out): that one logged the end.
      if (!(await endImpersonation(c, request.user!.sessionId))) return toUser(active.admin);
      await recordAudit(
        c,
        {
          action: 'impersonation.end',
          target: auditParty(active.target),
          details: { reason: 'stopped' },
        },
        request,
      );
      return toUser(active.admin);
    },
  );

  /**
   * The user's own preferences: the theme and high contrast. Only the fields sent change, and the
   * answer is the user as stored after the change, so a quick second change sent before the first
   * one answered is not undone by it. Allowed during a forced password change: it is cosmetic.
   */
  app.patch(
    '/auth/me',
    {
      config: { allowedWhilePasswordChangeRequired: true },
      schema: { body: UpdateUserSchema, response: { 200: UserSchema } },
    },
    async (request) => {
      const user = request.user!;
      const { theme, contrast } = request.body;
      const changes = {
        ...(theme !== undefined && { theme }),
        ...(contrast !== undefined && { contrast }),
      };
      const doc = await c.users.findOneAndUpdate(
        { _id: new ObjectId(user.id) },
        { $set: changes },
        { returnDocument: 'after' },
      );
      if (!doc) throw new ApiError(401, 'unauthorized', 'Sesión no válida o caducada');
      return { ...toUser(doc), ...(user.demoEndsAt && { demoEndsAt: user.demoEndsAt }) };
    },
  );

  /**
   * «¿Has olvidado la contraseña?» on the login: marks the account so an admin sees the request and
   * sends a reset link. Public, and the answer is always the same 204, so it never tells whether the
   * user exists or is disabled; a disabled account stores nothing.
   */
  app.post(
    '/auth/password-reset-request',
    {
      config: { public: true, rateLimit: RESET_REQUEST_RATE_LIMIT },
      schema: { body: PasswordResetRequestSchema, response: { 204: z.null() } },
    },
    async (request, reply) => {
      const now = new Date();
      const user = await c.users.findOne(
        { username: request.body.username },
        { collation: USERNAME_COLLATION },
      );
      // Answered before anything is written, so the timing is the same whether the user exists.
      await reply.status(204).send(null);
      if (!user || user.status === 'disabled') return reply;
      try {
        await c.users.updateOne({ _id: user._id }, { $set: { passwordResetRequestedAt: now } });
        const previous = user.passwordResetRequestedAt;
        if (!previous || now.getTime() - previous.getTime() >= RESET_REQUEST_AUDIT_GAP_MS) {
          // No actor: anyone can type a username, so the request does not prove who sent it.
          await recordAudit(
            c,
            { action: 'password.reset_requested', target: auditParty(user) },
            request,
          );
        }
      } catch (error) {
        request.log.error({ err: error }, 'Could not store the password reset request');
      }
      return reply;
    },
  );

  /**
   * Opens a demo account with a link of an admin, without a password. The session closes 20 minutes
   * after the link was first opened, whatever is done in it; opened again meanwhile (another device),
   * the link enters until that same moment. Public.
   */
  app.post(
    '/auth/demo-link/:token',
    {
      config: { public: true, rateLimit: PASSWORD_TOKEN_RATE_LIMIT },
      schema: { params: TokenParams, response: { 200: UserSchema } },
    },
    async (request, reply) => {
      const now = new Date();
      const link = await openDemoLink(c, request.params.token, now);
      const user = link && (await c.users.findOne({ _id: link.userId }));
      if (!user || !opensWithLink(user)) {
        throw new ApiError(410, 'demo_ended', 'Este enlace ya no sirve: pide otro, por favor');
      }
      // The browser keeps one session: the one it had would be left open with nobody in it.
      const previous = request.cookies[SESSION_COOKIE];
      const [{ token, expiresAt }] = await Promise.all([
        createSession(c, user._id, request.headers['user-agent'], now, link.expiresAt),
        c.users.updateOne({ _id: user._id }, { $set: { lastLoginAt: now } }),
        previous && deleteSession(c, previous),
      ]);
      setSessionCookie(reply, token, expiresAt, request.protocol === 'https');
      // No actor: whoever has the link opens it.
      await recordAudit(c, { action: 'demo.link_opened', target: auditParty(user) }, request);
      return { ...toUser(user), demoEndsAt: expiresAt.toISOString() };
    },
  );

  /** What the page of a one-time link shows before asking for the new password. Public. */
  app.get(
    '/auth/password-token/:token',
    {
      config: { public: true, rateLimit: PASSWORD_TOKEN_RATE_LIMIT },
      schema: { params: TokenParams, response: { 200: PasswordTokenInfoSchema } },
    },
    async (request) => {
      const found = await lookUpPasswordToken(c, request.params.token);
      if (found.state !== 'valid') throw tokenError(found.state);
      const user = await c.users.findOne({ _id: found.doc.userId });
      if (!user) throw tokenError('missing');
      if (user.status === 'disabled') throw accountDisabled();
      return {
        purpose: found.doc.purpose,
        username: user.username,
        ...(user.displayName !== undefined && { displayName: user.displayName }),
        expiresAt: found.doc.expiresAt.toISOString(),
      };
    },
  );

  /**
   * Sets the password from a one-time link. It does not sign in: every session is closed and the
   * user logs in with the new password, which proves it was typed as meant.
   */
  app.post(
    '/auth/password-token/:token',
    {
      config: { public: true, rateLimit: PASSWORD_TOKEN_RATE_LIMIT },
      schema: {
        params: TokenParams,
        body: SetPasswordWithTokenSchema,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const now = new Date();
      const found = await lookUpPasswordToken(c, request.params.token, now);
      if (found.state !== 'valid') throw tokenError(found.state);
      const user = await c.users.findOne({ _id: found.doc.userId });
      if (!user) throw tokenError('missing');
      // A disabled account could not sign in with it: the link waits until it is enabled again.
      if (user.status === 'disabled') throw accountDisabled();
      assertPasswordAcceptable(request.body.password, { username: user.username });

      // Claimed atomically: two requests with the same link cannot both set a password.
      const claimed = await c.passwordTokens.findOneAndUpdate(
        { _id: found.doc._id, usedAt: { $exists: false }, expiresAt: { $gt: now } },
        { $set: { usedAt: now } },
      );
      if (!claimed) throw tokenError('used');

      await storePassword(
        c,
        user._id,
        request.body.password,
        { mustChangePassword: false, closeSessions: 'all' },
        now,
      );
      const self = auditParty(user);
      await recordAudit(
        c,
        {
          action: 'password.link_used',
          actor: self,
          target: self,
          details: { purpose: found.doc.purpose },
        },
        request,
      );
      return reply.status(204).send(null);
    },
  );
};
