import type { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import {
  SERVICE_LABELS,
  csvAmount,
  csvDate,
  toCsv,
  type ExportCell,
  type ExportCellKind,
  type ExportColumn,
} from '@rayrecords/shared';
import type ExcelJS from 'exceljs';
import type { BlockTable, ExportHeading, ExportSummary } from './types';

/*
 * The writers of the export module: each renders `BlockTable`s and knows nothing of what they hold.
 * They write as the rows come, so a long period never sits in memory, and stop when the stream is
 * destroyed (a cancelled download). ExcelJS and pdfkit are loaded when used: they would hold a good
 * part of the server's memory for something exported once a month. CSV takes one block; Excel and PDF take several (a sheet or a section each) plus the
 * figures and checks of the period.
 */

/** A title of the summary, saying whose it is only when there are several services. */
const titleOf = (title: string, { service }: ExportSummary, all: readonly ExportSummary[]) =>
  all.length > 1 ? `${SERVICE_LABELS[service]} · ${title}` : title;

async function put(out: Writable, chunk: string | Buffer): Promise<void> {
  if (out.write(chunk)) return;
  await new Promise<void>((resolve) => {
    const done = () => {
      out.off('drain', done).off('close', done);
      resolve();
    };
    out.once('drain', done).once('close', done);
  });
}

/** The rows, until `out` is gone. */
async function* allRows(table: BlockTable, out: Writable): AsyncGenerator<ExportCell[]> {
  for await (const row of table.rows) {
    if (out.destroyed) throw new Error('The export was cancelled');
    yield row;
  }
}

/* CSV ------------------------------------------------------------------------------------------ */

function csvCell(value: ExportCell, kind: ExportCellKind | undefined): string {
  if (value === null) return '';
  if (typeof value === 'string') return value;
  return kind === 'int' ? String(value) : csvAmount(value);
}

/** One block as CSV for a Spanish spreadsheet: `;`, decimal commas, UTF-8 with a byte order mark. */
export async function writeCsv(table: BlockTable, out: Writable): Promise<void> {
  const line = (cells: readonly ExportCell[]) =>
    `${toCsv([cells.map((cell, i) => csvCell(cell, table.columns[i]?.kind))])}\r\n`;
  await put(out, toCsv([table.columns.map((column) => column.label)], { bom: true }));
  for await (const row of allRows(table, out)) await put(out, line(row));
  for (const row of table.footer) await put(out, line(row));
  out.end();
}

/* Excel ---------------------------------------------------------------------------------------- */

const MONEY_FORMAT = '#,##0.00 "€"';
const SIGNED_FORMAT = '+#,##0.00 "€";-#,##0.00 "€";0.00 "€"';
const DATE_FORMAT = 'dd/mm/yyyy';

/** A `dd/mm/aaaa` cell as a date Excel can sort and filter; anything else stays text. */
function excelDate(text: string): Date | string {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  return match
    ? new Date(Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1])))
    : text;
}

function excelValue(value: ExportCell, kind: ExportCellKind | undefined): ExcelJS.CellValue {
  if (value === null) return null;
  if (typeof value === 'string') return kind === 'date' ? excelDate(value) : value;
  return kind === 'money' || kind === 'signed' ? value / 100 : value;
}

const EXCEL_WIDTHS: Record<ExportCellKind, number> = {
  text: 14,
  date: 12,
  int: 9,
  money: 13,
  signed: 13,
};

function columnWidth(column: ExportColumn): number {
  if (column.wide) return 30;
  return Math.max(EXCEL_WIDTHS[column.kind], column.label.length + 3);
}

/** A sheet name Excel accepts: at most 31 characters, none of `[]:*?/\`. */
function sheetName(title: string): string {
  return title.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31);
}

function headingLines(heading: ExportHeading): string[] {
  const { business } = heading;
  const who = [business.name, business.taxId && `NIF ${business.taxId}`]
    .filter(Boolean)
    .join(' · ');
  return [who || 'Sin datos del negocio', `${heading.services} · ${heading.period}`];
}

/**
 * The blocks as one workbook: «Resumen» first (the figures, the checks and what each sheet holds),
 * then a sheet per block with the heading, the frozen column titles, the rows and the totals.
 */
