import { describe, expect, it } from 'vitest';
import {
  EXPORT_BLOCKS,
  exportBlocksFor,
  exportMonths,
  exportPeriodKey,
  exportPeriodLabel,
  exportPeriodProblem,
  exportPlan,
  exportServicesOf,
  type ExportSelection,
} from './data-export';
import { ExportFileQuerySchema, ExportPreviewQuerySchema } from './schemas/data-export';
import { EXPORT_SECTIONS } from './services';

describe('export catalogue', () => {
  it('gives each account the blocks of its sections, with unique ids and file words', () => {
    expect(EXPORT_SECTIONS).toEqual(['management.exports', 'appointments.exports']);
    expect(exportBlocksFor(['management.exports', 'management.sales']).map((b) => b.id)).toEqual([
      'management.closes',
      'management.vat',
      'management.invoices',
      'management.tickets',
    ]);
    expect(exportBlocksFor(EXPORT_SECTIONS)).toEqual(EXPORT_BLOCKS);
    expect(exportBlocksFor(['management.sales', 'restaurant.plan'])).toEqual([]);
    expect(new Set(EXPORT_BLOCKS.map((b) => b.fileWord)).size).toBe(EXPORT_BLOCKS.length);
  });

  it('says which services some blocks are of, in the order of the app', () => {
    expect(exportServicesOf(['appointments.list', 'management.vat', 'management.closes'])).toEqual([
      'management',
      'appointments',
    ]);
    expect(exportServicesOf([])).toEqual([]);
  });
});

describe('export periods', () => {
  it('names a month, a quarter, a year, or the two days', () => {
    expect(exportPeriodKey('2026-11-01', '2026-11-30')).toBe('2026-11');
    expect(exportPeriodKey('2028-02-01', '2028-02-29')).toBe('2028-02');
    expect(exportPeriodKey('2026-10-01', '2026-12-31')).toBe('2026-T4');
    expect(exportPeriodKey('2026-01-01', '2026-03-31')).toBe('2026-T1');
    expect(exportPeriodKey('2026-01-01', '2026-12-31')).toBe('2026');
    expect(exportPeriodKey('2026-02-01', '2026-04-30')).toBe('2026-02-01_2026-04-30');
    expect(exportPeriodKey('2026-11-03', '2026-11-30')).toBe('2026-11-03_2026-11-30');
  });

  it('heads a document with the period in words', () => {
    expect(exportPeriodLabel('2026-11-01', '2026-11-30')).toBe('noviembre de 2026');
    expect(exportPeriodLabel('2026-10-01', '2026-12-31')).toBe('4.º trimestre de 2026');
    expect(exportPeriodLabel('2026-01-01', '2026-12-31')).toBe('año 2026');
    expect(exportPeriodLabel('2026-11-03', '2026-11-30')).toBe('del 3/11/2026 al 30/11/2026');
    expect(exportPeriodLabel('2026-11-03', '2026-11-03')).toBe('el 3/11/2026');
  });

  it('splits the days into the months they touch, clipped', () => {
    expect(exportMonths('2026-11-15', '2027-01-10')).toEqual([
      { key: '2026-11', from: '2026-11-15', to: '2026-11-30' },
      { key: '2026-12', from: '2026-12-01', to: '2026-12-31' },
      { key: '2027-01', from: '2027-01-01', to: '2027-01-10' },
    ]);
    expect(exportMonths('2026-11-03', '2026-11-03')).toEqual([
      { key: '2026-11', from: '2026-11-03', to: '2026-11-03' },
    ]);
  });

  it('refuses days in the wrong order and more than a year', () => {
    expect(exportPeriodProblem('2026-01-01', '2026-12-31')).toBeNull();
    expect(exportPeriodProblem('2028-01-01', '2028-12-31')).toBeNull();
    expect(exportPeriodProblem('2026-02-01', '2026-01-01')).toMatch(/antes/);
    expect(exportPeriodProblem('2026-01-01', '2027-01-02')).toMatch(/año/);
  });
});

