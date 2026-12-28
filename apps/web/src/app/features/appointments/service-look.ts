import {
  APPOINTMENT_COLORS,
  slugify,
  type AppointmentColor,
  type AppointmentService,
} from '@rayrecords/shared';
import { centsToField } from '../../core/format';
import type { IconName } from '../../core/ui/tabler-icons.generated';

/** What the name of a service says it is, the first that matches; its initial stands for the rest. */
const ICONS: readonly [RegExp, IconName][] = [
  [/nin[oa]|infantil|peque|bebe/, 'mood-kid'],
  [/tinte|color|mecha|balayage|reflejo|decolor/, 'palette'],
  [/ceja|pestan/, 'eye'],
  [/corte|pelo|degradado|flequillo|puntas/, 'scissors'],
  [/afeit|navaja/, 'razor'],
  [/barba|bigote|perfilado/, 'razor-electric'],
  [/lava|hidrata|tratamiento|keratina|queratina|alisado/, 'droplet'],
  [/pein|recogido|novia|evento/, 'sparkles'],
];

export function serviceIcon(name: string): IconName | null {
  const text = slugify(name);
  return ICONS.find(([words]) => words.test(text))?.[1] ?? null;
}

/** The colour fewest services have, so a new one stands apart in the agenda. */
export function nextColor(
  services: readonly Pick<AppointmentService, 'color'>[],
): AppointmentColor {
  const uses = (color: AppointmentColor) => services.filter((s) => s.color === color).length;
  return APPOINTMENT_COLORS.reduce((best, color) => (uses(color) < uses(best) ? color : best));
}

export function priceField(cents: number | null): string {
  return cents === null ? '' : centsToField(cents);
}

/** An id for a service that no other one has: its name, with a number when taken. */
export function newServiceId(name: string, services: readonly { id: string }[]): string {
  const base = slugify(name).slice(0, 50) || 'servicio';
  let id = base;
  for (let n = 2; services.some((s) => s.id === id); n++) id = `${base}-${n}`;
  return id;
}
