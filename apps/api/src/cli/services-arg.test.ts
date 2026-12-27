import { describe, expect, it } from 'vitest';
import { parseServices } from './services-arg';

describe('parseServices (create-user --services)', () => {
  it('reads a comma-separated list in canonical order, without repeats', () => {
    expect(parseServices('restaurant, personal,personal')).toEqual(['personal', 'restaurant']);
    expect(parseServices('management')).toEqual(['management']);
  });

  it('refuses unknown services and an empty list', () => {
    expect(() => parseServices('personal,chess')).toThrow(/chess/);
    expect(() => parseServices(' , ')).toThrow();
    expect(() => parseServices('notes')).toThrow(
      /use personal, management, restaurant, appointments/,
    );
  });
});
