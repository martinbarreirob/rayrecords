import { MONTH_NAMES, addDays, daysBetween, isValidDateOnly } from './dates';
import { SERVICE_IDS, type SectionId, type ServiceId } from './services';

/*
 * The export module, one for the whole business: what a table looks like, which blocks each service
 * offers, the formats, how a selection is packed (one file or a ZIP) and the file names. No Zod
 * here, so the web reads the catalogue without pulling Zod into its bundle; the request schema is
 * in `schemas/data-export.ts`. See docs/EXPORTS.md.
 */

/** The formats an export is written in. */
export const EXPORT_FORMATS = ['xlsx', 'pdf', 'csv'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const EXPORT_FORMAT_LABELS: Readonly<Record<ExportFormat, string>> = {
  xlsx: 'Excel',
  pdf: 'PDF',
  csv: 'CSV',
};

/**
 * How a cell reads: text as it is, a date (`dd/mm/aaaa` text, a real date in Excel), a count, an
 * amount in cents, or an amount with its sign.
 */
export type ExportCellKind = 'text' | 'date' | 'int' | 'money' | 'signed';

export interface ExportColumn {
  label: string;
  kind: ExportCellKind;
  /** Holds names, addresses or notes: it gets the room to spare in Excel and PDF. */
  wide?: boolean;
}

/** A cell: text for `text` and `date` columns, a number (cents for amounts) for the rest. */
export type ExportCell = string | number | null;

/** A block as a table: every writer (CSV, Excel, PDF) renders this shape and nothing else. */
export interface ExportTable {
  columns: ExportColumn[];
  rows: ExportCell[][];
  /** Total rows under the table. */
  footer: ExportCell[][];
}

/** Options a block may take, shown under its tick. */
export const EXPORT_OPTION_IDS = ['invoicesInSummary'] as const;
export type ExportOptionId = (typeof EXPORT_OPTION_IDS)[number];

export const EXPORT_OPTIONS: Readonly<Record<ExportOptionId, { label: string; hint: string }>> = {
  invoicesInSummary: {
    label: 'Incluir las facturas en el resumen',
    hint: 'Da el IVA completo de cada día; las facturas siguen saliendo aparte.',
  },
};

/** Every block of every service. A new service adds its ids here and its provider in the API. */
export const EXPORT_BLOCK_IDS = [
  'management.closes',
  'management.vat',
  'management.invoices',
  'management.tickets',
  'appointments.list',
  'appointments.services',
  'appointments.clients',
] as const;
export type ExportBlockId = (typeof EXPORT_BLOCK_IDS)[number];

export interface ExportBlockDef {
  id: ExportBlockId;
  service: ServiceId;
  /** The section that gives the block: whoever has it may export it, and nobody else. */
  section: SectionId;
  /** As the screen, the sheet and the PDF section name it. */
  label: string;
  /** The word of the block in a file name: «cierres». */
  fileWord: string;
  /** One line under its tick. */
  hint: string;
  /** Ticked when the screen opens for the first time. */
  defaultOn: boolean;
  options?: readonly ExportOptionId[];
}

export const EXPORT_BLOCKS: readonly ExportBlockDef[] = [
  {
    id: 'management.closes',
    service: 'management',
    section: 'management.exports',
    label: 'Cierres de caja',
    fileWord: 'cierres',
    hint: 'Un cierre por fila, con todo lo que entró en caja y lo facturado aparte.',
    defaultOn: true,
  },
  {
    id: 'management.vat',
    service: 'management',
    section: 'management.exports',
    label: 'Resumen de ventas por IVA',
    fileWord: 'iva',
    hint: 'Por día y tipo: primer y último ticket, base, cuota y total. Sin las facturas.',
    defaultOn: true,
    options: ['invoicesInSummary'],
  },
  {
    id: 'management.invoices',
    service: 'management',
    section: 'management.exports',
    label: 'Facturas emitidas',
    fileWord: 'facturas',
    hint: 'Una a una, con el cliente; las rectificativas restan.',
    defaultOn: true,
  },
  {
    id: 'management.tickets',
    service: 'management',
    section: 'management.exports',
    label: 'Detalle de tickets',
    fileWord: 'tickets',
    hint: 'Cada ticket con su cierre, forma de pago e IVA. Para revisiones.',
    defaultOn: false,
  },
  {
    id: 'appointments.list',
    service: 'appointments',
    section: 'appointments.exports',
    label: 'Citas',
    fileWord: 'citas',
    hint: 'Una por fila, con su cliente, servicio, precio y estado.',
    defaultOn: true,
  },
  {
    id: 'appointments.services',
    service: 'appointments',
    section: 'appointments.exports',
    label: 'Ingresos por servicio',
    fileWord: 'servicios',
    hint: 'Atendidas, faltas y cancelaciones de cada uno, con el precio de las atendidas.',
    defaultOn: true,
  },
  {
    id: 'appointments.clients',
    service: 'appointments',
    section: 'appointments.exports',
    label: 'Clientes',
    fileWord: 'clientes',
    hint: 'Quién tuvo cita en esos días, con su contacto y sus visitas.',
    defaultOn: false,
  },
];

const BLOCKS_BY_ID = new Map(EXPORT_BLOCKS.map((block) => [block.id, block]));

export function exportBlock(id: ExportBlockId): ExportBlockDef {
  return BLOCKS_BY_ID.get(id)!;
}

/** The blocks an account may export: those of the sections it has, in catalogue order. */
export function exportBlocksFor(sections: readonly SectionId[]): ExportBlockDef[] {
  return EXPORT_BLOCKS.filter((block) => sections.includes(block.section));
}

/** The services some blocks belong to, in the order of the app. */
export function exportServicesOf(blocks: readonly ExportBlockId[]): ServiceId[] {
  return SERVICE_IDS.filter((service) => blocks.some((id) => exportBlock(id).service === service));
}

/** The word of a service in a file name. */
export const EXPORT_SERVICE_WORDS: Readonly<Record<ServiceId, string>> = {
  personal: 'personal',
  management: 'gestion',
  restaurant: 'restauracion',
  appointments: 'citas',
};

/** The word of a file that joins several services. */
const EXPORT_BUSINESS_WORD = 'negocio';

/** The most days one export spans, so it is generated on the spot (longer ones: phase 3). */
export const MAX_EXPORT_DAYS = 366;

/** A month of a period: its key (`2026-11`) and its days, clipped to the period. */
export interface ExportMonth {
  key: string;
  from: string;
  to: string;
}

/** The last day of the month of `date`. */
export function monthEndOf(date: string): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const next =
    month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
  return addDays(next, -1);
}