describe('exportPlan', () => {
  const base: ExportSelection = {
    from: '2026-11-01',
    to: '2026-11-30',
    blocks: ['management.closes'],
    formats: ['xlsx'],
    splitByMonth: false,
  };

  it('downloads one block in one format as that file alone', () => {
    expect(exportPlan(base)).toEqual({
      fileName: 'gestion-cierres-2026-11.xlsx',
      zip: false,
      parts: [
        {
          path: 'gestion-cierres-2026-11.xlsx',
          format: 'xlsx',
          blocks: ['management.closes'],
          from: '2026-11-01',
          to: '2026-11-30',
        },
      ],
    });
  });

  it('puts several blocks in one workbook or one PDF, in catalogue order', () => {
    const plan = exportPlan({
      ...base,
      blocks: ['management.invoices', 'management.closes'],
      formats: ['pdf'],
    });
    expect(plan.zip).toBe(false);
    expect(plan.fileName).toBe('gestion-2026-11.pdf');
    expect(plan.parts[0]!.blocks).toEqual(['management.closes', 'management.invoices']);
  });

  it('zips both formats, and CSV with a file per block', () => {
    const both = exportPlan({
      ...base,
      blocks: ['management.closes', 'management.vat'],
      formats: ['pdf', 'xlsx'],
    });
    expect(both.zip).toBe(true);
    expect(both.fileName).toBe('gestion-2026-11.zip');
    expect(both.parts.map((p) => p.path)).toEqual(['gestion-2026-11.xlsx', 'gestion-2026-11.pdf']);

    const csv = exportPlan({
      ...base,
      blocks: ['management.closes', 'management.vat'],
      formats: ['csv'],
    });
    expect(csv.parts.map((p) => p.path)).toEqual([
      'gestion-cierres-2026-11.csv',
      'gestion-iva-2026-11.csv',
    ]);
  });

  it('joins several services in one file named after the business, and each CSV after its own', () => {
    const joined: ExportSelection = { ...base, blocks: ['appointments.list', 'management.vat'] };
    const book = exportPlan(joined);
    expect(book.fileName).toBe('negocio-2026-11.xlsx');
    expect(book.parts[0]!.blocks).toEqual(['management.vat', 'appointments.list']);
    const csv = exportPlan({ ...joined, formats: ['csv'] });
    expect(csv.fileName).toBe('negocio-2026-11.zip');
    expect(csv.parts.map((p) => p.path)).toEqual([
      'gestion-iva-2026-11.csv',
      'citas-citas-2026-11.csv',
    ]);
  });

  it('makes a folder per month only when the period spans several', () => {
    const plan = exportPlan({ ...base, from: '2026-10-01', to: '2026-12-31', splitByMonth: true });
    expect(plan.fileName).toBe('gestion-2026-T4.zip');
    expect(plan.parts.map((p) => [p.path, p.from, p.to])).toEqual([
      ['2026-10/gestion-cierres-2026-10.xlsx', '2026-10-01', '2026-10-31'],
      ['2026-11/gestion-cierres-2026-11.xlsx', '2026-11-01', '2026-11-30'],
      ['2026-12/gestion-cierres-2026-12.xlsx', '2026-12-01', '2026-12-31'],
    ]);
    expect(exportPlan({ ...base, splitByMonth: true }).zip).toBe(false);
  });
});

describe('export query schemas', () => {
  const query = {
    from: '2026-11-01',
    to: '2026-11-30',
    blocks: 'management.closes, management.vat,management.closes',
  };

  it('reads the comma lists and the switches', () => {
    expect(ExportPreviewQuerySchema.parse(query)).toEqual({
      ...query,
      blocks: ['management.closes', 'management.vat'],
      invoicesInSummary: false,
    });
    expect(
      ExportFileQuerySchema.parse({ ...query, formats: 'xlsx,pdf', splitByMonth: 'true' }),
    ).toMatchObject({ formats: ['xlsx', 'pdf'], splitByMonth: true });
  });

  it('refuses unknown blocks, no blocks and long periods', () => {
    expect(
      ExportPreviewQuerySchema.safeParse({ ...query, blocks: 'management.nope' }).success,
    ).toBe(false);
    expect(ExportPreviewQuerySchema.safeParse({ ...query, blocks: '' }).success).toBe(false);
    expect(ExportPreviewQuerySchema.safeParse({ ...query, to: '2027-12-31' }).success).toBe(false);
    expect(ExportFileQuerySchema.safeParse({ ...query, formats: 'docx' }).success).toBe(false);
  });
});
