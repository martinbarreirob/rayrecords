import {
  AUDIT_ACTION_LABELS,
  expandSections,
  isSectionId,
  isServiceId,
  sectionsSummary,
  type AuditAction,
  type AuditEvent,
} from '@rayrecords/shared';
import { formatDateTime } from '../../core/format';

/*
 * How the audit log reads on screen: the action in words, who did it to whom and the extra facts.
 * Pure functions, no Angular.
 */

export function actionLabel(action: AuditAction): string {
  return AUDIT_ACTION_LABELS[action] ?? action;
}

/** Field names of `user.update` details in Spanish. */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  displayName: 'nombre visible',
  email: 'correo',
  phone: 'teléfono',
  address: 'dirección',
  notes: 'notas internas',
  role: 'rol',
  services: 'servicios',
  status: 'estado',
};

/** Why a sign-in failed. */
const REASON_LABELS: Readonly<Record<string, string>> = {
  unknown_user: 'usuario desconocido',
  bad_password: 'contraseña incorrecta',
  bad_current_password: 'contraseña actual incorrecta al cambiarla',
  locked: 'cuenta bloqueada',
  disabled: 'cuenta desactivada',
  // How a view of the app as another user ended.
  stopped: 'terminada a mano',
  expired: 'se acabó el tiempo',
  invalid: 'la cuenta cambió',
};

/** What a change made while viewing the app as another user did, by HTTP method. */
const METHOD_LABELS: Readonly<Record<string, string>> = {
  POST: 'crear',
  PUT: 'guardar',
  PATCH: 'modificar',
  DELETE: 'borrar',
};

function valueText(key: string, value: string): string {
  if (key === 'role' || key === 'from' || key === 'to') {
    return value === 'admin' ? 'administrador' : 'usuario';
  }
  if (key === 'access') return value === 'invite' ? 'enlace de invitación' : 'contraseña temporal';
  if (key === 'source') return value === 'login' ? 'inicio de sesión' : 'cambio de contraseña';
  if (key === 'until') return formatDateTime(value);
  if (key === 'status') return value === 'disabled' ? 'desactivado' : 'activo';
  if (key === 'purpose') return value === 'invite' ? 'invitación' : 'restablecimiento';
  if (key === 'reason') return REASON_LABELS[value] ?? value;
  if (key === 'method') return METHOD_LABELS[value] ?? value;
  if (key === 'allowWrites') return value === 'true' ? 'sí' : 'no';
  if (key === 'route' || key === 'httpStatus' || key === 'minutes') return value;
  return FIELD_LABELS[value] ?? value;
}

/** Services and sections in words; an id the app no longer knows shows as it was written. */
function servicesText(ids: readonly string[]): string {
  const unknown = ids.filter((id) => !isServiceId(id) && !isSectionId(id));
  return [...sectionsSummary(expandSections(ids)), ...unknown].join(', ') || 'ninguno';
}

/** Names of the detail keys. */
const DETAIL_LABELS: Readonly<Record<string, string>> = {
  fields: 'Campos',
  reason: 'Motivo',
  role: 'Rol',
  from: 'Antes',
  to: 'Ahora',
  services: 'Servicios',
  purpose: 'Tipo',
  sessions: 'Sesiones cerradas',
  access: 'Acceso',
  collections: 'Colecciones borradas',
  until: 'Hasta',
  source: 'Al',
  allowWrites: 'Cambios permitidos',
  minutes: 'Minutos',
  method: 'Operación',
  route: 'Ruta',
  httpStatus: 'Respuesta',
};

/** The extra facts of an event as short "Name: value" lines, in Spanish where known. */
export function detailLines(event: AuditEvent): string[] {
  if (!event.details) return [];
  return Object.entries(event.details).map(([key, raw]) => {
    const values = Array.isArray(raw) ? raw.map(String) : [String(raw)];
    const text =
      key === 'services'
        ? servicesText(values)
        : values.map((value) => valueText(key, value)).join(', ');
    return `${DETAIL_LABELS[key] ?? key}: ${text}`;
  });
}

/** Who did it: the actor's username, or «—» (a failed sign-in of an unknown user has none). */
export function actorLabel(event: AuditEvent): string {
  return event.actorUsername ?? (event.actorId ? 'Usuario eliminado' : '—');
}

/** To whom: the target's username when it is someone other than the actor. */
export function targetLabel(event: AuditEvent): string {
  if (!event.targetId && !event.targetUsername) return '';
  if (event.targetId && event.targetId === event.actorId) return '';
  return event.targetUsername ?? 'Usuario eliminado';
}

/** The tone of an action's badge: failures and locks stand out, removals warn. */
export function actionTone(action: AuditAction): 'danger' | 'warning' | 'success' | 'neutral' {
  if (action === 'login.failed' || action === 'login.locked') return 'danger';
  if (action === 'user.delete' || action === 'user.disable') return 'warning';
  if (action === 'impersonation.write') return 'warning';
  if (action === 'user.create' || action === 'login.success') return 'success';
  return 'neutral';
}
