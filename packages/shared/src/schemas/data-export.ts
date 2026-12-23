import { z } from 'zod';
import {
  EXPORT_BLOCK_IDS,
  EXPORT_FORMATS,
  exportBlock,
  exportPeriodProblem,
  type ExportBlockId,
  type ExportFormat,
} from '../data-export';
import { SERVICE_IDS } from '../services';
import { Cents, DateOnlySchema } from './common';

/** A comma list in a query string («a,b»), each item one of `values`, at least one, no repeats. */
function commaList<T extends string>(values: readonly T[], what: string) {
  return z
    .string()
    .transform((text) => [
      ...new Set(
        text
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    ])
    .pipe(z.array(z.enum(values as unknown as [T, ...T[]])).min(1, `Elige al menos un ${what}`));
}

const QueryBoolean = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

/** The days make an export (see `exportPeriodProblem`) and every block is of the service. */
function checkSelection(
  query: { service: string; from: string; to: string; blocks: ExportBlockId[] },
  ctx: z.RefinementCtx,
): void {
  const problem = exportPeriodProblem(query.from, query.to);
  if (problem) ctx.addIssue({ code: 'custom', message: problem, path: ['to'] });
  if (query.blocks.some((id) => exportBlock(id).service !== query.service)) {
    ctx.addIssue({
      code: 'custom',
      message: 'Ese bloque no es de este servicio',
      path: ['blocks'],
    });
  }
}

const Selection = z.object({
  service: z.enum(SERVICE_IDS),
  from: DateOnlySchema,
  to: DateOnlySchema,
  blocks: commaList<ExportBlockId>(EXPORT_BLOCK_IDS, 'bloque'),
  invoicesInSummary: QueryBoolean,
});

/** What to export: the service, the days, the blocks and their options. */
export const ExportPreviewQuerySchema = Selection.superRefine(checkSelection);

/** The file: the same, plus the formats and whether to split the period by month. */
export const ExportFileQuerySchema = Selection.extend({
  formats: commaList<ExportFormat>(EXPORT_FORMATS, 'formato'),
  splitByMonth: QueryBoolean,
}).superRefine(checkSelection);

const ExportCellSchema = z.union([z.string(), z.number(), z.null()]);

const ExportColumnSchema = z.object({
  label: z.string(),
  kind: z.enum(['text', 'date', 'int', 'money', 'signed']),
});

/** A block in the preview: its first rows, how many it has in all, and its totals. */
export const ExportBlockPreviewSchema = z.object({
  id: z.enum(EXPORT_BLOCK_IDS),
  columns: z.array(ExportColumnSchema),
  rows: z.array(z.array(ExportCellSchema)),
  rowCount: z.number().int().nonnegative(),
  footer: z.array(z.array(ExportCellSchema)),
});
export type ExportBlockPreview = z.infer<typeof ExportBlockPreviewSchema>;

/** A figure of the period, as the preview and the «Resumen» sheet show it. */
export const ExportFigureSchema = z.object({
  label: z.string(),
  kind: z.enum(['int', 'money']),
  value: Cents,
});
export type ExportFigure = z.infer<typeof ExportFigureSchema>;

/**
 * A check of the period: two figures that should match (`ok`), or the gap between them with the
 * reasons it can have.
 */
export const ExportCheckSchema = z.object({
  label: z.string(),
  ok: z.boolean(),
  /** What the check says, in one sentence: «Coinciden» or what is off and why. */
  detail: z.string(),
});
export type ExportCheck = z.infer<typeof ExportCheckSchema>;

export const ExportPreviewSchema = z.object({
  figures: z.array(ExportFigureSchema),
  checks: z.array(ExportCheckSchema),
  blocks: z.array(ExportBlockPreviewSchema),
});
export type ExportPreview = z.infer<typeof ExportPreviewSchema>;