/** The months the days `from` to `to` touch, oldest first, each clipped to those days. */
export function exportMonths(from: string, to: string): ExportMonth[] {
  const months: ExportMonth[] = [];
  let start = from;
  while (start <= to) {
    const end = monthEndOf(start);
    months.push({ key: start.slice(0, 7), from: start, to: end < to ? end : to });
    start = addDays(end, 1);
  }
  return months;
}

/** Why the days cannot be exported, or `null`. */
export function exportPeriodProblem(from: string, to: string): string | null {
  if (!isValidDateOnly(from) || !isValidDateOnly(to)) return 'Las fechas no son válidas';
  if (from > to) return 'La primera fecha va antes que la segunda';
  if (daysBetween(from, to) > MAX_EXPORT_DAYS) return 'Como mucho, un año de una vez';
  return null;
}

/**
 * The name of a period in file names: `2026-11` for a whole month, `2026-T4` for a quarter, `2026`
 * for a year, else `from_to`.
 */
export function exportPeriodKey(from: string, to: string): string {
  const year = from.slice(0, 4);
  const firstOfMonth = from.endsWith('-01');
  if (firstOfMonth && to === monthEndOf(from)) return from.slice(0, 7);
  const month = Number(from.slice(5, 7));
  if (firstOfMonth && to.slice(0, 4) === year) {
    if (month === 1 && to === `${year}-12-31`) return year;
    const quarterEnd = monthEndOf(`${year}-${String(month + 2).padStart(2, '0')}-01`);
    if ((month - 1) % 3 === 0 && to === quarterEnd) return `${year}-T${(month + 2) / 3}`;
  }
  return `${from}_${to}`;
}

