import { PassThrough, type Readable } from 'node:stream';
import { exportBlock, exportPlan, type ExportCell } from '@rayrecords/shared';
import ExcelJS from 'exceljs';
import { describe, expect, it, vi } from 'vitest';
import type { Collections } from '../../db/client';
import { exportStream } from './package';
import type { BlockTable, ExportHeading, ExportProvider, ExportSummary } from './types';
import { pdfSafe, writeCsv, writePdf, writeXlsx } from './writers';

async function collect(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

/** Writes into a stream and reads it whole, as a client would. */
async function written(write: (out: PassThrough) => Promise<void>): Promise<Buffer> {
  const out = new PassThrough();
  const [bytes] = await Promise.all([collect(out), write(out)]);
  return bytes;
}

async function* streamed(rows: ExportCell[][]): AsyncGenerator<ExportCell[]> {
  for (const row of rows) yield row;
}

const table = (
  rows: ExportCell[][] = [['03/11/2026', 'Disco «Ñu»', 2, 123456, -50]],
): BlockTable => ({
  id: 'management.closes',
  title: 'Cierres de caja',
  columns: [
    { label: 'Fecha', kind: 'date' },
    { label: 'Nota', kind: 'text' },
    { label: 'Tickets', kind: 'int' },
    { label: 'Total', kind: 'money' },
    { label: 'Arqueo', kind: 'signed' },
  ],
  rows: streamed(rows),
  rowCount: rows.length,
  footer: [['Total', null, 2, 123456, -50]],
});

const heading: ExportHeading = {
  business: { name: 'Discos Ray', taxId: 'B12345678', address: 'Calle Mayor 1\nMadrid' },
  services: 'Gestión',
  period: 'noviembre de 2026',
  generatedAt: new Date('2026-12-01T10:00:00Z'),
};

const summary: ExportSummary[] = [
  {
    service: 'management',
    figures: [
      { label: 'Cierres', kind: 'int', value: 1 },
      { label: 'Ventas', kind: 'money', value: 123456 },
    ],
    checks: [{ label: 'Cierres y tickets', ok: true, detail: 'Coinciden.' }],
  },
];

describe('export writers', () => {
  it('writes CSV for a Spanish spreadsheet, with a byte order mark', async () => {
    const text = (await written((out) => writeCsv(table(), out))).toString('utf8');
    expect(text).toBe(
      '﻿Fecha;Nota;Tickets;Total;Arqueo\r\n' +
        '03/11/2026;Disco «Ñu»;2;1234,56;-0,50\r\n' +
        'Total;;2;1234,56;-0,50\r\n',
    );
  });

  it('writes a workbook with «Resumen» and a sheet per block, amounts and dates as such', async () => {
    const bytes = await written((out) => writeXlsx([table()], heading, summary, out));
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes as unknown as ArrayBuffer);
    expect(book.worksheets.map((sheet) => sheet.name)).toEqual(['Resumen', 'Cierres de caja']);

    const resumen = book.getWorksheet('Resumen')!;
    expect(resumen.getCell('A1').value).toBe('Discos Ray · NIF B12345678');
    expect(resumen.getCell('A2').value).toBe('Gestión · noviembre de 2026');

    const sheet = book.getWorksheet('Cierres de caja')!;
    expect(sheet.getRow(4).values).toEqual([
      undefined,
      'Fecha',
      'Nota',
      'Tickets',
      'Total',
      'Arqueo',
    ]);
    const row = sheet.getRow(5);
    expect(row.getCell(1).value).toEqual(new Date(Date.UTC(2026, 10, 3)));
    expect(row.getCell(1).numFmt).toBe('dd/mm/yyyy');
    expect(row.getCell(2).value).toBe('Disco «Ñu»');
    expect(row.getCell(4).value).toBe(1234.56);
    expect(row.getCell(4).numFmt).toContain('€');
    expect(row.getCell(5).value).toBe(-0.5);
    expect(sheet.getRow(6).getCell(1).value).toBe('Total');
    expect(sheet.getRow(6).font?.bold).toBe(true);
  });

  it('says whose the figures are when there are several services', async () => {
    const both: ExportSummary[] = [
      ...summary,
      {
        service: 'appointments',
        figures: [{ label: 'Citas', kind: 'int', value: 7 }],
        checks: [],
      },
    ];
    const titles = async (parts: ExportSummary[]) => {
      const bytes = await written((out) => writeXlsx([table()], heading, parts, out));
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(bytes as unknown as ArrayBuffer);
      const found: unknown[] = [];
      book
        .getWorksheet('Resumen')!
        .getColumn(1)
        .eachCell((cell) => found.push(cell.value));
      return found.filter((value) => String(value).includes('Cifras del periodo'));
    };
    expect(await titles(summary)).toEqual(['Cifras del periodo']);
    expect(await titles(both)).toEqual([
      'Gestión · Cifras del periodo',
      'Citas · Cifras del periodo',
    ]);
  });

  it('writes a PDF that breaks long tables over pages', async () => {
    const many = Array.from({ length: 120 }, (_, i): ExportCell[] => [
      '03/11/2026',
      `Fila ${i + 1}`,
      i,
      i * 100,
      0,
    ]);
    const bytes = await written((out) => writePdf([table(many), table()], heading, summary, out));
    const text = bytes.toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    // The summary page, at least three pages of the long table and one of the short one.
    expect(text.match(/\/Type \/Page\b/g)!.length).toBeGreaterThanOrEqual(5);
  });
});

