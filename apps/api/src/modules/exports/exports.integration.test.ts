import {
  DEFAULT_TIME_ZONE,
  nextNumber,
  numberingYear,
  ticketNumberLabel,
  todayIn,
  type ExportPreview,
  type Product,
} from '@rayrecords/shared';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../../test/harness';

const h = await createHarness();

describe.skipIf(!h)('exports (integration)', () => {
  const { call } = h ?? ({} as Harness);
  const today = todayIn(DEFAULT_TIME_ZONE);
  const period = `from=${today}&to=${today}`;
  const customer = { name: 'Ana Pérez', taxId: '12345678Z', address: 'Calle Mayor 1' };
  /** The number printed on the ticket made in that place this year. */
  const label = (place: number) => ticketNumberLabel(nextNumber(null, numberingYear()) + place - 1);
  let product: Product;

  const download = (query: string) =>
    h!.app.inject({
      method: 'GET',
      url: `/api/exports/file?${period}&${query}`,
      headers: { cookie: h!.cookie },
    });

  beforeAll(async () => {
    product = await h!.createProduct('Disco', 100, 1210);
    await h!.sell(product.id, 1);
    await h!.sell(product.id, 2, { payment: 'card', customer });
    await h!.closeTill();
    // Sold after the close: still in the open till.
    await h!.sell(product.id, 1);
  });

  afterAll(async () => {
    await h?.close();
  });

  it('previews the figures, the check and the first rows of each block', async () => {
    const res = await call(
      'GET',
      `/exports/preview?${period}&blocks=management.closes,management.vat,management.invoices,management.tickets`,
    );
    expect(res.status).toBe(200);
    const preview = res.body as ExportPreview;
    expect(preview.services.map(({ service }) => service)).toEqual(['management']);
    const { figures, checks, blocks } = preview.services[0]!;
    expect(Object.fromEntries(figures.map((f) => [f.label, f.value]))).toEqual({
      Cierres: 1,
      Tickets: 2,
      Facturas: 1,
      Ventas: 4 * 1210,
      'De ello, facturado': 2 * 1210,
      'Cuota de IVA': 4 * 210,
    });
    expect(checks).toEqual([
      expect.objectContaining({ ok: false, detail: expect.stringContaining('sin cerrar') }),
    ]);

    const [closes, vat, invoices, tickets] = blocks;
    expect(closes!.columns.map((c) => c.label)).toContain('De ello, facturado');
    const invoicedAt = closes!.columns.findIndex((c) => c.label === 'De ello, facturado');
    expect(closes!.rows[0]![invoicedAt]).toBe(2 * 1210);
    // The summary leaves the invoice out: the two plain tickets.
    expect(vat!.rows).toEqual([
      [expect.any(String), label(1), label(3), 2, '21 %', 2000, 420, 2420],
    ]);
    expect(invoices!.rows).toEqual([
      [
        label(2),
        expect.any(String),
        'Ana Pérez',
        '12345678Z',
        'Calle Mayor 1',
        '21 %',
        2000,
        420,
        2420,
        null,
      ],
    ]);
    expect(tickets!.rowCount).toBe(3);
    expect(tickets!.footer[0]![1]).toBe('3 tickets');
  });

  it('puts the invoices in the summary when asked', async () => {
    const res = await call(
      'GET',
      `/exports/preview?${period}&blocks=management.vat&invoicesInSummary=true`,
    );
    expect((res.body as ExportPreview).services[0]!.blocks[0]!.rows[0]![3]).toBe(3);
  });

  it('downloads one workbook with a sheet per block', async () => {
    const res = await download('blocks=management.closes,management.invoices&formats=xlsx');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toContain(`gestion-${today.slice(0, 7)}`);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(res.rawPayload as unknown as ArrayBuffer);
    expect(book.worksheets.map((s) => s.name)).toEqual([
      'Resumen',
      'Cierres de caja',
      'Facturas emitidas',
    ]);
    expect(book.getWorksheet('Facturas emitidas')!.getRow(5).getCell(3).value).toBe('Ana Pérez');
  });

  it('downloads a PDF, and a ZIP when both formats are asked', async () => {
    const pdf = await download('blocks=management.closes&formats=pdf');
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');

    const zip = await download('blocks=management.vat&formats=xlsx,pdf');
    expect(zip.headers['content-type']).toBe('application/zip');
    expect(zip.headers['content-disposition']).toMatch(/gestion-.*\.zip"$/);
    const text = zip.rawPayload.toString('latin1');
    expect(text).toContain('gestion-iva-');
    expect(text).toContain('.pdf');
  });

  it('joins the blocks of several services, each with its own figures', async () => {
    const blocks = 'blocks=appointments.list,management.vat';
    const { services } = (await call('GET', `/exports/preview?${period}&${blocks}`))
      .body as ExportPreview;
    expect(services.map((s) => [s.service, s.blocks.map((b) => b.id)])).toEqual([
      ['management', ['management.vat']],
      ['appointments', ['appointments.list']],
    ]);
    expect(services[1]!.figures[0]).toEqual({ label: 'Citas', kind: 'int', value: 0 });

    const res = await download(`${blocks}&formats=xlsx`);
    expect(res.headers['content-disposition']).toContain(`negocio-${today.slice(0, 7)}`);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(res.rawPayload as unknown as ArrayBuffer);
    expect(book.worksheets.map((s) => s.name)).toEqual([
      'Resumen',
      'Resumen de ventas por IVA',
      'Citas',
    ]);
    expect(book.getWorksheet('Resumen')!.getCell('A2').value).toContain('Gestión y Citas · ');
  });

  it('refuses a bad format and a long period', async () => {
    const format = await download('blocks=management.vat&formats=docx');
    expect(format.statusCode).toBe(400);
    const long = await call(
      'GET',
      '/exports/preview?from=2024-01-01&to=2025-12-31&blocks=management.vat',
    );
    expect(long.status).toBe(400);
  });

  it('refuses the whole selection when one block is of a service the user lacks', async () => {
    const user = await h!.createUser('solo-citas', undefined, { services: ['appointments'] });
    const own = await user.call('GET', `/exports/preview?${period}&blocks=appointments.list`);
    expect(own.status).toBe(200);
    for (const path of ['preview?', 'file?formats=csv&']) {
      const res = await user.call(
        'GET',
        `/exports/${path}${period}&blocks=appointments.list,management.vat`,
      );
      expect(res.status).toBe(403);
    }
  });

  it('keeps users without management out', async () => {
    const user = await h!.createUser('solo-sala', undefined, { services: ['restaurant'] });
    const res = await user.call('GET', `/exports/preview?${period}&blocks=management.vat`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('service_forbidden');
  });
});
