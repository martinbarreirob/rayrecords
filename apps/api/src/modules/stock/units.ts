import type { Filter } from 'mongodb';
import type { ProductDoc } from '../../db/documents';

/*
 * How the units of a product move. A product that does not work with stock (`noStock`) always has
 * units to sell and its quantity never changes, whatever moves; both hold inside the same write that
 * moves the others, so turning it on or off meanwhile cannot leave the count wrong.
 */

/** The product can give `units`: it has them, or it does not work with stock. */
export function hasUnits(units: number): Filter<ProductDoc> {
  return { $or: [{ quantity: { $gte: units } }, { noStock: true }] };
}

/** The quantity once `units` come in (or go out, below zero), for an update made with a pipeline. */
export function movedQuantity(units: number) {
  return { $cond: [{ $eq: ['$noStock', true] }, '$quantity', { $add: ['$quantity', units] }] };
}