export async function writeXlsx(
  tables: readonly BlockTable[],
  heading: ExportHeading,
  summary: readonly ExportSummary[],
  out: Writable,
): Promise<void> {
  const { default: Excel } = await import('exceljs');
  const book = new Excel.stream.xlsx.WorkbookWriter({
    stream: out,
    useStyles: true,
    useSharedStrings: false,
  });
  book.creator = heading.business.name || 'RayRecords';
  book.created = heading.generatedAt;

  const lines = headingLines(heading);
  const resumen = book.addWorksheet('Resumen');
  resumen.columns = [{ width: 26 }, { width: 16 }, { width: 90 }];
  resumen.addRow([lines[0]]).font = { bold: true, size: 13 };
  resumen.addRow([lines[1]]);
  resumen.addRow([`Generado el ${csvDate(heading.generatedAt).join(' ')}`]).font = { italic: true };
  resumen.addRow([]);
  for (const part of summary) {
    resumen.addRow([titleOf('Cifras del periodo', part, summary)]).font = { bold: true };
    for (const figure of part.figures) {
      const row = resumen.addRow([
        figure.label,
        figure.kind === 'money' ? figure.value / 100 : figure.value,
      ]);
      if (figure.kind === 'money') row.getCell(2).numFmt = MONEY_FORMAT;
    }
    resumen.addRow([]);
    resumen.addRow([titleOf('Comprobaciones', part, summary)]).font = { bold: true };
    for (const check of part.checks) {
      resumen.addRow([check.label, check.ok ? 'Correcto' : 'Revisar', check.detail]);
    }
    resumen.addRow([]);
  }
  resumen.addRow(['Contenido']).font = { bold: true };
  for (const table of tables) resumen.addRow([table.title, table.rowCount, 'filas']);
  resumen.commit();

  const names = new Set(['Resumen']);
  for (const table of tables) {
    let name = sheetName(table.title);
    for (let n = 2; names.has(name); n++) name = `${sheetName(table.title).slice(0, 27)} (${n})`;
    names.add(name);
    const sheet = book.addWorksheet(name, {
      views: [{ state: 'frozen', ySplit: 4 }],
    });
    sheet.columns = table.columns.map((column) => ({ width: columnWidth(column) }));
    sheet.addRow([lines[0]]).font = { bold: true };
    sheet.addRow([`${table.title} · ${heading.period}`]);
    sheet.addRow([]);
    const head = sheet.addRow(table.columns.map((column) => column.label));
    head.font = { bold: true };
    head.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } };
      cell.border = { bottom: { style: 'thin' } };
    });
    head.commit();
    const write = (cells: readonly ExportCell[], total: boolean) => {
      const row = sheet.addRow(cells.map((cell, i) => excelValue(cell, table.columns[i]?.kind)));
      table.columns.forEach((column, i) => {
        const cell = row.getCell(i + 1);
        if (column.kind === 'money') cell.numFmt = MONEY_FORMAT;
        else if (column.kind === 'signed') cell.numFmt = SIGNED_FORMAT;
        else if (column.kind === 'date') cell.numFmt = DATE_FORMAT;
        if (total) cell.border = { top: { style: 'thin' } };
      });
      if (total) row.font = { bold: true };
      row.commit();
    };
    for await (const cells of allRows(table, out)) write(cells, false);
    table.footer.forEach((cells, i) => write(cells, i === 0));
    sheet.commit();
  }
  await book.commit();
}

/* PDF ------------------------------------------------------------------------------------------ */

const AMOUNT = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: 'always',
});

