import { z } from 'zod';
import {
  EXPORT_BLOCK_IDS,
  EXPORT_FORMATS,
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

/** The days make an export (see `exportPeriodProblem`). */
function checkPeriod(query: { from: string; to: string }, ctx: z.RefinementCtx): void {
  const problem = exportPeriodProblem(query.from, query.to);
  if (problem) ctx.addIssue({ code: 'custom', message: problem, path: ['to'] });
}

const Selection = z.object({
  from: DateOnlySchema,
  to: DateOnlySchema,
  blocks: commaList<ExportBlockId>(EXPORT_BLOCK_IDS, 'bloque'),
  invoicesInSummary: QueryBoolean,
});

/** What to export: the days, the blocks (of any service) and their options. */
export const ExportPreviewQuerySchema = Selection.superRefine(checkPeriod);

/** The file: the same, plus the formats and whether to split the period by month. */
export const ExportFileQuerySchema = Selection.extend({
  formats: commaList<ExportFormat>(EXPORT_FORMATS, 'formato'),
  splitByMonth: QueryBoolean,
}).superRefine(checkPeriod);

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

/** What the selection holds of one service. */
export const ExportServicePreviewSchema = z.object({
  service: z.enum(SERVICE_IDS),
  figures: z.array(ExportFigureSchema),
  checks: z.array(ExportCheckSchema),
  blocks: z.array(ExportBlockPreviewSchema),
});

/** The preview, service by service: their figures are never added up. */
export const ExportPreviewSchema = z.object({ services: z.array(ExportServicePreviewSchema) });
export type ExportPreview = z.infer<typeof ExportPreviewSchema>;
