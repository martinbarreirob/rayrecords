import type { CategoryLook } from './category-badge';

/**
 * What "Sin categoría" looks like: it is not a category the user owns, but it is shown beside
 * the real ones and so it has a badge too: a question mark on a grey disc, the only one with no color
 * of its own.
 */
export const UNCATEGORIZED_LOOK: CategoryLook = {
  icon: 'help-circle',
  color: 'var(--surface-3)',
  iconColor: 'var(--muted)',
};

/** Name of the bucket for what has no category (movements, products, sales). */
export const NO_CATEGORY = 'Sin categoría';
