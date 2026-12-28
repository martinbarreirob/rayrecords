/**
 * What an account may use, with no dependencies: the web app filters its navigation with it, so it
 * lives apart from the Zod schemas (the package is `sideEffects: false`).
 *
 * The app is split into services (the areas of the side bar), each with its sections (its screens).
 * Access is granted by section; an account has a service when it has at least one of its sections.
 */

/** The closed catalogue. A section is `<service>.<name>`; adding one is one line here. */
const CATALOGUE = {
  personal: {
    'personal.notes': 'Notas',
    'personal.lists': 'Listas',
    'personal.calendar': 'Calendario',
    'personal.expenses': 'Gastos',
  },
  management: {
    'management.dashboard': 'Dashboard',
    'management.stock': 'Stock',
    'management.sales': 'Ventas',
    'management.tickets': 'Tickets',
    'management.cash': 'Caja',
    'management.purchases': 'Compras',
    'management.suppliers': 'Proveedores',
    'management.exports': 'Exportación',
  },
  restaurant: {
    'restaurant.reservations': 'Reservas',
    'restaurant.service': 'Servicio',
    'restaurant.plan': 'Plano',
    'restaurant.settings': 'Ajustes',
  },
  appointments: {
    'appointments.agenda': 'Agenda',
    'appointments.clients': 'Clientes',
    'appointments.services': 'Servicios',
    'appointments.page': 'Página pública',
    'appointments.exports': 'Exportación',
  },
} as const;

export const SERVICE_IDS = ['personal', 'management', 'restaurant', 'appointments'] as const;
export type ServiceId = (typeof SERVICE_IDS)[number];

export type SectionId = {
  [S in ServiceId]: keyof (typeof CATALOGUE)[S];
}[ServiceId];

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

/** The sections of a service, in the order of the side bar. */
export function sectionsOf(service: ServiceId): SectionId[] {
  return Object.keys(CATALOGUE[service]) as SectionId[];
}

/** Every section, in canonical order. */
export const SECTION_IDS: readonly SectionId[] = SERVICE_IDS.flatMap(sectionsOf);

export const SECTION_LABELS = Object.fromEntries(
  SERVICE_IDS.flatMap((service) => Object.entries(CATALOGUE[service])),
) as Readonly<Record<SectionId, string>>;

/** What a user created from the administration area starts with; the admin can change it. */
export const DEFAULT_NEW_USER_SECTIONS: readonly SectionId[] = sectionsOf('personal');

export function isServiceId(value: unknown): value is ServiceId {
  return typeof value === 'string' && (SERVICE_IDS as readonly string[]).includes(value);
}

export function isSectionId(value: unknown): value is SectionId {
  return typeof value === 'string' && (SECTION_IDS as readonly string[]).includes(value);
}

/**
 * The sections that `ids` name, in canonical order and without repeats: a section names itself and
 * a service all of its own. Anything unknown is dropped.
 */
export function expandSections(ids: readonly string[]): SectionId[] {
  return SERVICE_IDS.flatMap((service) =>
    sectionsOf(service).filter((section) => ids.includes(service) || ids.includes(section)),
  );
}

/** The services with at least one of `sections`. */
export function servicesOf(sections: readonly SectionId[]): ServiceId[] {
  return SERVICE_IDS.filter((service) => sectionsOf(service).some((id) => sections.includes(id)));
}

/** The shortest way to write `sections`: the service for a whole one (`expandSections` undoes it). */
export function compactSections(sections: readonly SectionId[]): (ServiceId | SectionId)[] {
  return SERVICE_IDS.flatMap((service) => {
    const chosen = sectionsOf(service).filter((id) => sections.includes(id));
    return chosen.length === sectionsOf(service).length ? [service] : chosen;
  });
}

/** `sections` in words, one text per service: «Personal», «Gestión (Ventas, Caja)». */
export function sectionsSummary(sections: readonly SectionId[]): string[] {
  return servicesOf(sections).map((service) => {
    const chosen = sectionsOf(service).filter((id) => sections.includes(id));
    if (chosen.length === sectionsOf(service).length) return SERVICE_LABELS[service];
    return `${SERVICE_LABELS[service]} (${chosen.map((id) => SECTION_LABELS[id]).join(', ')})`;
  });
}

/** What an account stores about its access. */
export interface StoredAccess {
  role?: 'admin' | 'user' | undefined;
  /** The sections granted. Missing: see `effectiveSections`. */
  sections?: readonly string[] | undefined;
  /**
   * The services, by themselves in accounts older than the sections; with `sections`, only kept in
   * step with them (for an earlier version of the app).
   */
  services?: readonly string[] | undefined;
}

/**
 * The sections an account really has. Its list, when it has one, also for an admin. Without it, a
 * `user` has every section of its services, and everything when it has no services either. An admin
 * without a list has everything: the services stored in one were never applied to admins, so what an
 * old account happens to carry must not take anything away from it.
 */
export function effectiveSections(account: StoredAccess): SectionId[] {
  if (account.sections !== undefined) return expandSections(account.sections);
  if (account.role === 'admin' || account.services === undefined) return [...SECTION_IDS];
  return expandSections(account.services.filter(isServiceId));
}

/**
 * Why an account with `role` cannot have just `sections`, or `null` when it can: a `user` needs at
 * least one. An admin needs none, since the administration comes with the role.
 */
export function sectionsProblem(
  role: 'admin' | 'user' | undefined,
  sections: readonly SectionId[],
): 'services_required' | null {
  return role !== 'admin' && sections.length === 0 ? 'services_required' : null;
}
