import { SESSION_VIEW_HEADER, sessionView, type User } from '@rayrecords/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { UserDoc } from '../../db/documents';
import { ApiError } from '../../http/errors';
import { isOriginAllowed } from '../../http/origin';
import { runWithData } from '../../db/scope';
import { auditParty, recordAudit } from '../audit/audit';
import { READ_METHODS, assertAccess, assertDemoAllows } from './access';
import {
  assertImpersonationAllows,
  endImpersonation,
  impersonationEnded,
  resolveImpersonation,
  viewedUser,
  type ActiveImpersonation,
} from './impersonation';
import { opensWithLink } from './demo-links';
import { SESSION_COOKIE, resolveSession } from './sessions';
import { toUser } from './users';

export interface SessionUser extends User {
  sessionId: string;
  /** Prefix of this user's data collections (see `UserDoc.dataPrefix`). */
  dataPrefix?: string;
}

/**
 * The signed-in user's document as the guard read it, without the password hash and the heavy
 * fields no account route needs (the business with its logo, the screen layouts).
 */
export type SessionUserDoc = Omit<
  UserDoc,
  'passwordHash' | 'business' | 'listsLayout' | 'dashboardLayout'
>;

const SESSION_USER_PROJECTION = {
  passwordHash: 0,
  business: 0,
  listsLayout: 0,
  dashboardLayout: 0,
} as const;

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
    /** The document `user` was built from, read at the start of this request. */
    userDoc: SessionUserDoc | null;
  }
  interface FastifyContextConfig {
    /** Route reachable without a session (`health`, `login` and the one-time password links). */
    public?: boolean;
  }
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  expiresAt: Date,
  secure: boolean,
): void {
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    // `Secure` only when the request came over HTTPS (directly or via `X-Forwarded-Proto`): on plain
    // HTTP in development the browser would drop the cookie.
    secure,
    sameSite: 'strict',
    expires: expiresAt,
  });
}

/**
 * Registered directly on the `/api` scope (not as an encapsulated plugin) so its hooks reach every
 * route. It checks the origin first, then requires a session unless the route is marked
 * `config: { public: true }`.
 */
export function registerAuthGuard(
  api: FastifyInstance,
  options: { allowedOrigins: readonly string[] },
): void {
  api.decorateRequest('user', null);
  api.decorateRequest('userDoc', null);
  api.decorateRequest('impersonation', null);

  api.addHook('onRequest', async (request) => {
    if (
      !isOriginAllowed(request.method, request.headers.origin, request.host, options.allowedOrigins)
    ) {
      throw new ApiError(403, 'forbidden_origin', 'Origen no permitido');
    }
  });

  api.addHook('onRequest', async (request, reply) => {
    if (request.routeOptions.config.public) return;

    const c = api.db.collections;
    const token = request.cookies[SESSION_COOKIE];
    const resolved = token ? await resolveSession(c, token) : null;
    const stored = resolved?.session.impersonation;
    // The admin and the user they view are read together.
    const [own, viewed] = resolved
      ? await Promise.all([
          c.users.findOne(
            { _id: resolved.session.userId },
            { projection: SESSION_USER_PROJECTION },
          ),
          stored
            ? c.users.findOne({ _id: stored.userId }, { projection: SESSION_USER_PROJECTION })
            : null,
        ])
      : [null, null];
    // Disabling an account closes its sessions; checking the status too covers a session that
    // raced with it.
    // A session of a demo link is only for a demo account.
    const guest = resolved?.session.guest ? resolved.session : null;
    if (
      !resolved ||
      !own ||
      !token ||
      own.status === 'disabled' ||
      (guest && !opensWithLink(own))
    ) {
      throw new ApiError(401, 'unauthorized', 'Sesión no válida o caducada');
    }

    // An admin viewing the app as another user: the request runs as that user. If it no longer
    // holds (expired, or the admin or the target changed), it ends here and the session is the
    // admin's again; a request meant for the target is refused rather than run on the admin's data.
    let impersonation: ActiveImpersonation | null = null;
    if (stored) {
      const outcome = resolveImpersonation(stored, own, viewed);
      if (outcome.state === 'active') {
        impersonation = { admin: own, target: outcome.target, ...stored };
      } else {
        if (await endImpersonation(c, resolved.session._id)) {
          await recordAudit(
            c,
            {
              action: 'impersonation.end',
              actor: auditParty(own),
              ...(outcome.target && { target: auditParty(outcome.target) }),
              details: { reason: outcome.reason },
            },
            request,
          );
        }
        if (!request.routeOptions.config.allowedWhileImpersonating) {
          // The session is the admin's again: the page still showing the user's app sees it.
          reply.header(SESSION_VIEW_HEADER, sessionView(toUser(own)));
          throw impersonationEnded();
        }
      }
    }

    const user = impersonation ? impersonation.target : own;
    request.userDoc = user;
    request.impersonation = impersonation;
    request.user = {
      // A pending password change is the user's to make, not the admin's: it does not lock the view.
      ...(impersonation ? viewedUser(impersonation) : toUser(user)),
      sessionId: resolved.session._id,
      ...(user.dataPrefix !== undefined && { dataPrefix: user.dataPrefix }),
      ...(guest && { demoEndsAt: guest.expiresAt.toISOString() }),
    };
    // Whose app this answer belongs to, so a page showing another one opens again (see the header).
    reply.header(SESSION_VIEW_HEADER, sessionView(request.user));
    // Sliding renewal: when the session was extended, the cookie must reflect it.
    if (resolved.renewedUntil) {
      setSessionCookie(reply, token, resolved.renewedUntil, request.protocol === 'https');
    }
  });

  // What the user may reach. The user is loaded on every request, so a change of role, services or
  // password state applies at once. Routes that are not found have no `access` and go on to 404.
  api.addHook('onRequest', async (request) => {
    const user = request.user;
    if (!user) return;
    const config = request.routeOptions.config;
    if (user.mustChangePassword && !config.allowedWhilePasswordChangeRequired) {
      throw new ApiError(
        403,
        'password_change_required',
        'Tienes que cambiar la contraseña antes de seguir',
      );
    }
    if (request.impersonation && !config.allowedWhileImpersonating) {
      assertImpersonationAllows(
        request.method,
        request.routeOptions.url ?? request.url,
        request.impersonation,
      );
    }
    if (request.userDoc!.demo) {
      assertDemoAllows(request.method, request.routeOptions.url ?? request.url);
    }
    if (config.access !== undefined) assertAccess(user, config.access);
  });

  // Every change made while viewing the app as another user is written to the audit log, with the
  // admin as the actor, once it has succeeded. Before the answer leaves, so a change is never
  // reported done without its entry.
  api.addHook('onSend', async (request, reply, payload) => {
    const active = request.impersonation;
    if (!active || READ_METHODS.has(request.method) || reply.statusCode >= 400) return payload;
    if (request.routeOptions.config.allowedWhileImpersonating) return payload;
    await recordAudit(
      api.db.collections,
      {
        // The actor is the admin (see `recordAudit`).
        action: 'impersonation.write',
        target: auditParty(active.target),
        details: {
          method: request.method,
          route: request.routeOptions.url ?? request.url,
          httpStatus: reply.statusCode,
        },
      },
      request,
    );
    return payload;
  });

  // Everything after this point works on the data of the user who made the request, and only on it:
  // the rest of the request runs inside that user's scope (see `db/scope.ts`).
  api.addHook('onRequest', (request, _reply, done) => {
    if (!request.user) return done();
    api.db
      .forUser(request.user.dataPrefix)
      .then((collections) => runWithData(collections, done), done);
  });
}
