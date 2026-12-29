/**
 * What the audit log records, with no dependencies: the activity screen lists and filters these,
 * so they live apart from the Zod schemas (the package is `sideEffects: false`).
 */

export const AUDIT_ACTIONS = [
  'login.success',
  'login.failed',
  'login.locked',
  'logout',
  'user.create',
  'user.update',
  'user.role',
  'user.services',
  'user.disable',
  'user.enable',
  'user.delete',
  'user.unlock',
  'password.change',
  'password.set_by_admin',
  'password.link_created',
  'password.link_used',
  'password.reset_requested',
  'session.revoke',
  'impersonation.start',
  'impersonation.end',
  'impersonation.write',
  'demo.link_created',
  'demo.link_opened',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** Spanish labels for the activity screen. */
export const AUDIT_ACTION_LABELS: Readonly<Record<AuditAction, string>> = {
  'login.success': 'Inicio de sesión',
  'login.failed': 'Inicio de sesión fallido',
  'login.locked': 'Cuenta bloqueada por intentos fallidos',
  logout: 'Cierre de sesión',
  'user.create': 'Usuario creado',
  'user.update': 'Datos modificados',
  'user.role': 'Rol cambiado',
  'user.services': 'Servicios cambiados',
  'user.disable': 'Cuenta desactivada',
  'user.enable': 'Cuenta activada',
  'user.delete': 'Usuario eliminado',
  'user.unlock': 'Cuenta desbloqueada',
  'password.change': 'Contraseña cambiada',
  'password.set_by_admin': 'Contraseña temporal asignada',
  'password.link_created': 'Enlace de contraseña creado',
  'password.link_used': 'Enlace de contraseña usado',
  'password.reset_requested': 'Restablecimiento solicitado',
  'session.revoke': 'Sesiones cerradas',
  'impersonation.start': 'Vista como usuario iniciada',
  'impersonation.end': 'Vista como usuario terminada',
  'impersonation.write': 'Cambio durante la vista como usuario',
  'demo.link_created': 'Enlace de demostración creado',
  'demo.link_opened': 'Enlace de demostración abierto',
};

/** Page size of `GET /admin/audit` when none is asked for, and the most it gives at once. */
export const AUDIT_PAGE_SIZE = 50;
export const AUDIT_MAX_PAGE_SIZE = 200;
