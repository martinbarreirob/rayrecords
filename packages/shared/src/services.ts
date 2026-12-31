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
    'appointments.dashboard': 'Dashboard',
    'appointments.agenda': 'Agenda',
    'appointments.clients': 'Clientes',
    'appointments.staff': 'Personal',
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

/**
 * Any of them opens the dashboard, which is one for the whole business: each brings the figures and
 * the widgets of its own service.
 */
export const DASHBOARD_SECTIONS = [
  'management.dashboard',
  'appointments.dashboard',
] as const satisfies readonly SectionId[];

/**
 * Any of them opens the exports, one screen too: those of the blocks in `data-export.ts`, written
 * here so that the bar of the web asks who sees it without carrying the whole catalogue.
 */
export const EXPORT_SECTIONS = [
  'management.exports',
  'appointments.exports',
] as const satisfies readonly SectionId[];

/**
 * The section that makes the appointments those of a team: with it each person has their own hours
 * and column, and without it the agenda is of one person.
 */
export const TEAM_SECTION: SectionId = 'appointments.staff';

/**
 * Sections that change how their service works, with what a summary says of them. They are never part
 * of «the whole service»: an account has one only when it is granted by its name.
 */
const EXTRA_SECTIONS: Partial<Record<SectionId, string>> = { [TEAM_SECTION]: 'con equipo' };

export const isExtraSection = (section: SectionId): boolean => section in EXTRA_SECTIONS;

/** «(con equipo)»: what the extra ones among `sections` add to a summary, with its space before. */
export function extrasNote(sections: readonly SectionId[]): string {
  const notes = sections.flatMap((section) => EXTRA_SECTIONS[section] ?? []);
  return notes.length > 0 ? ` (${notes.join(', ')})` : '';
}

/** The sections a service is whole with: all of them but the extra ones. */
export function baseSectionsOf(service: ServiceId): SectionId[] {
  return sectionsOf(service).filter((section) => !isExtraSection(section));
}

/** Everything an account has when nothing says less. */
export const BASE_SECTIONS: readonly SectionId[] = SERVICE_IDS.flatMap(baseSectionsOf);

/** Whether `sections` have every section but the extra ones. */
export function hasEverything(sections: readonly SectionId[]): boolean {
  return BASE_SECTIONS.every((section) => sections.includes(section));
}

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
 * a service all of its own but the extra ones. Anything unknown is dropped.
 */
export function expandSections(ids: readonly string[]): SectionId[] {
  return SERVICE_IDS.flatMap((service) =>
    sectionsOf(service).filter(
      (section) => ids.includes(section) || (ids.includes(service) && !isExtraSection(section)),
    ),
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
    if (!baseSectionsOf(service).every((id) => chosen.includes(id))) return chosen;
    return [service, ...chosen.filter(isExtraSection)];
  });
}

/** `sections` in words, one text per service: «Personal», «Gestión (Ventas, Caja)». */
export function sectionsSummary(sections: readonly SectionId[]): string[] {
  return servicesOf(sections).map((service) => {
    const chosen = sectionsOf(service).filter((id) => sections.includes(id));
    if (baseSectionsOf(service).every((id) => chosen.includes(id))) {
      return `${SERVICE_LABELS[service]}${extrasNote(chosen)}`;
    }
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
 * `user` has the whole of its services, and everything when it has no services either. An admin
 * without a list has everything: the services stored in one were never applied to admins, so what an
 * old account happens to carry must not take anything away from it.
 */
export function effectiveSections(account: StoredAccess): SectionId[] {
  if (account.sections !== undefined) return expandSections(account.sections);
  if (account.role === 'admin' || account.services === undefined) return [...BASE_SECTIONS];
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
