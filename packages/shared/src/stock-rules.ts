/*
 * What a product's stock allows. No Zod here, so the web can import it without pulling Zod into its
 * bundle.
 */

/** The most units of a product a ticket line takes: what one without stock can be sold by. */
export const MAX_UNITS = 1_000_000;

interface Stocked {
  quantity: number;
  /** The product does not work with stock (a service, a fee): it never runs out. */
  noStock?: boolean | undefined;
  /** The product is off sale. */
  inactive?: boolean | undefined;
}

/** `none` for a product that does not work with stock: it is neither in stock nor sold out. */
export type StockLevel = 'ok' | 'low' | 'out' | 'none';

/** A minimum of 0 means the product has no low-stock warning. */
export function stockLevel(product: Stocked & { minQuantity: number }): StockLevel {
  if (product.noStock) return 'none';
  if (product.quantity === 0) return 'out';
  if (product.minQuantity > 0 && product.quantity <= product.minQuantity) return 'low';
  return 'ok';
}

/**
 * How many units can be sold: those in stock, or as many as a ticket takes without stock. None of
 * a product that is off sale.
 */
export function unitsOnSale(product: Stocked): number {
  if (product.inactive) return 0;
  return product.noStock ? MAX_UNITS : product.quantity;
}
