import {
  DASHBOARD_SECTIONS,
  EXPORT_SECTIONS,
  SECTION_LABELS,
  SERVICE_LABELS,
  isServiceId,
  servicesOf,
  type SectionId,
  type ServiceId,
  type User,
} from '@rayrecords/shared';
import type { IconName } from '../ui/tabler-icons.generated';

/**
 * The areas of the app: one per service (Personal, Gestión, Restauración and Citas, with the
 * sections of the shared catalogue), the business as a whole, whose dashboard and exports are
 * one for all of its services, and the administration, for admins only. Each section says what opens
 * it, and everything else here derives from that.
 * The side bar lists the sections the user may use, one group per area.
 * Pure data and functions, with no Angular and no Zod, so the shell can use them without cost.
 */

export type AreaId = 'personal' | 'negocio' | 'gestion' | 'restauracion' | 'citas' | 'admin';

/** What opens an address: a section, a service (any of its sections), or being an admin. */
export type SectionAccess = SectionId | ServiceId | 'admin';
/** The same, or any of several. */
export type Access = SectionAccess | readonly SectionAccess[];

/** What writing a note or task needs: the notes, or the lists alone (then it must name one). */
export const CAPTURE_ACCESS: readonly SectionAccess[] = ['personal.notes', 'personal.lists'];

export interface Section {
  readonly label: string;
  readonly url: string;
  readonly icon: IconName;
  /** What opens the section and every address under it. */
  readonly access: Access;
  /** Never where the user lands while they have another screen: it is used now and then. */
  readonly occasional?: boolean;
}

/** The parts of a user the navigation looks at. */
export type NavUser = Pick<User, 'role' | 'sections'>;

export interface Area {
  readonly id: AreaId;
  readonly label: string;
  /** What opens the addresses of the area that are in none of its sections. */
  readonly access: Access;
  readonly sections: readonly Section[];
}

/** A section of the shared catalogue, with its place in the app. */
const at = (access: SectionId, url: string, icon: IconName): Section => ({
  label: SECTION_LABELS[access],
  url,
  icon,
  access,
});

export const AREAS: readonly Area[] = [
  {
    id: 'personal',
    label: SERVICE_LABELS.personal,
    access: 'personal',
    sections: [
      at('personal.notes', '/notas', 'note'),
      at('personal.lists', '/listas', 'list-check'),
      at('personal.calendar', '/calendario', 'calendar'),
      at('personal.expenses', '/gastos', 'wallet'),
    ],
  },
  {
    id: 'negocio',
    label: 'Negocio',
    access: [...DASHBOARD_SECTIONS, ...EXPORT_SECTIONS],
    sections: [
      {
        label: 'Dashboard',
        url: '/dashboard',
        icon: 'layout-dashboard',
        access: DASHBOARD_SECTIONS,
      },
      {
        label: 'Exportación',
        url: '/exportacion',
        icon: 'file-export',
        access: EXPORT_SECTIONS,
        occasional: true,
      },
    ],
  },
  {
    id: 'gestion',
    label: SERVICE_LABELS.management,
    access: 'management',
    sections: [
      at('management.stock', '/gestion/stock', 'box'),
      at('management.sales', '/gestion/ventas', 'shopping-cart'),
      at('management.tickets', '/gestion/tickets', 'receipt'),
      at('management.cash', '/gestion/caja', 'cash-banknote'),
      at('management.purchases', '/gestion/compras', 'truck-delivery'),
      at('management.suppliers', '/gestion/proveedores', 'address-book'),
    ],
  },
  {
    id: 'restauracion',
    label: SERVICE_LABELS.restaurant,
    access: 'restaurant',
    sections: [
      at('restaurant.reservations', '/restauracion/reservas', 'bookmark'),
      at('restaurant.service', '/restauracion/servicio', 'soup'),
      at('restaurant.plan', '/restauracion/plano', 'map-2'),
      at('restaurant.settings', '/restauracion/ajustes', 'settings'),
    ],
  },
  {
    id: 'citas',
    label: SERVICE_LABELS.appointments,
    access: 'appointments',
    sections: [
      at('appointments.agenda', '/citas/agenda', 'notebook'),
      at('appointments.clients', '/citas/clientes', 'users-group'),
      at('appointments.staff', '/citas/personal', 'id-badge-2'),
      at('appointments.services', '/citas/servicios', 'tag'),
      at('appointments.page', '/citas/pagina', 'world'),
    ],
  },
  {
    id: 'admin',
    label: 'Administración',
    access: 'admin',
    sections: [
      { label: 'Usuarios', url: '/admin/usuarios', icon: 'users', access: 'admin' },
      { label: 'Actividad', url: '/admin/actividad', icon: 'activity', access: 'admin' },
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
export function hasAccess(user: NavUser, access: Access): boolean {
  if (typeof access !== 'string') return access.some((one) => hasAccess(user, one));
  if (access === 'admin') return user.role === 'admin';
  if (isServiceId(access)) return servicesOf(user.sections).includes(access);
  return user.sections.includes(access);
}

/**
 * The areas `user` sees, each with only the sections they may open; the administration, only an
 * admin. An area with none is left out.
 */
export function visibleAreas(user: NavUser | null): Area[] {
  if (!user) return [];
  return AREAS.map((area) => ({
    ...area,
    sections: area.sections.filter((section) => hasAccess(user, section.access)),
  })).filter((area) => area.sections.length > 0);
}

/** Where the own account lives: reachable by everyone, and the landing for a user with no section. */
export const ACCOUNT_URL = '/cuenta';

/**
 * The first section `user` may open, in bar order, the occasional ones last; `/cuenta` when there is
 * none.
 */
export function firstAllowedUrl(user: NavUser | null): string {
  const sections = visibleAreas(user).flatMap((area) => area.sections);
  return (sections.find((section) => !section.occasional) ?? sections[0])?.url ?? ACCOUNT_URL;
}

/**
 * What opens the address: the access of its section, that of the area for an address of the area in
 * none of its sections, or `null` for free addresses (the root, the own account, the reset page).
 */
export function accessOf(url: string): Access | null {
  return sectionOf(url)?.access ?? areaAt(url)?.access ?? null;
}

/** Whether `user` may be at `url`. Free addresses (see `accessOf`) are open to everyone. */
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

/** How a screen enters: from the side it lies on, or just fading in. */
export type NavDirection = 'forward' | 'back' | 'fade';

/**
 * How the screen of `to` should enter when coming from `from`. Between the sections of one area
 * it follows the order of the bar: a section further along enters from the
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
