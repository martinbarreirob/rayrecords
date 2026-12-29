import { randomBytes } from 'node:crypto';
import {
  AdminCreateUserResponseSchema,
  AdminCreateUserSchema,
  AdminDeleteUserSchema,
  AdminResetLinkResponseSchema,
  AdminSetPasswordSchema,
  AdminUpdateUserSchema,
  AdminUserDetailSchema,
  AdminUserSummarySchema,
  AdminUsersQuerySchema,
  AuditPageSchema,
  AuditQuerySchema,
  ObjectIdString,
  PasswordLinkSchema,
  PasswordResetRequestInfoSchema,
  AdminSessionsClosedSchema,
  IMPERSONATION_MINUTES,
  StartImpersonationSchema,
  UserSchema,
  accountChangeProblem,
  impersonationProblem,
  compactSections,
  effectiveSections,
  isActiveAdmin,
  sectionsProblem,
  type AuditEvent,
} from '@rayrecords/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ObjectId, type Filter } from 'mongodb';
import { z } from 'zod';
import type { AuditEventDoc, UserDoc } from '../../db/documents';
import { ApiError } from '../../http/errors';
import { dayRange, isDuplicateKey } from '../../http/mongo';
import { rethrowEmailTaken, fieldChanges } from '../account/profile';
import { auditParty, recordAudit, recordAudits, type AuditEntry } from '../audit/audit';
import { DEMO_LINK_PATH, createDemoLink, opensWithLink } from '../auth/demo-links';
import { hashPassword } from '../auth/password';
import { startImpersonation, viewedUser } from '../auth/impersonation';
import { createPasswordToken, linkUrl } from '../auth/password-tokens';
import {
  accessChange,
  assertPasswordAcceptable,
  servicesRequired,
  storePassword,
  storedAccess,
} from '../auth/users';
import { assertAccountChange } from './invariants';
import { SUMMARY_PROJECTION, accountState, toAdminDetail, toAdminSummary } from './mapper';
import { dropUserData, newDataPrefix } from './user-data';

const IdParams = z.object({ id: ObjectIdString });

const IMPERSONATION_REFUSALS = {
  self: 'Ya estás en tu propia cuenta',
  admin: 'No se puede ver la app como otro administrador',
  disabled: 'La cuenta está desactivada',
} as const;

/**
 * The cursor of a page of the audit log is the `_id` of its last event: ids carry their time (see
 * `auditEvent`), so the next page is the events with a lower one.
 */
function decodeCursor(cursor: string): ObjectId {
  if (!/^[a-f\d]{24}$/i.test(cursor)) {
    throw new ApiError(400, 'bad_request', 'Cursor no válido');
  }
  return new ObjectId(cursor);
}

function toAuditEvent(doc: AuditEventDoc): AuditEvent {
  return {
    id: doc._id.toHexString(),
    at: doc.at.toISOString(),
    ...(doc.actorId && { actorId: doc.actorId.toHexString() }),
    ...(doc.actorUsername !== undefined && { actorUsername: doc.actorUsername }),
    action: doc.action,
    ...(doc.targetId && { targetId: doc.targetId.toHexString() }),
    ...(doc.targetUsername !== undefined && { targetUsername: doc.targetUsername }),
    ...(doc.ip !== undefined && { ip: doc.ip }),
    ...(doc.userAgent !== undefined && { userAgent: doc.userAgent }),
    ...(doc.details && { details: doc.details }),
  };
}

/**
 * The administration of users and the audit log. Only admins get here: `ROUTE_ACCESS` marks every
 * `/admin` route as `admin`, checked by the guard before any handler runs.
 */
