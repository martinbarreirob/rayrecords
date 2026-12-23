import { PassThrough, type Writable } from 'node:stream';
import {
  SERVICE_LABELS,
  exportPeriodLabel,
  type Business,
  type ExportFormat,
  type ExportPart,
  type ExportPlan,
  type ServiceId,
} from '@rayrecords/shared';
import type { Collections } from '../../db/client';
import type {
  BlockTable,
  ExportContext,
  ExportHeading,
  ExportProvider,
  ExportSession,
} from './types';
import { writeCsv, writePdf, writeXlsx } from './writers';

export const CONTENT_TYPES: Readonly<Record<ExportFormat | 'zip', string>> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  csv: 'text/csv; charset=utf-8',
  zip: 'application/zip',
};

export interface PackageInput {
  data: Collections;
  provider: ExportProvider;
  plan: ExportPlan;
  business: Pick<Business, 'name' | 'taxId' | 'address'>;
  context: Omit<ExportContext, 'from' | 'to'>;
  generatedAt?: Date;
}

/** Writes one part of the plan into `out`, from its period already opened, and ends it. */
async function writePart(
  input: PackageInput,
  session: ExportSession,
  part: ExportPart,
  out: Writable,
): Promise<void> {
  const tables: BlockTable[] = [];
  for (const id of part.blocks) tables.push(await session.table(id));
  const heading: ExportHeading = {
    business: input.business,
    service: SERVICE_LABELS[input.provider.service as ServiceId],
    period: exportPeriodLabel(part.from, part.to),
    generatedAt: input.generatedAt ?? new Date(),
  };
  const summary = { figures: session.figures, checks: session.checks };
  if (part.format === 'csv') await writeCsv(tables[0]!, out);
  else if (part.format === 'xlsx') await writeXlsx(tables, heading, summary, out);
  else await writePdf(tables, heading, summary, out);
}

/**
 * The export as a stream: the single file of the plan, or a ZIP whose parts are written one after
 * the other (each waits for the archive to take the previous one), so only one part is ever being
 * built. The parts of a period come together in the plan and share it opened. An error mid-way
 * destroys the stream: the download breaks instead of ending short. A cancelled download destroys
 * the part being written, which stops it.
 */
export function exportStream(input: PackageInput): PassThrough {
  const out = new PassThrough();
  const open = (part: ExportPart) =>
    input.provider.open(input.data, { ...input.context, from: part.from, to: part.to });
  const run = async () => {
    if (!input.plan.zip) {
      const part = input.plan.parts[0]!;
      await writePart(input, await open(part), part, out);
      return;
    }
    // Loaded when used, like the writers' libraries: exports are rare and the server is small.
    const { ZipArchive } = await import('archiver');
    const zip = new ZipArchive({ zlib: { level: 6 } });
    zip.on('error', (error: Error) => out.destroy(error));
    zip.pipe(out);
    let entry: PassThrough | undefined;
    out.once('close', () => {
      if (!out.writableFinished) entry?.destroy();
    });
    let opened: { from: string; session: ExportSession } | undefined;
    for (const part of input.plan.parts) {
      if (out.destroyed) return;
      if (opened?.from !== part.from) opened = { from: part.from, session: await open(part) };
      entry = new PassThrough();
      zip.append(entry, { name: part.path, date: input.generatedAt ?? new Date() });
      await writePart(input, opened.session, part, entry);
    }
    await zip.finalize();
  };
  run().catch((error: unknown) => out.destroy(error as Error));
  return out;
}
