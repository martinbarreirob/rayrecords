/**
 * The public address of a booking page (`/@barberia-pepe`), with no dependencies: the API enforces
 * the rules and the form shows them while typing.
 */
export const BOOKING_SLUG_MIN = 3;
export const BOOKING_SLUG_MAX = 40;
export const BOOKING_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Names that would pass for the app itself or that it may need later. */
const RESERVED = new Set([
  'admin',
  'administracion',
  'api',
  'app',
  'ayuda',
  'citas',
  'contacto',
  'cuenta',
  'login',
  'profesionales',
  'rayrecords',
  'reservas',
  'root',
  'seguridad',
  'soporte',
]);

/**
 * Why a slug cannot be the public address, or `null`. Never the account's own username: whoever sees
 * the address would know the login, and five wrong passwords lock the account.
 */
export function bookingSlugProblem(slug: string, username: string): string | null {
  if (slug.length < BOOKING_SLUG_MIN || slug.length > BOOKING_SLUG_MAX) {
    return `Entre ${BOOKING_SLUG_MIN} y ${BOOKING_SLUG_MAX} caracteres`;
  }
  if (!BOOKING_SLUG_RE.test(slug)) return 'Solo minúsculas sin acentos, números y guiones';
  if (RESERVED.has(slug)) return 'Esa dirección está reservada';
  if (slug === username.toLowerCase()) {
    return 'No puede ser tu nombre de usuario: elige una distinta para proteger tu cuenta';
  }
  return null;
}
