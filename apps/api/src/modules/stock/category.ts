import {
  CATEGORY_ICONS,
  DEFAULT_CATEGORY_COLOR,
  DEFAULT_CATEGORY_ICON,
  DEFAULT_CATEGORY_ICON_COLOR,
  type StockCategory,
} from '@rayrecords/shared';
import type { StockCategoryDoc } from '../../db/documents';

/**
 * Categories saved before they had a look get the default one, and so does an icon that is no
 * longer on the list (the icon set changed once), instead of failing the whole response.
 */
export function toCategory(doc: StockCategoryDoc): StockCategory {
  return {
    id: doc._id.toHexString(),
    name: doc.name,
    icon: CATEGORY_ICONS.includes(doc.icon) ? doc.icon : DEFAULT_CATEGORY_ICON,
    color: doc.color ?? DEFAULT_CATEGORY_COLOR,
    iconColor: doc.iconColor ?? DEFAULT_CATEGORY_ICON_COLOR,
    createdAt: doc.createdAt.toISOString(),
  };
}
