import { z } from 'zod';
import {
  DEFAULT_CATEGORY_COLOR,
  DEFAULT_CATEGORY_ICON,
  DEFAULT_CATEGORY_ICON_COLOR,
} from '../category-look';
import { DEFAULT_VAT_RATE, isVatRate } from '../vat';
import { Cents, IsoDateTime, ObjectIdString } from './common';
import { CategoryIconSchema, CategoryNameSchema, HexColorSchema } from './look';

const CategoryName = CategoryNameSchema;
const CategoryIcon = CategoryIconSchema;
const HexColor = HexColorSchema;

/**
 * Stock categories are created by the user; there is no preset list. Each one is shown as an
 * icon on a colored square: `color` is the square and `iconColor` the icon.
 */
export const StockCategorySchema = z.object({
  id: ObjectIdString,
  name: CategoryName,
  icon: CategoryIcon,
  color: HexColor,
  iconColor: HexColor,
  createdAt: IsoDateTime,
});
export type StockCategory = z.infer<typeof StockCategorySchema>;

export const CreateStockCategorySchema = z.object({
  name: CategoryName,
  icon: CategoryIcon.default(DEFAULT_CATEGORY_ICON),
  color: HexColor.default(DEFAULT_CATEGORY_COLOR),
  iconColor: HexColor.default(DEFAULT_CATEGORY_ICON_COLOR),
});
export type CreateStockCategory = z.input<typeof CreateStockCategorySchema>;

/** No defaults: a partial PATCH must not reset the look. */
export const UpdateStockCategorySchema = z.object({
  name: CategoryName.optional(),
  icon: CategoryIcon.optional(),
  color: HexColor.optional(),
  iconColor: HexColor.optional(),
});
export type UpdateStockCategory = z.infer<typeof UpdateStockCategorySchema>;

const Quantity = z.number().int().nonnegative().max(1_000_000);

/** One of `VAT_RATES`, as a whole percentage. */
export const VatRateSchema = z.number().refine(isVatRate, 'Invalid VAT rate');

export const ProductSchema = z.object({
  id: ObjectIdString,
  name: z.string().trim().min(1).max(120),
  /** Optional reference or barcode; free text. */
  sku: z.string().trim().min(1).max(40).optional(),
  /** `null` when the product has no category. */
  categoryId: ObjectIdString.nullable(),
  /** Who it is bought from; `null` when it is not known. */
  manufacturerId: ObjectIdString.nullable(),
  quantity: Quantity,
  /** At or below this quantity the product counts as low on stock; 0 turns the warning off. */
  minQuantity: Quantity,
  /** Unit price: what a customer pays, VAT included. */
  priceCents: Cents.nonnegative(),
  /** Unit cost: what one unit costs the business, before VAT. 0 when it is not known. */
  costCents: Cents.nonnegative(),
  /** The VAT inside the price and on top of the cost, as a whole percentage. */
  vatRate: VatRateSchema,
  /**
   * It does not work with stock (a service, something without a limit): sales and purchases never
   * change its quantity, which stays at 0, and it never runs out. Missing reads as false.
   */
  noStock: z.boolean().optional(),
  /**
   * The till asks for its price at each sale; `priceCents` is then only the one suggested (0 for
   * none). Missing reads as false.
   */
  openPrice: z.boolean().optional(),
  /**
   * Taken off sale: it stays in the stock, with its units and its history, but the till neither
   * offers nor sells it. Missing reads as false.
   */
  inactive: z.boolean().optional(),
  notes: z.string().trim().min(1).max(500).optional(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type Product = z.infer<typeof ProductSchema>;

export const CreateProductSchema = z.object({
  name: ProductSchema.shape.name,
  sku: ProductSchema.shape.sku,
  categoryId: ObjectIdString.nullable().default(null),
  manufacturerId: ObjectIdString.nullable().default(null),
  quantity: Quantity.default(0),
  minQuantity: Quantity.default(0),
  priceCents: Cents.nonnegative().default(0),
  costCents: Cents.nonnegative().default(0),
  vatRate: VatRateSchema.default(DEFAULT_VAT_RATE),
  noStock: z.boolean().optional(),
  openPrice: z.boolean().optional(),
  notes: ProductSchema.shape.notes,
});
export type CreateProduct = z.input<typeof CreateProductSchema>;

/** No defaults: a partial PATCH must not reset anything. `null` clears `sku` and `notes`. */
export const UpdateProductSchema = z.object({
  name: ProductSchema.shape.name.optional(),
  sku: z.string().trim().min(1).max(40).nullable().optional(),
  categoryId: ObjectIdString.nullable().optional(),
  manufacturerId: ObjectIdString.nullable().optional(),
  quantity: Quantity.optional(),
  minQuantity: Quantity.optional(),
  priceCents: Cents.nonnegative().optional(),
  costCents: Cents.nonnegative().optional(),
  vatRate: VatRateSchema.optional(),
  noStock: z.boolean().optional(),
  openPrice: z.boolean().optional(),
  inactive: z.boolean().optional(),
  notes: z.string().trim().min(1).max(500).nullable().optional(),
});
export type UpdateProduct = z.infer<typeof UpdateProductSchema>;
