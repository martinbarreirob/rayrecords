import type { ServiceId, User } from '@rayrecords/shared';

/**
 * The app has five areas: the personal one (notes, lists, calendar, expenses; the personal
 * service), the management one (dashboard, stock, sales, tickets...; the management service), the
 * restaurant (reservations, the service, the floor plan; the restaurant service), the appointments
 * (the agenda and its public page; the appointments service) and the administration (users and
 * activity, admins only).
 * The top bar shows the areas the user may use and the second bar the sections of the current one.
 * Pure data and functions, with no Angular and no Zod, so the shell can use them without cost.
 */

export type AreaId = 'personal' | 'gestion' | 'restauracion' | 'citas' | 'admin';

/** What opens a section: one of the user's services, or being an admin. */
export type SectionAccess = ServiceId | 'admin';

export interface Section {
  readonly label: string;
  readonly url: string;
}

/** The parts of a user the navigation looks at. */
export type NavUser = Pick<User, 'role' | 'services'>;

export interface Area {
  readonly id: AreaId;
  readonly label: string;
  /** Shorter tab text for a phone, where four areas must fit next to the search and the avatar. */
  readonly shortLabel?: string;
  /** Where the area tab goes the first time (afterwards, to the last section visited there). */
  readonly home: string;
  /** What opens the area and every address under it. */
  readonly access: SectionAccess;
  readonly sections: readonly Section[];
}

export const AREAS: readonly Area[] = [
  {
    id: 'personal',
    label: 'Personal',
    home: '/notas',
    access: 'personal',
    sections: [
      { label: 'Notas', url: '/notas' },
      { label: 'Listas', url: '/listas' },
      { label: 'Calendario', url: '/calendario' },
      { label: 'Gastos', url: '/gastos' },
    ],
  },
  {
    id: 'gestion',
    label: 'Gestión',
    home: '/gestion/dashboard',
    access: 'management',
    sections: [
      { label: 'Dashboard', url: '/gestion/dashboard' },
      { label: 'Stock', url: '/gestion/stock' },
      { label: 'Ventas', url: '/gestion/ventas' },
      { label: 'Tickets', url: '/gestion/tickets' },
      { label: 'Caja', url: '/gestion/caja' },
      { label: 'Compras', url: '/gestion/compras' },
      { label: 'Proveedores', url: '/gestion/proveedores' },
      { label: 'Exportación', url: '/gestion/exportacion' },
    ],
  },
  {
    id: 'restauracion',
    label: 'Restauración',
    shortLabel: 'Resto',
    home: '/restauracion/reservas',
    access: 'restaurant',
    sections: [
      { label: 'Reservas', url: '/restauracion/reservas' },
      { label: 'Servicio', url: '/restauracion/servicio' },
      { label: 'Plano', url: '/restauracion/plano' },
      { label: 'Ajustes', url: '/restauracion/ajustes' },
    ],
  },
  {
    id: 'citas',
    label: 'Citas',
    home: '/citas/agenda',
    access: 'appointments',
    sections: [
      { label: 'Agenda', url: '/citas/agenda' },
      { label: 'Servicios', url: '/citas/servicios' },
      { label: 'Horario', url: '/citas/horario' },
      { label: 'Página pública', url: '/citas/pagina' },
    ],
  },
  {
    id: 'admin',
    label: 'Administración',
    shortLabel: 'Admin',
    home: '/admin/usuarios',
    access: 'admin',
    sections: [
      { label: 'Usuarios', url: '/admin/usuarios' },
      { label: 'Actividad', url: '/admin/actividad' },
    ],
  },
];

/** The first segment of an address's path: `gestion` for `/gestion/caja?x=1`. */
function firstSegment(url: string): string {
  return url.split(/[?#]/)[0]?.split('/')[1] ?? '';
}

/** The area whose sections live under the first segment of `url`, if any. */
function areaAt(url: string): Area | undefined {
  const first = firstSegment(url);
  return AREAS.find((area) => area.sections.some((section) => firstSegment(section.url) === first));
}

/**
 * Area an address belongs to: everything under `/gestion` is management, under `/restauracion` the
 * restaurant, under `/admin` the administration, and the rest personal (the own account included).
 */
export function areaOf(url: string): AreaId {
  return areaAt(url)?.id ?? 'personal';
}

/** Whether `user` may open what `access` asks for. */
export function hasAccess(user: NavUser, access: SectionAccess): boolean {
  return access === 'admin' ? user.role === 'admin' : user.services.includes(access);
}

/**
 * The areas `user` sees: admins see everything; a user only the areas of their services and never
 * the administration.
 */
export function visibleAreas(user: NavUser | null): Area[] {
  if (!user) return [];
  return AREAS.filter((area) => hasAccess(user, area.access));
}

/** Where the own account lives: reachable by everyone, and the landing for a user with no service. */
export const ACCOUNT_URL = '/cuenta';

/** The first section `user` may open, in bar order; `/cuenta` when there is none. */
export function firstAllowedUrl(user: NavUser | null): string {
  return visibleAreas(user)[0]?.home ?? ACCOUNT_URL;
}

/**
 * What opens the address: the access of the area it lies in, or `null` for free addresses (the
 * root, the own account, the reset page).
 */
export function accessOf(url: string): SectionAccess | null {
  return areaAt(url)?.access ?? null;
}

/**
 * Whether `user` may be at `url`. Addresses outside the sections (the root, the own account, the
 * reset page) are open to everyone; `/gestion/...` needs management, `/restauracion/...` the
 * restaurant and `/admin/...` an admin.
 */
export function canVisit(user: NavUser, url: string): boolean {
  const access = accessOf(url);
  return access === null || hasAccess(user, access);
}

/** Section an address is inside of (`/listas/compras` is `Listas`), if any. */
export function sectionOf(url: string): Section | undefined {
  const path = url.split(/[?#]/)[0] ?? '';
  return AREAS.flatMap((area) => area.sections).find(
    (section) => path === section.url || path.startsWith(`${section.url}/`),
  );
}

export function areaById(id: AreaId): Area {
  return AREAS.find((area) => area.id === id) ?? AREAS[0]!;
}

/** The sections of the management area, for the places that list them (the command palette). */
export const MANAGEMENT_SECTIONS: readonly Section[] = areaById('gestion').sections;

/** The sections of the restaurant area (the restaurant service), for the palette. */
export const RESTAURANT_SECTIONS: readonly Section[] = areaById('restauracion').sections;

/** The sections of the appointments area, for the palette. */
export const APPOINTMENT_SECTIONS: readonly Section[] = areaById('citas').sections;

/** How a screen enters: from the side it lies on, or just fading in. */
export type NavDirection = 'forward' | 'back' | 'fade';

/**
 * How the screen of `to` should enter when coming from `from`. Between the sections of one area
 * (the tabs of the second bar) it follows the tab order: a section further along enters from the
 * right (`forward`), an earlier one from the left (`back`). Anything else (another area, the same
 * section, an address that is no section) just fades in.
 */
export function navDirection(from: string, to: string): NavDirection {
  const origin = sectionOf(from);
  const target = sectionOf(to);
  if (!origin || !target || origin.url === target.url) return 'fade';
  const area = areaOf(origin.url);
  if (area !== areaOf(target.url)) return 'fade';
  const sections = areaById(area).sections;
  return sections.findIndex((s) => s.url === target.url) >
    sections.findIndex((s) => s.url === origin.url)
    ? 'forward'
    : 'back';
}
