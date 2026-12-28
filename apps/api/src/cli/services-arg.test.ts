import { describe, expect, it } from 'vitest';
import { sectionsOf } from '@rayrecords/shared';
import { parseServices } from './services-arg';

describe('parseServices (create-user --services)', () => {
  it('reads a comma-separated list in canonical order, without repeats', () => {
    expect(parseServices('restaurant, personal,personal')).toEqual([
      ...sectionsOf('personal'),
      ...sectionsOf('restaurant'),
    ]);
    expect(parseServices('management')).toEqual(sectionsOf('management'));
  });

  it('takes single sections, alone or next to whole services', () => {
    expect(parseServices('restaurant.plan,management.sales')).toEqual([
      'management.sales',
      'restaurant.plan',
    ]);
    expect(parseServices('personal,personal.notes')).toEqual(sectionsOf('personal'));
  });

  it('refuses unknown services and an empty list', () => {
    expect(() => parseServices('personal,chess')).toThrow(/chess/);
    expect(() => parseServices('management.chess')).toThrow(/management\.sales/);
    expect(() => parseServices(' , ')).toThrow();
    expect(() => parseServices('notes')).toThrow(
      /use personal, management, restaurant, appointments/,
    );
  });
});
