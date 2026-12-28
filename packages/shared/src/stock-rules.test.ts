import { describe, expect, it } from 'vitest';
import { MAX_UNITS, stockLevel, unitsOnSale } from './stock-rules';

describe('stockLevel', () => {
  it('is out with nothing left, whatever the minimum', () => {
    expect(stockLevel({ quantity: 0, minQuantity: 0 })).toBe('out');
  });

  it('is low at or under the minimum', () => {
    expect(stockLevel({ quantity: 4, minQuantity: 4 })).toBe('low');
    expect(stockLevel({ quantity: 5, minQuantity: 4 })).toBe('ok');
  });

  it('never warns when the minimum is 0', () => {
    expect(stockLevel({ quantity: 1, minQuantity: 0 })).toBe('ok');
  });

  it('is neither out nor in stock for a product that does not work with it', () => {
    expect(stockLevel({ quantity: 0, minQuantity: 0, noStock: true })).toBe('none');
  });
});

describe('unitsOnSale', () => {
  it('is what is left, or as many as a line takes without stock', () => {
    expect(unitsOnSale({ quantity: 3 })).toBe(3);
    expect(unitsOnSale({ quantity: 0 })).toBe(0);
    expect(unitsOnSale({ quantity: 0, noStock: true })).toBe(MAX_UNITS);
  });

  it('is nothing of a product off sale, whatever is left', () => {
    expect(unitsOnSale({ quantity: 3, inactive: true })).toBe(0);
    expect(unitsOnSale({ quantity: 0, noStock: true, inactive: true })).toBe(0);
  });
});
