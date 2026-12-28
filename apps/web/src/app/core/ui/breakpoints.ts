/**
 * The window sizes of the responsive standard (see `_breakpoints.scss` and docs/DESIGN.md): the same
 * numbers as the style files, for code that has to ask the window with `matchMedia`.
 */
export const BREAKPOINTS = { tablet: 768, laptop: 1024, desktop: 1440 } as const;

/** A window at or under this height is a short one. */
export const SHORT_HEIGHT = 760;

export const QUERIES = {
  phone: `(width < ${BREAKPOINTS.tablet}px)`,
  tablet: `(${BREAKPOINTS.tablet}px <= width < ${BREAKPOINTS.laptop}px)`,
  laptop: `(${BREAKPOINTS.laptop}px <= width < ${BREAKPOINTS.desktop}px)`,
  desktop: `(width >= ${BREAKPOINTS.desktop}px)`,
  short: `(height <= ${SHORT_HEIGHT}px)`,
} as const;
