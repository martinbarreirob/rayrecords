import type { ListLabel } from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import { labelDot, labelOptions, newLabel } from './label-logic';

const labels: ListLabel[] = [
  { name: 'web', color: 'blue' },
  { name: 'diseño', color: 'pink' },
];

describe('labels of a list', () => {
  it('offers the kept ones and the plain tags in use, once each and by name', () => {
    expect(labelOptions(labels, ['web', 'api', 'api'])).toEqual([
      { name: 'api', color: 'grey' },
      { name: 'diseño', color: 'pink' },
      { name: 'web', color: 'blue' },
    ]);
  });

  it('gives grey to a tag without a colour', () => {
    expect(labelDot(labels, 'web')).toBe('label-dot label-blue');
    expect(labelDot(undefined, 'web')).toBe('label-dot label-grey');
  });

  it('can create what matches nothing, or any two letters that are not a label yet', () => {
    const options = labelOptions(labels, []);
    expect(newLabel('', options)).toBeNull();
    expect(newLabel('w', options)).toBeNull();
    expect(newLabel('x', options)).toBe('x');
    expect(newLabel(' We ', options)).toBe('we');
    expect(newLabel('WEB', options)).toBeNull();
  });
});
