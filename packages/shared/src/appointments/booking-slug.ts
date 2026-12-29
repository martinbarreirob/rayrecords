/**
 * The public address of a booking page: the name of the business alone (`/barberia-pepe`), with no
 * dependencies. The API enforces the rules, the form shows them while typing and the router tells
 * with them a booking page from a screen of the app.
 */

/** Where the booking page of a business is, or something under it (`cita`, its token). */
export function bookingPath(slug: string, ...rest: string[]): string {
  return ['', slug, ...rest].join('/');
}

export const BOOKING_SLUG_MIN = 3;
export const BOOKING_SLUG_MAX = 40;
export const BOOKING_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Names no business can take, as its page would hide a screen or pass for the app: every first part
 * of an address of the app (a test in the web checks that none is missing), the folders the server
 * answers and the ones the app may need. A new screen at the root has to be added here before any
 * business takes its name.
 */
const RESERVED: ReadonlySet<string> = new Set([
  // In use.
  'admin',
  'api',
  'calendario',
  'citas',
  'cuenta',
  'demostracion',
  'gastos',
  'gestion',
  'icons',
  'listas',
  'login',
  'media',
  'notas',
  'restablecer',
  'restauracion',
  // Kept.
  'acceso',
  'actividad',
  'administracion',
  'agenda',
  'ajustes',
  'app',
  'assets',
  'ayuda',
  'blog',
  'buscar',
  'caja',
  'clientes',
  'compras',
  'contacto',
  'cookies',
  'dashboard',
  'demo',
  'directorio',
  'docs',
  'entrar',
  'equipo',
  'estado',
  'exportacion',
  'facturas',
  'home',
  'inicio',
  'legal',
  'logout',
  'negocios',
  'pagos',
  'panel',
  'perfil',
  'personal',
  'precios',
  'privacidad',
  'profesionales',
  'proveedores',
  'public',
  'rayrecords',
  'registro',
  'reservar',
  'reservas',
  'root',
  'salir',
  'seguridad',
  'servicios',
  'soporte',
  'static',
  'status',
  'stock',
  'suscripcion',
  'terminos',
  'tickets',
  'tienda',
  'usuarios',
  'ventas',
  'web',
  'www',
]);

/** Whether the first part of an address belongs to the app, so it is not a booking page. */
export function isReservedSlug(name: string): boolean {
  return RESERVED.has(name.toLowerCase());
}

/**
 * Why a slug cannot be the public address, or `null`. Never the account's own username: whoever sees
 * the address would know the login, and five wrong passwords lock the account.
 */
export function bookingSlugProblem(slug: string, username: string): string | null {
  if (slug.length < BOOKING_SLUG_MIN || slug.length > BOOKING_SLUG_MAX) {
    return `Entre ${BOOKING_SLUG_MIN} y ${BOOKING_SLUG_MAX} caracteres`;
  }
  if (!BOOKING_SLUG_RE.test(slug)) return 'Solo minúsculas sin acentos, números y guiones';
  if (isReservedSlug(slug)) return 'Esa dirección está reservada';
  if (slug === username.toLowerCase()) {
    return 'No puede ser tu nombre de usuario: elige una distinta para proteger tu cuenta';
  }
  return null;
}
