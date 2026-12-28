import { LABEL_COLORS, type LabelColor, type ListLabel } from '@rayrecords/shared';
import { normalizeText } from '../../core/text';

/** A label as the menu offers it. */
export interface LabelOption {
  name: string;
  color: LabelColor;
}

const COLOR_NAMES: Record<LabelColor, string> = {
  grey: 'Gris',
  red: 'Rojo',
  orange: 'Naranja',
  yellow: 'Amarillo',
  green: 'Verde',
  teal: 'Turquesa',
  blue: 'Azul',
  purple: 'Morado',
  pink: 'Rosa',
};

export const LABEL_COLOR_CHOICES = LABEL_COLORS.map((color) => ({
  color,
  label: COLOR_NAMES[color],
}));

/** From this many letters a new label is offered even when others contain what was typed. */
const CREATE_FROM = 2;
export const LABEL_MAX = 40;

/** The colour of a tag in its list; grey for one that was never given any. */
function labelColor(labels: readonly ListLabel[] | undefined, tag: string): LabelColor {
  return labels?.find((label) => label.name === tag)?.color ?? 'grey';
}

/** The classes of the dot of a tag. */
export function labelDot(labels: readonly ListLabel[] | undefined, tag: string): string {
  return `label-dot label-${labelColor(labels, tag)}`;
}

/** Every label of a list by name: the ones it keeps and the plain tags its items use. */
export function labelOptions(
  labels: readonly ListLabel[] | undefined,
  used: readonly string[],
): LabelOption[] {
  const names = new Set([...(labels ?? []).map(({ name }) => name), ...used]);
  return [...names]
    .sort((a, b) => a.localeCompare(b, 'es'))
    .map((name) => ({ name, color: labelColor(labels, name) }));
}

/** A label as it is stored: in lower case, without spaces around it. */
export function labelName(text: string): string {
  return text.trim().toLowerCase().slice(0, LABEL_MAX).trim();
}

/** The options that contain what was typed, whatever the accents. */
export function searchBy<T>(options: readonly T[], query: string, text: (option: T) => string) {
  const wanted = normalizeText(query);
  return options.filter((option) => normalizeText(text(option)).includes(wanted));
}

/**
 * The new label what was typed can become: when nothing contains it, or from two letters on; never
 * one there is already.
 */
export function newLabel(query: string, options: readonly LabelOption[]): string | null {
  const name = labelName(query);
  if (!name || options.some((option) => option.name === name)) return null;
  const found = searchBy(options, query, (option) => option.name).length > 0;
  return !found || name.length >= CREATE_FROM ? name : null;
}
