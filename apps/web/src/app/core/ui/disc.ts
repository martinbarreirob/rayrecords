import { CATEGORY_COLOR_PAIRS } from '@rayrecords/shared';

/** What a mark (a category, a supplier) is painted with. */
export interface Disc {
  background: string;
  color: string;
}

/** The first pairs of the palette, a grey and a black: they would be lost on a card of one theme. */
const NEUTRAL: readonly Disc[] = [
  { background: 'var(--disc)', color: 'var(--on-disc)' },
  { background: 'var(--text)', color: 'var(--surface)' },
];

/**
 * The disc of a colour pair. A pair of the palette is a soft tone and a strong one: the strong one
 * fills the disc, so it stands out on a card, on a hovered row and in both themes. Colours the user
 * mixed by hand are painted as they are.
 */
export function discOf(color: string, ink: string): Disc {
  const pair = CATEGORY_COLOR_PAIRS.findIndex(
    (other) => other.color === color && other.iconColor === ink,
  );
  if (pair < 0) return { background: color, color: ink };
  return NEUTRAL[pair] ?? { background: ink, color };
}

/** Whether the two colours are one of the suggested pairs, and not mixed by hand. */
export function isPalettePair(color: string, ink: string): boolean {
  return CATEGORY_COLOR_PAIRS.some((pair) => pair.color === color && pair.iconColor === ink);
}

/** The palette with the disc of each pair, for the pickers. */
export const DISC_PAIRS = CATEGORY_COLOR_PAIRS.map((pair) => ({
  ...pair,
  disc: discOf(pair.color, pair.iconColor),
}));
