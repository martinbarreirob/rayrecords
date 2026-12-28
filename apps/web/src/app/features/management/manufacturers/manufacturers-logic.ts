import type {
  CreateManufacturer,
  Manufacturer,
  Product,
  UpdateManufacturer,
} from '@rayrecords/shared';
import { byName, normalizeText } from '../../../core/text';

/** What a product or a purchase with no manufacturer shows as its own. */
export const NO_MANUFACTURER = 'Sin proveedor';

/** A manufacturer with what the table shows already worked out. */
export interface ManufacturerRow extends Manufacturer {
  /** How many products of the stock are bought from it. */
  productCount: number;
}

/** How many products each manufacturer supplies, by id. */
export function productCounts(
  products: readonly Pick<Product, 'manufacturerId'>[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { manufacturerId } of products) {
    if (manufacturerId) counts.set(manufacturerId, (counts.get(manufacturerId) ?? 0) + 1);
  }
  return counts;
}

/** The rows of the table, by name (accents and case do not count). */
export function toManufacturerRows(
  manufacturers: readonly Manufacturer[],
  products: readonly Pick<Product, 'manufacturerId'>[],
): ManufacturerRow[] {
  const counts = productCounts(products);
  return manufacturers
    .map((manufacturer) => ({ ...manufacturer, productCount: counts.get(manufacturer.id) ?? 0 }))
    .sort(byName);
}

/** Search by name, contact, phone, email or tax id, ignoring accents and case. */
export function filterManufacturers<T extends Manufacturer>(
  manufacturers: readonly T[],
  query: string,
): T[] {
  const needle = normalizeText(query);
  if (needle === '') return [...manufacturers];
  return manufacturers.filter((manufacturer) =>
    [
      manufacturer.name,
      manufacturer.contact,
      manufacturer.phone,
      manufacturer.email,
      manufacturer.taxId,
    ].some((text) => text !== undefined && normalizeText(text).includes(needle)),
  );
}

/** "12 compras hechas", "1 compra hecha", "Sin compras todavía". */
export function purchasesLabel(count: number): string {
  if (count === 0) return 'Sin compras todavía';
  return count === 1 ? '1 compra hecha' : `${count} compras hechas`;
}

/** The manufacturers by name, with `manufacturer` added or put in place of its older copy. */
export function withManufacturer(
  manufacturers: readonly Manufacturer[],
  manufacturer: Manufacturer,
): Manufacturer[] {
  return [...manufacturers.filter(({ id }) => id !== manufacturer.id), manufacturer].sort(byName);
}

/**
 * The counts after a purchase went from one manufacturer to another (`null` is none): it counts
 * for the new one and no longer for the old one.
 */
export function movePurchase(
  manufacturers: readonly Manufacturer[],
  from: string | null,
  to: string | null,
): Manufacturer[] {
  return manufacturers.map((manufacturer) => {
    if (manufacturer.id === to)
      return { ...manufacturer, purchaseCount: manufacturer.purchaseCount + 1 };
    if (manufacturer.id === from) {
      return { ...manufacturer, purchaseCount: Math.max(0, manufacturer.purchaseCount - 1) };
    }
    return manufacturer;
  });
}

/** "3 productos", "1 producto", "Sin productos". */
export function productsLabel(count: number): string {
  if (count === 0) return 'Sin productos';
  return count === 1 ? '1 producto' : `${count} productos`;
}

/** The manufacturer form as the user types it. */
export interface ManufacturerDraft {
  name: string;
  contact: string;
  phone: string;
  email: string;
  taxId: string;
  notes: string;
}

export const EMPTY_MANUFACTURER_DRAFT: ManufacturerDraft = {
  name: '',
  contact: '',
  phone: '',
  email: '',
  taxId: '',
  notes: '',
};

export function manufacturerDraftOf(manufacturer: Manufacturer): ManufacturerDraft {
  return {
    name: manufacturer.name,
    contact: manufacturer.contact ?? '',
    phone: manufacturer.phone ?? '',
    email: manufacturer.email ?? '',
    taxId: manufacturer.taxId ?? '',
    notes: manufacturer.notes ?? '',
  };
}

/** The longest each field may be (the same limits as the API). */
export const MANUFACTURER_LIMITS = {
  name: 80,
  contact: 80,
  phone: 40,
  email: 120,
  taxId: 32,
  notes: 500,
} as const satisfies Record<keyof ManufacturerDraft, number>;

export type ManufacturerField = keyof ManufacturerDraft;

/** Values ready to send. Empty optional fields come as `null`, which clears them when editing. */
export interface ManufacturerValues {
  name: string;
  contact: string | null;
  phone: string | null;
  email: string | null;
  taxId: string | null;
  notes: string | null;
}

export type ManufacturerDraftResult =
  | { ok: true; values: ManufacturerValues }
  | { ok: false; field: ManufacturerField; message: string };

const FIELD_NAMES: Record<ManufacturerField, string> = {
  name: 'El nombre',
  contact: 'La persona de contacto',
  phone: 'El teléfono',
  email: 'El email',
  taxId: 'El NIF/CIF',
  notes: 'Las notas',
};

export function readManufacturerDraft(draft: ManufacturerDraft): ManufacturerDraftResult {
  const name = draft.name.trim();
  if (!name) return { ok: false, field: 'name', message: 'El nombre no puede estar vacío' };
  const fields = Object.keys(MANUFACTURER_LIMITS) as ManufacturerField[];
  for (const field of fields) {
    const max = MANUFACTURER_LIMITS[field];
    if (draft[field].trim().length > max) {
      const verb = field === 'notes' ? 'no pueden' : 'no puede';
      return {
        ok: false,
        field,
        message: `${FIELD_NAMES[field]} ${verb} pasar de ${max} caracteres`,
      };
    }
  }
  const email = draft.email.trim();
  if (email && !/^\S+@\S+\.\S+$/.test(email)) {
    return { ok: false, field: 'email', message: 'El email no es válido' };
  }
  return {
    ok: true,
    values: {
      name,
      contact: draft.contact.trim() || null,
      phone: draft.phone.trim() || null,
      email: email || null,
      taxId: draft.taxId.trim() || null,
      notes: draft.notes.trim() || null,
    },
  };
}

/** A new manufacturer carries no empty fields. */
export function toCreateManufacturer(values: ManufacturerValues): CreateManufacturer {
  const { name, ...optional } = values;
  const filled = Object.fromEntries(
    Object.entries(optional).filter(([, value]) => value !== null),
  ) as Omit<CreateManufacturer, 'name'>;
  return { name, ...filled };
}

/** An edit sends every field: `null` clears the optional ones that were emptied. */
export function toUpdateManufacturer(values: ManufacturerValues): UpdateManufacturer {
  return { ...values };
}