describe('PDF text', () => {
  it('writes what the fonts lack without its accent, and everything on one line', () => {
    expect(pdfSafe('Ștefan Łukasz · Peña, 12,50 €')).toBe('Stefan Lukasz · Peña, 12,50 €');
    expect(pdfSafe('Falta cambio\nAvisado')).toBe('Falta cambio Avisado');
    expect(pdfSafe('猫 😀')).toBe('? ?');
  });

  it('keeps a row per close when the notes have line breaks', async () => {
    const pages = async (note: string) => {
      const rows = Array.from({ length: 80 }, (): ExportCell[] => ['03/11/2026', note, 1, 100, 0]);
      const bytes = await written((out) => writePdf([table(rows)], heading, summary, out));
      return bytes.toString('latin1').match(/\/Type \/Page\b/g)!.length;
    };
    expect(await pages('a\nb\nc')).toBe(await pages('a b c'));
  });
});

describe('exportStream', () => {
  const provider: ExportProvider = {
    async open(_data, context) {
      return {
        figures: [],
        checks: [],
        async table(id) {
          return { ...table([[context.from, 'x', 1, 100, 0]]), id, title: exportBlock(id).label };
        },
      };
    },
  };
  const input = (formats: ('xlsx' | 'pdf' | 'csv')[], splitByMonth = false) => ({
    data: {} as Collections,
    providers: { management: provider },
    plan: exportPlan({
      from: '2026-10-01',
      to: '2026-11-30',
      blocks: ['management.closes', 'management.vat'],
      formats,
      splitByMonth,
    }),
    business: heading.business,
    context: { timeZone: 'Europe/Madrid', invoicesInSummary: false },
  });

  it('streams a single file as it is', async () => {
    const single = input(['xlsx']);
    expect(single.plan.zip).toBe(false);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load((await collect(exportStream(single))) as unknown as ArrayBuffer);
    expect(book.worksheets.map((sheet) => sheet.name)).toEqual([
      'Resumen',
      'Cierres de caja',
      'Resumen de ventas por IVA',
    ]);
  });

  it('zips a workbook and a PDF', async () => {
    const text = (await collect(exportStream(input(['xlsx', 'pdf'])))).toString('latin1');
    expect(text).toContain('gestion-2026-10-01_2026-11-30.xlsx');
    expect(text).toContain('gestion-2026-10-01_2026-11-30.pdf');
  });

  it('zips every part in order, a folder per month', async () => {
    const bytes = await collect(exportStream(input(['csv', 'pdf'], true)));
    const text = bytes.toString('latin1');
    expect(text.startsWith('PK')).toBe(true);
    const names = [
      '2026-10/gestion-2026-10.pdf',
      '2026-10/gestion-cierres-2026-10.csv',
      '2026-10/gestion-iva-2026-10.csv',
      '2026-11/gestion-2026-11.pdf',
      '2026-11/gestion-cierres-2026-11.csv',
      '2026-11/gestion-iva-2026-11.csv',
    ];
    for (const name of names) expect(text).toContain(name);
  });

  it('breaks the download when a part fails, instead of ending it short', async () => {
    const failing: ExportProvider = {
      open: async () => {
        throw new Error('boom');
      },
    };
    await expect(
      collect(exportStream({ ...input(['csv', 'pdf']), providers: { management: failing } })),
    ).rejects.toThrow('boom');
  });

  it('opens each period once for all its files', async () => {
    const open = vi.fn(provider.open);
    await collect(
      exportStream({
        ...input(['csv', 'pdf'], true),
        providers: { management: { ...provider, open } },
      }),
    );
    expect(open.mock.calls.map(([, context]) => context.from)).toEqual([
      '2026-10-01',
      '2026-11-01',
    ]);
  });

  it.each(['csv', 'xlsx', 'pdf'] as const)(
    'stops reading when a %s is cancelled',
    async (format) => {
      let read = 0;
      let closed = false;
      const endless: ExportProvider = {
        open: async () => ({
          figures: [],
          checks: [],
          table: async (id) => ({
            ...table(),
            id,
            rows: (async function* () {
              try {
                for (;;) {
                  if (++read % 100 === 0) await new Promise((resolve) => setImmediate(resolve));
                  yield ['03/11/2026', 'x', 1, 100, 0] as ExportCell[];
                }
              } finally {
                closed = true;
              }
            })(),
          }),
        }),
      };
      // Two formats make a ZIP: the part inside it has to stop too.
      for (const formats of [[format], [format, format === 'csv' ? 'pdf' : 'csv'] as const]) {
        closed = false;
        const out = exportStream({
          ...input([...formats]),
          providers: { management: endless },
        });
        out.on('error', () => undefined).resume();
        await vi.waitFor(() => expect(read).toBeGreaterThan(500), { timeout: 5000 });
        out.destroy();
        await vi.waitFor(() => expect(closed).toBe(true), { timeout: 5000 });
        read = 0;
      }
    },
  );
});