/** What is downloaded: what was picked, as the packaging rule reads it. */
export interface ExportSelection {
  from: string;
  to: string;
  blocks: readonly ExportBlockId[];
  formats: readonly ExportFormat[];
  /** A folder per month, when the period spans several. */
  splitByMonth: boolean;
}

/** One file of an export: its path (inside the ZIP, if any), its format and what it holds. */
export interface ExportPart {
  path: string;
  format: ExportFormat;
  blocks: ExportBlockId[];
  from: string;
  to: string;
}

/** How a selection is downloaded: one file, or a ZIP of several, with the name it gets. */
export interface ExportPlan {
  fileName: string;
  zip: boolean;
  parts: ExportPart[];
}

/** How a file of `blocks` starts: the word of their service, or that of the business for several. */
function originWord(blocks: readonly ExportBlockId[]): string {
  const [service, ...others] = exportServicesOf(blocks);
  return service && !others.length ? EXPORT_SERVICE_WORDS[service] : EXPORT_BUSINESS_WORD;
}

function partName(blocks: readonly ExportBlockId[], period: string, format: ExportFormat) {
  const words = blocks.length === 1 ? `-${exportBlock(blocks[0]!).fileWord}` : '';
  return `${originWord(blocks)}${words}-${period}.${format}`;
}

/**
 * The packaging rule (docs/EXPORTS.md §1.2): Excel and PDF put every block in one file (a sheet or
 * a section each), CSV takes one file per block. One file alone is downloaded as it is; several,
 * as a ZIP, with a folder per month when the period is split.
 */
export function exportPlan(selection: ExportSelection): ExportPlan {
  const { from, to, formats } = selection;
  const blocks = EXPORT_BLOCK_IDS.filter((id) => selection.blocks.includes(id));
  const months = exportMonths(from, to);
  const split = selection.splitByMonth && months.length > 1;
  const periods = split ? months : [{ key: exportPeriodKey(from, to), from, to }];
  const parts: ExportPart[] = [];
  for (const period of periods) {
    const folder = split ? `${period.key}/` : '';
    for (const format of EXPORT_FORMATS.filter((f) => formats.includes(f))) {
      const groups = format === 'csv' ? blocks.map((id) => [id]) : [blocks];
      for (const group of groups) {
        parts.push({
          path: `${folder}${partName(group, period.key, format)}`,
          format,
          blocks: group,
          from: period.from,
          to: period.to,
        });
      }
    }
  }
  const zip = parts.length > 1;
  const fileName = zip
    ? `${originWord(blocks)}-${exportPeriodKey(from, to)}.zip`
    : (parts[0]?.path ?? '');
  return { fileName, zip, parts };
}

export const QUARTER_ORDINALS = ['1.er', '2.º', '3.er', '4.º'];

/**
 * The period as the documents head it: «noviembre de 2026», «4.º trimestre de 2026», «año 2026»,
 * or «del 3/11/2026 al 30/11/2026».
 */
export function exportPeriodLabel(from: string, to: string): string {
  const key = exportPeriodKey(from, to);
  if (/^\d{4}$/.test(key)) return `año ${key}`;
  const quarter = /^(\d{4})-T(\d)$/.exec(key);
  if (quarter) return `${QUARTER_ORDINALS[Number(quarter[2]) - 1]} trimestre de ${quarter[1]}`;
  if (/^\d{4}-\d{2}$/.test(key))
    return `${MONTH_NAMES[Number(key.slice(5)) - 1]} de ${key.slice(0, 4)}`;
  const day = (date: string) =>
    `${Number(date.slice(8))}/${Number(date.slice(5, 7))}/${date.slice(0, 4)}`;
  return from === to ? `el ${day(from)}` : `del ${day(from)} al ${day(to)}`;
}

/** What the web asks the API for: the preview (no formats) or the file. */
export interface ExportRequest {
  from: string;
  to: string;
  blocks: readonly ExportBlockId[];
  invoicesInSummary: boolean;
  formats?: readonly ExportFormat[];
  splitByMonth?: boolean;
}
