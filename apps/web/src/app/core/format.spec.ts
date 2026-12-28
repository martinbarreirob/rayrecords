import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatLongDate, servicePrice, shownLabel } from './format';

describe('dates', () => {
  it('are the ones of the app time zone, not of UTC', () => {
    const iso = '2026-07-01T22:30:00.000Z';
    expect(formatDateTime(iso)).toBe('2 jul 2026, 00:30');
    expect(formatDate(iso)).toBe('2 jul 2026');
    expect(formatLongDate(iso)).toBe('2 de julio de 2026');
    expect(formatLongDate(new Date(iso))).toBe('2 de julio de 2026');
  });

  it('write no month with a dot, which the receipts would print', () => {
    for (let month = 1; month <= 12; month++) {
      const iso = `2026-${String(month).padStart(2, '0')}-15T12:00:00.000Z`;
      expect(formatDateTime(iso) + formatDate(iso)).not.toContain('.');
    }
  });
});

describe('shownLabel', () => {
  it('counts what is shown, and out of how many when something is left out', () => {
    const label = (shown: number, total: number) => shownLabel(shown, total, 'usuario', 'usuarios');
    expect(label(4, 4)).toBe('4 usuarios');
    expect(label(1, 4)).toBe('1 de 4 usuarios');
    expect(label(1, 1)).toBe('1 usuario');
  });
});

describe('servicePrice', () => {
  it('writes the price, if it is shown', () => {
    expect(servicePrice({ priceCents: 3500, fromPrice: true })).toBe('desde 35,00\u00a0€');
    expect(servicePrice({ priceCents: null, fromPrice: false })).toBe('');
  });
});
