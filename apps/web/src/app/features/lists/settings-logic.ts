import { itemsCountText } from './lists-logic';
import type { BoardColumn, FieldDef, Item, List } from '@rayrecords/shared';
import { TABLER_ICONS, type IconName } from '../../core/ui/tabler-icons.generated';
import type { SideMenuSection } from '../../core/ui/side-menu';
import type { DraftColumn, DraftField } from './create-logic';

/** Limits of the list schema (see `ListSchema` in shared). */
export const MAX_COLUMNS = 12;
export const MAX_FIELDS = 30;

export type SettingsSectionId = 'general' | 'columns' | 'danger';

/** Icons offered for a list (all of them exist in the generated icon set). */
export const LIST_ICONS: readonly IconName[] = [
  'list',
  'layout-grid',
  'stack-2',
  'book',
  'movie',
  'music',
  'device-gamepad-2',
  'shopping-cart',
  'basket',
  'tools-kitchen-2',
  'home',
  'briefcase',
  'school',
  'tool',
  'plane',
  'run',
  'heart',
  'star',
  'gift',
  'trophy',
  'camera',
  'paw',
  'leaf',
  'coins',
  'receipt',
  'ticket',
];

/** The stored icon as a drawable one: presets store names the icon set does not have (`kanban`). */
export function listIcon(icon: string | undefined): IconName | null {
  return icon && icon in TABLER_ICONS ? (icon as IconName) : null;
}

/**
 * The sections of the settings dialog for a list: its general data, its columns (only boards and
 * tables have them) and the danger zone.
 */
export function settingsSections(
  list: Pick<List, 'board' | 'fieldDefs'>,
): SideMenuSection<SettingsSectionId>[] {
  return [
    { id: 'general', label: 'General', icon: 'adjustments-horizontal' },
    ...(isConfigurable(list)
      ? [{ id: 'columns' as const, label: 'Columnas', icon: 'layout-grid' as const }]
      : []),
    { id: 'danger', label: 'Zona de peligro', icon: 'alert-circle', danger: true },
  ];
}

/** What deleting a list takes with it, said in the confirmation (`null`: the count is unknown yet). */
export function deleteWarning(count: number | null): string {
  if (count === null) return 'Se borrarán la lista y todos sus elementos, con su historial.';
  if (count === 0) return 'La lista no tiene elementos. Se borrará para siempre.';
  return `Se borrarán la lista y sus ${itemsCountText(count)}, con su historial. No se puede deshacer.`;
}

/** Whether the list has something to configure: a board or a table (fields). */
export function isConfigurable(list: Pick<List, 'board' | 'fieldDefs'>): boolean {
  return !!list.board || list.fieldDefs.length > 0;
}

export function fieldsToDrafts(defs: readonly FieldDef[], firstId = 1): DraftField[] {
  return defs.map((def, i) => ({
    id: firstId + i,
    key: def.key,
    label: def.label,
    type: def.type,
    options: [...(def.options ?? [])],
  }));
}

export function columnsToDrafts(columns: readonly BoardColumn[], firstId = 1): DraftColumn[] {
  return columns.map((column, i) => ({
    id: firstId + i,
    key: column.key,
    label: column.label,
    ...(column.color && { color: column.color }),
    ...(column.icon && { icon: column.icon }),
  }));
}

/** Cards per column key. */
export function cardsPerColumn(items: readonly Pick<Item, 'column'>[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (item.column) counts.set(item.column, (counts.get(item.column) ?? 0) + 1);
  }
  return counts;
}

/**
 * Why a board column cannot be deleted, or `null` when it can. The API does not check this when a
 * list is saved, so the screen has to: cards in a deleted column would be orphaned.
 */
export function columnDeleteBlock(
  column: DraftColumn,
  counts: ReadonlyMap<string, number>,
  total: number,
): string | null {
  if (total <= 1) return 'Un tablero necesita al menos una columna';
  if (!column.key) return null;
  const n = counts.get(column.key) ?? 0;
  if (n === 0) return null;
  return n === 1
    ? 'Tiene 1 tarjeta: muévela a otra columna antes de borrarla'
    : `Tiene ${n} tarjetas: muévelas a otra columna antes de borrarla`;
}

/** What the dialog checks before saving; `null` when everything is fine. */
export function settingsProblem(
  name: string,
  rows: readonly { label: string }[],
  what: 'column' | 'field' | 'none',
): string | null {
  if (!name.trim()) return 'La lista necesita un nombre';
  if (what === 'none') return null;
  if (rows.length === 0) return 'Necesita al menos una columna';
  if (rows.some((row) => !row.label.trim())) return 'Todas las columnas necesitan un nombre';
  const labels = rows.map((row) => row.label.trim().toLowerCase());
  if (what === 'field' && new Set(labels).size !== labels.length) {
    return 'Dos columnas se llaman igual';
  }
  return null;
}
