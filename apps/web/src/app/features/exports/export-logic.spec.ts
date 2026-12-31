import { exportBlocksFor } from '@rayrecords/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cellText,
  defaultChoice,
  monthOptions,
  quarterOptions,
  rangeLabel,
  readChoice,
  saveChoice,
  spansMonths,
  toggled,
  yearOptions,
} from './export-logic';

const management = exportBlocksFor(['management.exports']);
const both = exportBlocksFor(['management.exports', 'appointments.exports']);

describe('export logic', () => {
  afterEach(() => localStorage.clear());

  it('lists the months, quarters and years up to today, newest first', () => {
    expect(monthOptions('2026-01-15', 2)).toEqual([
      { key: '2026-01', label: 'Enero 2026', from: '2026-01-01', to: '2026-01-31' },
      { key: '2025-12', label: 'Diciembre 2025', from: '2025-12-01', to: '2025-12-31' },
    ]);
    expect(monthOptions('2028-02-10', 1)[0]!.to).toBe('2028-02-29');
    expect(quarterOptions('2026-02-03', 2)).toEqual([
      { key: '2026-T1', label: '1.er trimestre 2026', from: '2026-01-01', to: '2026-03-31' },
      { key: '2025-T4', label: '4.º trimestre 2025', from: '2025-10-01', to: '2025-12-31' },
    ]);
    expect(yearOptions('2026-12-04', 1)).toEqual([
      { key: '2026', label: 'Año 2026', from: '2026-01-01', to: '2026-12-31' },
    ]);
  });

  it('labels a range of days', () => {
    expect(rangeLabel('2026-11-03', '2026-11-30')).toBe('3 nov 2026 – 30 nov 2026');
    expect(rangeLabel('2026-11-03', '2026-11-03')).toBe('3 nov 2026');
  });

  it('starts with the default blocks of what is on offer, in Excel, by month', () => {
    expect(defaultChoice(management)).toEqual({
      periodKind: 'month',
      blocks: ['management.closes', 'management.vat', 'management.invoices'],
      formats: ['xlsx'],
      invoicesInSummary: false,
      splitByMonth: false,
    });
    expect(defaultChoice(both).blocks).toEqual([
      ...defaultChoice(management).blocks,
      'appointments.list',
      'appointments.services',
    ]);
    expect(defaultChoice([]).blocks).toEqual([]);
  });

  it('starts from what was picked in Gestión when each service had its screen', () => {
    const old = { ...defaultChoice(management), formats: ['pdf'], invoicesInSummary: true };
    localStorage.setItem('rayrecords.exports.management', JSON.stringify(old));
    expect(readChoice(both)).toEqual(old);
    saveChoice(defaultChoice(both));
    expect(readChoice(both)).toEqual(defaultChoice(both));
  });

  it('reads the last choice leniently', () => {
    expect(readChoice(management, null)).toEqual(defaultChoice(management));
    expect(readChoice(management, 'not json')).toEqual(defaultChoice(management));
    expect(
      readChoice(
        management,
        JSON.stringify({
          periodKind: 'quarter',
          blocks: ['management.tickets', 'management.gone', 'management.closes'],
          formats: ['pdf', 'docx'],
          invoicesInSummary: true,
          splitByMonth: 'yes',
        }),
      ),
    ).toEqual({
      periodKind: 'quarter',
      blocks: ['management.closes', 'management.tickets'],
      formats: ['pdf'],
      invoicesInSummary: true,
      splitByMonth: false,
    });
    // Nothing usable left: back to the defaults, not to an empty selection.
    expect(
      readChoice(management, JSON.stringify({ periodKind: 'week', blocks: [], formats: ['x'] })),
    ).toMatchObject({
      periodKind: 'month',
      blocks: defaultChoice(management).blocks,
      formats: ['xlsx'],
    });
  });

  it('turns an item on or off keeping the catalogue order', () => {
    const order = ['a', 'b', 'c'];
    expect(toggled(['c'], 'a', true, order)).toEqual(['a', 'c']);
    expect(toggled(['a', 'c'], 'a', false, order)).toEqual(['c']);
  });

  it('knows when the days span more than one month', () => {
    expect(spansMonths('2026-11-01', '2026-11-30')).toBe(false);
    expect(spansMonths('2026-11-20', '2026-12-05')).toBe(true);
  });

  it('shows cells as the preview reads them', () => {
    expect(cellText(null, 'money')).toBe('');
    expect(cellText('03/11/2026', 'date')).toBe('03/11/2026');
    expect(cellText(12, 'int')).toBe('12');
    expect(cellText(123456, 'money')).toMatch(/1\.?234,56/);
    expect(cellText(50, 'signed')).toMatch(/^\+/);
  });
});
