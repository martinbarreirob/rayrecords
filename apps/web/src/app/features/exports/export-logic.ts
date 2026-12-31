import {
  EXPORT_BLOCK_IDS,
  EXPORT_FORMATS,
  QUARTER_ORDINALS,
  exportMonths,
  monthEndOf,
  type ExportBlockDef,
  type ExportBlockId,
  type ExportCell,
  type ExportCellKind,
  type ExportFormat,
} from '@rayrecords/shared';
import { formatCents, formatDate, formatSignedCents } from '../../core/format';
import { readStored, writeStored } from '../../core/storage';

/*
 * The export screen, one for the whole business: which days, what was picked last time, and how a
 * cell of the preview reads. The catalogue of blocks and the packaging rule live in `shared`
 * (`data-export.ts`), so the screen names the file exactly as the server will.
 */

/* Which days. */

export type ExportPeriodKind = 'month' | 'quarter' | 'year' | 'range';

export const EXPORT_PERIODS: { id: ExportPeriodKind; label: string }[] = [
  { id: 'month', label: 'Mes' },
  { id: 'quarter', label: 'Trimestre' },
  { id: 'year', label: 'Año' },
  { id: 'range', label: 'Fechas' },
];

/** A period to pick: its key (`2026-11`, `2026-T4`, `2026`), its label and its days. */
export interface PeriodOption {
  key: string;
  label: string;
  from: string;
  to: string;
}

const MONTHS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const pad = (n: number) => String(n).padStart(2, '0');

/** The months up to the one of `today`, newest first. */
export function monthOptions(today: string, count = 24): PeriodOption[] {
  let year = Number(today.slice(0, 4));
  let month = Number(today.slice(5, 7));
  const options: PeriodOption[] = [];
  for (let i = 0; i < count; i++) {
    const from = `${year}-${pad(month)}-01`;
    options.push({
      key: `${year}-${pad(month)}`,
      label: `${MONTHS[month - 1]} ${year}`,
      from,
      to: monthEndOf(from),
    });
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return options;
}

/** The quarters up to the one of `today`, newest first. */
export function quarterOptions(today: string, count = 8): PeriodOption[] {
  let year = Number(today.slice(0, 4));
  let quarter = Math.ceil(Number(today.slice(5, 7)) / 3);
  const options: PeriodOption[] = [];
  for (let i = 0; i < count; i++) {
    const first = (quarter - 1) * 3 + 1;
    options.push({
      key: `${year}-T${quarter}`,
      label: `${QUARTER_ORDINALS[quarter - 1]} trimestre ${year}`,
      from: `${year}-${pad(first)}-01`,
      to: monthEndOf(`${year}-${pad(first + 2)}-01`),
    });
    quarter -= 1;
    if (quarter === 0) {
      quarter = 4;
      year -= 1;
    }
  }
  return options;
}

/** The years up to the one of `today`, newest first. */
export function yearOptions(today: string, count = 5): PeriodOption[] {
  const year = Number(today.slice(0, 4));
  return Array.from({ length: count }, (_, i) => ({
    key: String(year - i),
    label: `Año ${year - i}`,
    from: `${year - i}-01-01`,
    to: `${year - i}-12-31`,
  }));
}

/** «3 nov 2026 – 30 nov 2026»: a range of days for the preview's title. */
export function rangeLabel(from: string, to: string): string {
  return from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`;
}

/* What was picked: remembered, so the monthly export is open, check, download. */

export interface ExportChoice {
  periodKind: ExportPeriodKind;
  blocks: ExportBlockId[];
  formats: ExportFormat[];
  invoicesInSummary: boolean;
  splitByMonth: boolean;
}

const CHOICE_KEY = 'rayrecords.exports';
/** Where the choice of Gestión was kept when each service had its own screen. */
const OLD_CHOICE_KEY = 'rayrecords.exports.management';

/** What the screen starts with: the default ones of the blocks on offer, Excel, last month. */
export function defaultChoice(offered: readonly ExportBlockDef[]): ExportChoice {
  return {
    periodKind: 'month',
    blocks: offered.filter((block) => block.defaultOn).map((block) => block.id),
    formats: ['xlsx'],
    invoicesInSummary: false,
    splitByMonth: false,
  };
}

const PERIOD_KINDS = new Set<string>(EXPORT_PERIODS.map((period) => period.id));

/**
 * The last choice, read leniently: anything unknown (a block that no longer exists or is not on
 * offer, a format of another time) is dropped, and an empty list falls back to the default.
 */
export function readChoice(
  offered: readonly ExportBlockDef[],
  stored = readStored(CHOICE_KEY) ?? readStored(OLD_CHOICE_KEY),
): ExportChoice {
  const fallback = defaultChoice(offered);
  if (!stored) return fallback;
  try {
    const raw = JSON.parse(stored) as Partial<Record<keyof ExportChoice, unknown>>;
    const own = new Set<string>(offered.map((block) => block.id));
    const blocks = Array.isArray(raw.blocks)
      ? EXPORT_BLOCK_IDS.filter((id) => own.has(id) && (raw.blocks as unknown[]).includes(id))
      : [];
    const formats = Array.isArray(raw.formats)
      ? EXPORT_FORMATS.filter((format) => (raw.formats as unknown[]).includes(format))
      : [];
    return {
      periodKind:
        typeof raw.periodKind === 'string' && PERIOD_KINDS.has(raw.periodKind)
          ? (raw.periodKind as ExportPeriodKind)
          : fallback.periodKind,
      blocks: blocks.length ? blocks : fallback.blocks,
      formats: formats.length ? formats : fallback.formats,
      invoicesInSummary: raw.invoicesInSummary === true,
      splitByMonth: raw.splitByMonth === true,
    };
  } catch {
    return fallback;
  }
}

export function saveChoice(choice: ExportChoice): void {
  writeStored(CHOICE_KEY, JSON.stringify(choice));
}

/** `list` with `item` in or out, in the order of `order`. */
export function toggled<T>(list: readonly T[], item: T, on: boolean, order: readonly T[]): T[] {
  return order.filter((x) => (x === item ? on : list.includes(x)));
}

/** Whether the days span more than one month (the «Un archivo por mes» switch only then). */
export function spansMonths(from: string, to: string): boolean {
  return exportMonths(from, to).length > 1;
}

/** A cell as the preview shows it; the files write real numbers and dates. */
export function cellText(cell: ExportCell, kind: ExportCellKind | undefined): string {
  if (cell === null) return '';
  if (typeof cell === 'string') return cell;
  if (kind === 'int') return String(cell);
  return kind === 'signed' ? formatSignedCents(cell) : formatCents(cell);
}