export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  const c = app.db.collections;

  /** Active (unexpired) sessions of each of `userIds`. */
  async function sessionCounts(userIds: ObjectId[]): Promise<Map<string, number>> {
    const rows = await c.sessions
      .aggregate<{ _id: ObjectId; count: number }>([
        { $match: { userId: { $in: userIds }, expiresAt: { $gt: new Date() } } },
        { $group: { _id: '$userId', count: { $sum: 1 } } },
      ])
      .toArray();
    return new Map(rows.map((row) => [row._id.toHexString(), row.count]));
  }

  async function loadUser(id: string): Promise<UserDoc> {
    const doc = await c.users.findOne({ _id: new ObjectId(id) });
    if (!doc) throw new ApiError(404, 'not_found', 'Ese usuario no existe');
    return doc;
  }

  /** Active admins other than `id`. */
  const otherActiveAdmins = (id: ObjectId) =>
    c.users.countDocuments({ _id: { $ne: id }, role: 'admin', status: { $ne: 'disabled' } });

  async function detail(doc: UserDoc) {
    const activeAdmin = isActiveAdmin(accountState(doc));
    const [activeSessions, creator, others] = await Promise.all([
      c.sessions.countDocuments({ userId: doc._id, expiresAt: { $gt: new Date() } }),
      doc.createdBy
        ? c.users.findOne({ _id: doc.createdBy }, { projection: { username: 1 } })
        : null,
      activeAdmin ? otherActiveAdmins(doc._id) : 1,
    ]);
    return toAdminDetail(doc, {
      activeSessions,
      lastActiveAdmin: activeAdmin && others === 0,
      createdBy: doc.createdBy && {
        id: doc.createdBy.toHexString(),
        ...(creator && { username: creator.username }),
      },
    });
  }

  /**
   * The checks above read the other admins before writing, so two admins demoting each other at
   * the same moment could both pass. After a write that removed an admin, this looks again: with no
   * active admin left, the caller undoes its write and answers `last_admin`.
   */
  const noActiveAdminLeft = async () =>
    (await c.users.countDocuments({ role: 'admin', status: { $ne: 'disabled' } })) === 0;

  /**
   * Puts back the fields an update wrote, as they were in `previous`, and nothing else, so an edit
   * made meanwhile by someone else survives. `expected` are values the update wrote that must still
   * be there; if another request changed them since, the undo does not touch the account.
   */
  async function revertFields(
    previous: UserDoc,
    fields: string[],
    expected: Partial<Pick<UserDoc, 'role' | 'status'>>,
  ): Promise<void> {
    const $set: Record<string, unknown> = {};
    const $unset: Record<string, ''> = {};
    for (const field of new Set(fields)) {
      const value = (previous as unknown as Record<string, unknown>)[field];
      if (value === undefined) $unset[field] = '';
      else $set[field] = value;
    }
    await c.users.updateOne(
      { _id: previous._id, ...expected },
      {
        ...(Object.keys($set).length > 0 && { $set }),
        ...(Object.keys($unset).length > 0 && { $unset }),
      },
    );
  }

  const isSelf = (request: FastifyRequest, doc: UserDoc) =>
    request.user!.id === doc._id.toHexString();

  app.get(
    '/admin/users',
    {
      schema: {
        querystring: AdminUsersQuerySchema,
        response: { 200: z.array(AdminUserSummarySchema) },
      },
    },
    async (request) => {
      const { role, status } = request.query;
      // A missing role is `user` and a missing status `active`, so those match by exclusion.
      const filter: Filter<UserDoc> = {
        ...(role === 'admin' && { role: 'admin' }),
        ...(role === 'user' && { role: { $ne: 'admin' } }),
        ...(status === 'disabled' && { status: 'disabled' }),
        ...(status === 'active' && { status: { $ne: 'disabled' } }),
      };
      const docs = await c.users
        .find(filter, { projection: SUMMARY_PROJECTION })
        .sort({ username: 1 })
        .toArray();
      const counts = await sessionCounts(docs.map((doc) => doc._id));
      const now = new Date();
      return docs.map((doc) => toAdminSummary(doc, counts.get(doc._id.toHexString()) ?? 0, now));
    },
  );

  /**
   * The pending «forgot password» requests of active accounts, newest first: the notice an admin
   * gets on entering the app. Only the accounts that asked are read.
   */
  app.get(
    '/admin/password-reset-requests',
    { schema: { response: { 200: z.array(PasswordResetRequestInfoSchema) } } },
    async () => {
      const docs = await c.users
        .find(
          { passwordResetRequestedAt: { $exists: true }, status: { $ne: 'disabled' } },
          { projection: { username: 1, displayName: 1, passwordResetRequestedAt: 1 } },
        )
        .sort({ passwordResetRequestedAt: -1 })
        .toArray();
      return docs.map((doc) => ({
        id: doc._id.toHexString(),
        username: doc.username,
        ...(doc.displayName !== undefined && { displayName: doc.displayName }),
        requestedAt: doc.passwordResetRequestedAt!.toISOString(),
      }));
    },
  );

  app.get(
    '/admin/users/:id',
    { schema: { params: IdParams, response: { 200: AdminUserDetailSchema } } },
    async (request) => detail(await loadUser(request.params.id)),
  );

  /**
   * Creates an account with data of its own: a fresh prefix, its collections opened right away
   * (indexes and default catalog). It gets in with an invitation link or with a temporary password
   * that must be changed at the first request.
   */
  app.post(
    '/admin/users',
    { schema: { body: AdminCreateUserSchema, response: { 201: AdminCreateUserResponseSchema } } },
    async (request, reply) => {
      const { username, access, role, ...contact } = request.body;
      const sections = effectiveSections(request.body);
      if (sectionsProblem(role, sections)) throw servicesRequired();
      if (access.mode === 'password') assertPasswordAcceptable(access.password, { username });

      // An invited account gets a random password nobody knows until the link sets one; hashing it
      // like any other keeps the login timing the same.
      const password =
        access.mode === 'password' ? access.password : randomBytes(32).toString('hex');
      const passwordHash = await hashPassword(password);
      const actorId = new ObjectId(request.user!.id);
      const now = new Date();

      let doc: UserDoc | undefined;
      // A clash of random prefixes is next to impossible, but the unique index makes it safe.
      for (let attempt = 1; !doc; attempt++) {
        const candidate: UserDoc = {
          _id: new ObjectId(),
          username,
          passwordHash,
          dataPrefix: newDataPrefix(),
          role,
          ...storedAccess(role, sections),
          ...(access.mode === 'password' && { mustChangePassword: true }),
          ...(contact.displayName !== undefined && { displayName: contact.displayName }),
          ...(contact.email !== undefined && { email: contact.email }),
          ...(contact.phone !== undefined && { phone: contact.phone }),
          ...(contact.address !== undefined && { address: contact.address }),
          ...(contact.notes && { notes: contact.notes }),
          createdAt: now,
          createdBy: actorId,
        };
        try {
          await c.users.insertOne(candidate);
          doc = candidate;
        } catch (error) {
          if (isDuplicateKey(error, 'username_ci_unique')) {
            throw new ApiError(409, 'username_taken', 'Ese nombre de usuario ya existe');
          }
          if (isDuplicateKey(error, 'dataPrefix_unique') && attempt < 5) continue;
          rethrowEmailTaken(error);
        }
      }

      await app.db.forUser(doc.dataPrefix);
      const target = auditParty(doc);
      const events: AuditEntry[] = [
        {
          action: 'user.create',
          target,
          details: { role, services: compactSections(sections), access: access.mode },
        },
      ];

      let invite: { url: string; expiresAt: string } | undefined;
      if (access.mode === 'invite') {
        const { token, expiresAt } = await createPasswordToken(c, doc._id, 'invite', actorId);
        invite = { url: linkUrl(request, token), expiresAt: expiresAt.toISOString() };
        events.push({ action: 'password.link_created', target, details: { purpose: 'invite' } });
      }
      const [user] = await Promise.all([detail(doc), recordAudits(c, events, request)]);
      return reply.status(201).send({ user, ...(invite && { invite }) });
    },
  );

  /** Contact data, the internal note, role, services and status, with the invariants of accounts. */
  app.patch(
    '/admin/users/:id',
    {
      schema: {
        params: IdParams,
        body: AdminUpdateUserSchema,
        response: { 200: AdminUserDetailSchema },
      },
    },
    async (request) => {
      const current = await loadUser(request.params.id);
      const { role, sections, status, ...contact } = request.body;
      const before = accountState(current);
      const after = { role: role ?? before.role, status: status ?? before.status };

      assertAccountChange(
        accountChangeProblem({
          self: isSelf(request, current),
          current: before,
          next: after,
          change: 'update',
          otherActiveAdmins: isActiveAdmin(before) ? await otherActiveAdmins(current._id) : 1,
        }),
      );
      const access = accessChange(current, {
        ...(role !== undefined && { role }),
        ...(sections !== undefined && { sections }),
      });

      const now = new Date();
      const { update, changed } = fieldChanges(current, contact, now);
      const $set: Partial<UserDoc> = {
        ...(update.$set as Partial<UserDoc>),
        ...access.update.$set,
      };
      const $unset: Record<string, ''> = {
        ...(update.$unset as Record<string, ''>),
        ...access.update.$unset,
      };
      const { role: roleChanged, sections: sectionsChanged } = access.changed;
      const statusChanged = status !== undefined && status !== before.status;
      if (roleChanged) $set.role = access.role;
      if (statusChanged) {
        if (status === 'disabled') $set.status = 'disabled';
        else $unset.status = '';
      }
      if (!roleChanged && !sectionsChanged && !statusChanged && changed.length === 0) {
        return detail(current);
      }
      $set.updatedAt = now;

      const doc = await c.users
        .findOneAndUpdate(
          { _id: current._id },
          { $set, ...(Object.keys($unset).length > 0 && { $unset }) },
          { returnDocument: 'after' },
        )
        .catch(rethrowEmailTaken);
      if (!doc) throw new ApiError(404, 'not_found', 'Ese usuario no existe');
      if (isActiveAdmin(before) && !isActiveAdmin(after) && (await noActiveAdminLeft())) {
        await revertFields(current, [...Object.keys($set), ...Object.keys($unset)], {
          ...(roleChanged && { role }),
          ...(statusChanged && status === 'disabled' && { status: 'disabled' as const }),
        });
        assertAccountChange('last_admin');
      }

      if (statusChanged && status === 'disabled') {
        // A disabled account is out at once: its sessions go with it.
        await c.sessions.deleteMany({ userId: doc._id });
      }
      const target = auditParty(doc);
      const events: AuditEntry[] = [];
      if (changed.length > 0) {
        events.push({ action: 'user.update', target, details: { fields: changed } });
      }
      if (roleChanged) {
        events.push({
          action: 'user.role',
          target,
          details: { from: before.role, to: after.role },
        });
      }
      if (sectionsChanged) {
        events.push({
          action: 'user.services',
          target,
          details: { services: compactSections(access.sections) },
        });
      }
      if (statusChanged) {
        events.push({ action: status === 'disabled' ? 'user.disable' : 'user.enable', target });
      }
      const [user] = await Promise.all([detail(doc), recordAudits(c, events, request)]);
      return user;
    },
  );

  /**
   * Deletes an account and its data. Only accounts with a prefix: the first one's data are the
   * unprefixed collections, which cannot be told apart from what is shared.
   */
  app.delete(
    '/admin/users/:id',
    { schema: { params: IdParams, body: AdminDeleteUserSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      const doc = await loadUser(request.params.id);
      if (request.body.confirmUsername !== doc.username) {
        throw new ApiError(400, 'confirm_mismatch', 'El nombre de usuario no coincide');
      }
      assertAccountChange(
        accountChangeProblem({
          self: isSelf(request, doc),
          current: accountState(doc),
          next: accountState(doc),
          change: 'delete',
          otherActiveAdmins: isActiveAdmin(accountState(doc))
            ? await otherActiveAdmins(doc._id)
            : 1,
        }),
      );
      if (doc.dataPrefix === undefined) {
        throw new ApiError(
          409,
          'cannot_delete_primary',
          'La cuenta principal no se puede eliminar: sus datos son los de la instalación',
        );
      }

      if (isActiveAdmin(accountState(doc))) {
        // Disabled first, so the check below sees it gone without the account being gone: undoing
        // then only touches the status, never a concurrent edit of the rest.
        await c.users.updateOne({ _id: doc._id }, { $set: { status: 'disabled' } });
        if (await noActiveAdminLeft()) {
          await c.users.updateOne({ _id: doc._id, status: 'disabled' }, { $unset: { status: '' } });
          assertAccountChange('last_admin');
        }
      }
      await Promise.all([
        c.users.deleteOne({ _id: doc._id }),
        c.sessions.deleteMany({ userId: doc._id }),
        c.passwordTokens.deleteMany({ userId: doc._id }),
        c.demoLinks.deleteMany({ userId: doc._id }),
        c.bookingPages.deleteMany({ userId: doc._id }),
      ]);
      const dropped = await dropUserData(app.db.db, doc.dataPrefix);
      app.db.forgetUser(doc.dataPrefix);
      await recordAudit(
        c,
        {
          action: 'user.delete',
          target: auditParty(doc),
          details: { collections: dropped.length },
        },
        request,
      );
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/admin/users/:id/unlock',
    { schema: { params: IdParams, response: { 200: AdminUserDetailSchema } } },
    async (request) => {
      const current = await loadUser(request.params.id);
      const doc = await c.users.findOneAndUpdate(
        { _id: current._id },
        { $unset: { lockedUntil: '', failedLogins: '' } },
        { returnDocument: 'after' },
      );
      if (!doc) throw new ApiError(404, 'not_found', 'Ese usuario no existe');
      await recordAudit(c, { action: 'user.unlock', target: auditParty(doc) }, request);
      return detail(doc);
    },
  );

  /**
   * A link for the user to choose a new password; the earlier unused links stop working. It
   * resolves a pending request from the login (the admin is about to send the link), so the answer
   * carries the account as it is now.
   */
  app.post(
    '/admin/users/:id/reset-link',
    { schema: { params: IdParams, response: { 200: AdminResetLinkResponseSchema } } },
    async (request) => {
      const doc = await loadUser(request.params.id);
      const { token, expiresAt } = await createPasswordToken(
        c,
        doc._id,
        'reset',
        new ObjectId(request.user!.id),
      );
      const [user] = await Promise.all([
        loadUser(request.params.id).then(detail),
        recordAudit(
          c,
          {
            action: 'password.link_created',
            target: auditParty(doc),
            details: { purpose: 'reset' },
          },
          request,
        ),
      ]);
      return { url: linkUrl(request, token), expiresAt: expiresAt.toISOString(), user };
    },
  );

  /**
   * A link that opens a demo account without a password, to give to somebody. It waits a week to be
   * opened and lets them in for 20 minutes (see `openDemoLink`). Closing the sessions of the account
   * voids its links too.
   */
  app.post(
    '/admin/users/:id/demo-link',
    { schema: { params: IdParams, response: { 200: PasswordLinkSchema } } },
    async (request) => {
      const doc = await loadUser(request.params.id);
      if (!opensWithLink(doc)) {
        throw new ApiError(
          409,
          'not_demo',
          'Solo se puede entrar con un enlace en una cuenta de demostración activa',
        );
      }
      const createdBy = new ObjectId(request.user!.id);
      const { token, expiresAt } = await createDemoLink(c, doc._id, createdBy);
      await recordAudit(c, { action: 'demo.link_created', target: auditParty(doc) }, request);
      return {
        url: linkUrl(request, token, DEMO_LINK_PATH),
        expiresAt: expiresAt.toISOString(),
      };
    },
  );

  /**
   * A temporary password: every session closes and the user must change it at the next login. The
   * answer is the account as it is now.
   */
  app.post(
    '/admin/users/:id/password',
    {
      schema: {
        params: IdParams,
        body: AdminSetPasswordSchema,
        response: { 200: AdminUserDetailSchema },
      },
    },
    async (request) => {
      const doc = await loadUser(request.params.id);
      assertPasswordAcceptable(request.body.password, { username: doc.username });
      await storePassword(c, doc._id, request.body.password, {
        mustChangePassword: true,
        closeSessions: 'all',
      });
      const [user] = await Promise.all([
        loadUser(request.params.id).then(detail),
        recordAudit(c, { action: 'password.set_by_admin', target: auditParty(doc) }, request),
      ]);
      return user;
    },
  );

  app.post(
    '/admin/users/:id/sessions/revoke',
    { schema: { params: IdParams, response: { 200: AdminSessionsClosedSchema } } },
    async (request) => {
      const doc = await loadUser(request.params.id);
      // The links first: one opened in between would leave a session behind.
      await c.demoLinks.deleteMany({ userId: doc._id });
      const { deletedCount } = await c.sessions.deleteMany({ userId: doc._id });
      const [user] = await Promise.all([
        detail(doc),
        recordAudit(
          c,
          {
            action: 'session.revoke',
            target: auditParty(doc),
            details: { sessions: deletedCount },
          },
          request,
        ),
      ]);
      return { closed: deletedCount, user };
    },
  );

  /**
   * Starts viewing the app as the user: from the next request this session answers as them (their
   * data, their services) until it is ended or `IMPERSONATION_MINUTES` pass. Read-only unless
   * `allowWrites`. Never oneself, another admin or a disabled account. The answer is the user as
   * the app will see them.
   */
  app.post(
    '/admin/users/:id/impersonate',
    {
      schema: {
        params: IdParams,
        body: StartImpersonationSchema,
        response: { 200: UserSchema },
      },
    },
    async (request) => {
      const doc = await loadUser(request.params.id);
      const problem = impersonationProblem({
        self: isSelf(request, doc),
        target: accountState(doc),
      });
      if (problem) {
        throw new ApiError(409, `cannot_impersonate_${problem}`, IMPERSONATION_REFUSALS[problem]);
      }
      const { allowWrites } = request.body;
      const stored = await startImpersonation(c, request.user!.sessionId, doc._id, allowWrites);
      await recordAudit(
        c,
        {
          action: 'impersonation.start',
          target: auditParty(doc),
          details: { allowWrites, minutes: IMPERSONATION_MINUTES },
        },
        request,
      );
      return viewedUser({ admin: request.userDoc!, target: doc, ...stored });
    },
  );

  /** The audit log, newest first, a page at a time (`nextCursor` asks for the next one). */
  app.get(
    '/admin/audit',
    { schema: { querystring: AuditQuerySchema, response: { 200: AuditPageSchema } } },
    async (request) => {
      const { userId, action, from, to, limit, before } = request.query;
      const and: Filter<AuditEventDoc>[] = [];
      if (userId) {
        const id = new ObjectId(userId);
        and.push({ $or: [{ actorId: id }, { targetId: id }] });
      }
      if (action) and.push({ action });
      const range = dayRange(from, to);
      if (range) and.push({ at: range });
      if (before) and.push({ _id: { $lt: decodeCursor(before) } });
      const docs = await c.auditEvents
        .find(and.length > 0 ? { $and: and } : {})
        .sort({ _id: -1 })
        .limit(limit + 1)
        .toArray();
      const page = docs.slice(0, limit);
      const last = page.at(-1);
      return {
        events: page.map(toAuditEvent),
        ...(docs.length > limit && last && { nextCursor: last._id.toHexString() }),
      };
    },
  );
};
