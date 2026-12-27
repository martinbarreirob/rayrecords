import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NEW_USER_SERVICES,
  SERVICE_DESCRIPTIONS,
  SERVICE_IDS,
  SERVICE_LABELS,
  effectiveServices,
  isServiceId,
  normalizeServices,
  servicesProblem,
} from './services';

describe('effectiveServices', () => {
  it('gives an admin every service, whatever is stored', () => {
    expect(effectiveServices('admin', ['personal'])).toEqual([...SERVICE_IDS]);
    expect(effectiveServices('admin', [])).toEqual([...SERVICE_IDS]);
    expect(effectiveServices('admin', undefined)).toEqual([...SERVICE_IDS]);
  });

  it('reads a missing list as every service (accounts made before services existed)', () => {
    expect(effectiveServices('user', undefined)).toEqual([...SERVICE_IDS]);
    expect(effectiveServices(undefined, undefined)).toEqual([...SERVICE_IDS]);
  });

  it('keeps only the stored known ones, in canonical order, without repeats', () => {
    expect(effectiveServices('user', ['restaurant', 'personal', 'restaurant', 'chess'])).toEqual([
      'personal',
      'restaurant',
    ]);
    expect(effectiveServices('user', ['management'])).toEqual(['management']);
    expect(effectiveServices('user', [])).toEqual([]);
  });
});

describe('normalizeServices', () => {
  it('orders, removes repeats and drops unknown values', () => {
    expect(normalizeServices(['restaurant', 'chess', 'personal', 'restaurant'])).toEqual([
      'personal',
      'restaurant',
    ]);
    expect(normalizeServices(['notes'])).toEqual([]);
    expect(normalizeServices([])).toEqual([]);
  });
});

describe('servicesProblem', () => {
  it('asks a user for at least one known service', () => {
    expect(servicesProblem('user', [])).toBe('services_required');
    expect(servicesProblem('user', ['chess'])).toBe('services_required');
    expect(servicesProblem(undefined, [])).toBe('services_required');
    expect(servicesProblem('user', ['personal'])).toBeNull();
  });

  it('accepts a missing list (every service) and any list for an admin', () => {
    expect(servicesProblem('user', undefined)).toBeNull();
    expect(servicesProblem('admin', [])).toBeNull();
  });
});

describe('services helpers', () => {
  it('has exactly three services, each with a Spanish label and a description', () => {
    expect(SERVICE_IDS).toEqual(['personal', 'management', 'restaurant', 'appointments']);
    for (const id of SERVICE_IDS) {
      expect(SERVICE_LABELS[id]).toBeTruthy();
      expect(SERVICE_DESCRIPTIONS[id]).toBeTruthy();
    }
    expect(SERVICE_LABELS.personal).toBe('Personal');
    expect(SERVICE_LABELS.management).toBe('Gestión');
    expect(SERVICE_LABELS.restaurant).toBe('Restauración');
    expect(SERVICE_DESCRIPTIONS.personal).toBe('Notas, listas, calendario y gastos');
  });

  it('defaults a new user to personal', () => {
    expect(DEFAULT_NEW_USER_SERVICES).toEqual(['personal']);
  });

  it('tells service ids apart from anything else, old ids included', () => {
    expect(isServiceId('personal')).toBe(true);
    expect(isServiceId('restaurant')).toBe(true);
    expect(isServiceId('lists')).toBe(false);
    expect(isServiceId('admin')).toBe(false);
    expect(isServiceId(3)).toBe(false);
  });
});
