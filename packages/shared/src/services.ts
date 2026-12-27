/**
 * The services an account may use, with no dependencies: the web app filters its navigation with
 * them, so they live apart from the Zod schemas (the package is `sideEffects: false`).
 */

export const SERVICE_IDS = ['personal', 'management', 'restaurant', 'appointments'] as const;
export type ServiceId = (typeof SERVICE_IDS)[number];

/** Spanish labels, as the navigation and the administration screens show them. */
export const SERVICE_LABELS: Readonly<Record<ServiceId, string>> = {
  personal: 'Personal',
  management: 'Gestión',
  restaurant: 'Restauración',
  appointments: 'Citas',
};

/** One line per service, for the administration screens that let an admin choose them. */
export const SERVICE_DESCRIPTIONS: Readonly<Record<ServiceId, string>> = {
  personal: 'Notas, listas, calendario y gastos',
  management: 'Ventas, caja, stock, tickets y compras',
  restaurant: 'Planos, reservas y servicio de sala',
  appointments: 'Agenda, servicios y reservas online',
};

/** What a user created from the administration area starts with; the admin can change it. */
export const DEFAULT_NEW_USER_SERVICES: readonly ServiceId[] = ['personal'];

export function isServiceId(value: unknown): value is ServiceId {
  return typeof value === 'string' && (SERVICE_IDS as readonly string[]).includes(value);
}

/** A list as it is stored: the known ids only, in canonical order, without repeats. */
export function normalizeServices(services: readonly string[]): ServiceId[] {
  return SERVICE_IDS.filter((id) => services.includes(id));
}

/**
 * The services an account really has. Admins have every one, whatever is stored. A missing list
 * also means every one: accounts made before services existed (the owner, `demo`) keep it all.
 * Otherwise the stored list, normalized (see `normalizeServices`).
 */
export function effectiveServices(
  role: 'admin' | 'user' | undefined,
  services: readonly string[] | undefined,
): ServiceId[] {
  if (role === 'admin' || services === undefined) return [...SERVICE_IDS];
  return normalizeServices(services);
}

/**
 * Why an account with `role` cannot have `services` (`undefined` = no list, every service), or
 * `null` when it can: a `user` needs at least one known service. An admin has them all anyway.
 */
export function servicesProblem(
  role: 'admin' | 'user' | undefined,
  services: readonly string[] | undefined,
): 'services_required' | null {
  if (role === 'admin' || services === undefined) return null;
  return normalizeServices(services).length === 0 ? 'services_required' : null;
}
