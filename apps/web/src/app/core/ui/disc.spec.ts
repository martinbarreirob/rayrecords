import { CATEGORY_COLOR_PAIRS } from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import { discOf } from './disc';

describe('discOf', () => {
  it('fills the disc with the strong tone of a pair of the palette', () => {
    const { color, iconColor } = CATEGORY_COLOR_PAIRS[2]!;
    expect(discOf(color, iconColor)).toEqual({ background: iconColor, color });
  });

  it('paints the two greys of the palette with the tokens of the theme, each its own', () => {
    const [grey, black] = CATEGORY_COLOR_PAIRS.map((pair) => discOf(pair.color, pair.iconColor));
    expect(grey!.background).toMatch(/^var\(--/);
    expect(black!.background).toMatch(/^var\(--/);
    expect(grey).not.toEqual(black);
  });

  it('leaves the colours mixed by hand as they are', () => {
    expect(discOf('#123456', '#fedcba')).toEqual({ background: '#123456', color: '#fedcba' });
  });
});