/** What the PDF's standard fonts can draw besides Latin-1 (Windows-1252). */
const WIN_ANSI = /[\x20-\x7e\xa1-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/;

/** Letters with no accent to take off. */
const PLAIN_LETTERS: Readonly<Record<string, string>> = {
  Ł: 'L',
  ł: 'l',
  Đ: 'D',
  đ: 'd',
  ı: 'i',
};

/**
 * `text` as the PDF can draw it, on one line (pdfkit breaks at a line break even when told not to):
 * a letter its fonts lack goes without its accent («Ștefan» is «Stefan»), or is «?».
 */
export function pdfSafe(text: string): string {
  return Array.from(text.normalize('NFC').replace(/\s+/g, ' '), (char) => {
    if (WIN_ANSI.test(char)) return char;
    const plain = PLAIN_LETTERS[char] ?? char.normalize('NFD').replace(/\p{M}/gu, '');
    return WIN_ANSI.test(plain) ? plain : '?';
  }).join('');
}

function pdfText(value: ExportCell, kind: ExportCellKind | undefined): string {
  if (value === null) return '';
  if (typeof value === 'string') return pdfSafe(value);
  if (kind === 'int') return String(value);
  const amount = AMOUNT.format(value / 100);
  return kind === 'signed' && value > 0 ? `+${amount}` : amount;
}

/** What a typical cell of each kind measures, to size the columns before the rows come. */
const PDF_SAMPLES: Record<ExportCellKind, string> = {
  text: 'Texto corto',
  date: '00/00/0000',
  int: '0000',
  money: '-00.000,00',
  signed: '+00.000,00',
};

const PAGE = { size: 'A4', layout: 'landscape', margin: 32 } as const;
const FONT_SIZE = 7.5;
const MIN_FONT_SIZE = 6;
const ROW_HEIGHT = 13;
const HEAD_HEIGHT = 22;
const INK = '#111111';
const MUTED = '#555555';
const RULE = '#bbbbbb';
const HEAD_FILL = '#ededed';

type Pdf = PDFKit.PDFDocument;

/** `text` cut with «…» to fit `width` at the current font. */
function fit(doc: Pdf, text: string, width: number): string {
  if (doc.widthOfString(text) <= width) return text;
  let cut = text;
  while (cut.length > 1 && doc.widthOfString(`${cut}…`) > width) cut = cut.slice(0, -1);
  return `${cut}…`;
}

/**
 * The width of each column: what its title (on two lines at most), its totals and a typical value
 * need; the room left goes to the wide text columns, and when the columns do not fit they are all
 * narrowed in proportion (cells are then cut with «…»).
 */
function columnWidths(
  doc: Pdf,
  table: BlockTable,
  width: number,
): { widths: number[]; fontSize: number } {
  const needsAt = (size: number) => {
    const pad = size * 0.8;
    return table.columns.map((column, i) => {
      doc.font('Helvetica-Bold').fontSize(size);
      const words = column.label.split(' ').map((word) => doc.widthOfString(word));
      const head = Math.max(...words, doc.widthOfString(column.label) / 2);
      const foot = Math.max(
        0,
        ...table.footer.map((row) => doc.widthOfString(pdfText(row[i] ?? null, column.kind))),
      );
      doc.font('Helvetica');
      const sample = column.wide ? size * 14 : doc.widthOfString(PDF_SAMPLES[column.kind]);
      return Math.max(head, foot, sample) + pad;
    });
  };
  // A wide table takes a smaller type before anything is cut, down to what still reads on paper.
  let fontSize = FONT_SIZE;
  let needs = needsAt(fontSize);
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  while (sum(needs) > width && fontSize > MIN_FONT_SIZE) {
    fontSize -= 0.25;
    needs = needsAt(fontSize);
  }
  const total = sum(needs);
  if (total >= width) return { widths: needs.map((need) => (need / total) * width), fontSize };
  // Room to spare goes to names, addresses and notes; a table without them stays as narrow as
  // its contents rather than spreading a few figures over the page.
  const wide = table.columns.map((column, i) => (column.wide ? i : -1)).filter((i) => i >= 0);
  if (!wide.length) return { widths: needs, fontSize };
  const share = (width - total) / wide.length;
  return { widths: needs.map((need, i) => (wide.includes(i) ? need + share : need)), fontSize };
}

/** A table drawn row by row; a row that does not fit starts a page and repeats the titles. */
async function pdfTable(doc: Pdf, table: BlockTable, out: Writable): Promise<void> {
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const { widths, fontSize } = columnWidths(doc, table, width);
  const tableWidth = widths.reduce((a, b) => a + b, 0);
  const bottom = () => doc.page.height - doc.page.margins.bottom - ROW_HEIGHT;

  const row = (cells: readonly ExportCell[], style: 'head' | 'body' | 'total') => {
    if (doc.y > bottom()) {
      doc.addPage();
      row(
        table.columns.map((c) => c.label),
        'head',
      );
    }
    const y = doc.y;
    const height = style === 'head' ? HEAD_HEIGHT : ROW_HEIGHT;
    if (style === 'head') doc.rect(left, y, tableWidth, height).fill(HEAD_FILL);
    doc
      .font(style === 'body' ? 'Helvetica' : 'Helvetica-Bold')
      .fontSize(fontSize)
      .fillColor(INK);
    let x = left;
    cells.forEach((cell, i) => {
      const column = table.columns[i];
      const text = style === 'head' ? String(cell ?? '') : pdfText(cell, column?.kind);
      const numeric = column && column.kind !== 'text' && column.kind !== 'date';
      const inner = widths[i]! - 4;
      const align = numeric ? 'right' : 'left';
      if (style === 'head') {
        // Titles may take two lines, so a narrow column keeps its whole name.
        doc.text(text, x + 2, y + 3, {
          width: inner,
          height: HEAD_HEIGHT - 4,
          align,
          ellipsis: true,
        });
      } else {
        doc.text(fit(doc, text, inner), x + 2, y + 3.5, { width: inner, align, lineBreak: false });
      }
      x += widths[i]!;
    });
    const rule = style === 'body' ? 0.3 : 0.8;
    doc
      .moveTo(left, y + height)
      .lineTo(left + tableWidth, y + height)
      .lineWidth(rule)
      .strokeColor(RULE)
      .stroke();
    doc.x = left;
    doc.y = y + height;
  };

  row(
    table.columns.map((c) => c.label),
    'head',
  );
  let count = 0;
  for await (const cells of allRows(table, out)) {
    row(cells, 'body');
    // Drawing is slow: give way often, so the till is not kept waiting.
    if (++count % 50 === 0) await new Promise((resolve) => setImmediate(resolve));
  }
  table.footer.forEach((cells) => row(cells, 'total'));
  if (!count) {
    doc.moveDown(0.5).font('Helvetica').fontSize(9).fillColor(MUTED).text('Nada en este periodo.');
  }
}

/**
 * The blocks as one PDF, landscape A4: the heading, the figures and checks of the period, then a
 * section per block starting on its own page. Every page carries its number and the period.
 */
export async function writePdf(
  tables: readonly BlockTable[],
  heading: ExportHeading,
  summary: readonly ExportSummary[],
  out: Writable,
): Promise<void> {
  const { default: PDFDocument } = await import('pdfkit');
  const doc = new PDFDocument({
    ...PAGE,
    info: { Title: `${heading.services} · ${heading.period}`, Author: heading.business.name },
  });
  doc.pipe(out);
  const lines = headingLines(heading).map(pdfSafe);
  let page = 1;
  const pageFoot = () => {
    const { margins } = doc.page;
    const y = doc.page.height - margins.bottom + 10;
    const keep = { x: doc.x, y: doc.y, bottom: margins.bottom };
    // Writing under the bottom margin would make pdfkit start a page: lift it for this line.
    margins.bottom = 0;
    doc
      .font('Helvetica')
      .fontSize(7)
      .fillColor(MUTED)
      .text(`${lines[0]} · ${lines[1]} · Página ${page}`, margins.left, y, {
        width: doc.page.width - margins.left - margins.right,
        align: 'right',
        lineBreak: false,
      });
    margins.bottom = keep.bottom;
    doc.x = keep.x;
    doc.y = keep.y;
  };
  pageFoot();
  doc.on('pageAdded', () => {
    page += 1;
    pageFoot();
  });

  doc.font('Helvetica-Bold').fontSize(15).fillColor(INK).text(lines[0]!);
  const address = pdfSafe(
    heading.business.address.replace(/\s*\n\s*/g, ' · ').replace(/[*_#>`]/g, ''),
  );
  if (address) doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(address);
  doc
    .moveDown(0.4)
    .font('Helvetica')
    .fontSize(11)
    .fillColor(INK)
    .text(`Exportación de ${heading.services} · ${heading.period}`);
  doc
    .fontSize(8)
    .fillColor(MUTED)
    .text(`Generado el ${csvDate(heading.generatedAt).join(' ')}. Importes en euros.`);

  for (const part of summary) {
    doc.moveDown(1).font('Helvetica-Bold').fontSize(10).fillColor(INK);
    doc.text(titleOf('Cifras del periodo', part, summary));
    doc.moveDown(0.3).font('Helvetica').fontSize(9);
    for (const figure of part.figures) {
      const value =
        figure.kind === 'money' ? `${AMOUNT.format(figure.value / 100)} €` : String(figure.value);
      doc.text(`${figure.label}: ${value}`);
    }
    if (!part.checks.length) continue;
    doc.moveDown(0.8).font('Helvetica-Bold').fontSize(10);
    doc.text(titleOf('Comprobaciones', part, summary));
    doc.moveDown(0.3).font('Helvetica').fontSize(9);
    for (const check of part.checks) {
      doc.text(`${check.ok ? 'Correcto' : 'Revisar'} · ${check.label}. ${check.detail}`);
    }
  }
  doc.moveDown(0.8).font('Helvetica-Bold').fontSize(10).text('Contenido');
  doc.moveDown(0.3).font('Helvetica').fontSize(9);
  for (const table of tables) doc.text(`${table.title}: ${table.rowCount} filas`);

  for (const table of tables) {
    doc.addPage();
    doc.font('Helvetica-Bold').fontSize(12).fillColor(INK).text(table.title);
    doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(heading.period).moveDown(0.6);
    await pdfTable(doc, table, out);
  }
  const done = finished(out, { readable: false });
  doc.end();
  await done;
}
