import { PassThrough, type Writable } from 'node:stream';
import {
  SERVICE_LABELS,
  exportPeriodLabel,
  exportServicesOf,
  type Business,
  type ExportFormat,
  type ExportPart,
  type ExportPlan,
} from '@rayrecords/shared';
import type { Collections } from '../../db/client';
import { openExport, type ExportProviders, type OpenedExport } from './providers';
import type { ExportContext, ExportHeading } from './types';
import { writeCsv, writePdf, writeXlsx } from './writers';

export const CONTENT_TYPES: Readonly<Record<ExportFormat | 'zip', string>> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  csv: 'text/csv; charset=utf-8',
  zip: 'application/zip',
};

export interface PackageInput {
  data: Collections;
  providers: ExportProviders;
  plan: ExportPlan;
  business: Pick<Business, 'name' | 'taxId' | 'address'>;
  context: Omit<ExportContext, 'from' | 'to'>;
  generatedAt?: Date;
}

const LIST = new Intl.ListFormat('es');

/** Writes one part of the plan into `out`, from its period already opened, and ends it. */
async function writePart(
  input: PackageInput,
  opened: OpenedExport,
  part: ExportPart,
  out: Writable,
): Promise<void> {
  const tables = await Promise.all(part.blocks.map((id) => opened.table(id)));
  const heading: ExportHeading = {
    business: input.business,
    services: LIST.format(exportServicesOf(part.blocks).map((id) => SERVICE_LABELS[id])),
    period: exportPeriodLabel(part.from, part.to),
    generatedAt: input.generatedAt ?? new Date(),
  };
  if (part.format === 'csv') await writeCsv(tables[0]!, out);
  else if (part.format === 'xlsx') await writeXlsx(tables, heading, opened.summary, out);
  else await writePdf(tables, heading, opened.summary, out);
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
  // With the blocks of the whole plan: the parts of a period share it, each with its own.
  const blocks = [...new Set(input.plan.parts.flatMap((part) => part.blocks))];
  const open = (part: ExportPart) =>
    openExport(
      input.providers,
      input.data,
      { ...input.context, from: part.from, to: part.to },
      blocks,
    );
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
    let period: { from: string; opened: OpenedExport } | undefined;
    for (const part of input.plan.parts) {
      if (out.destroyed) return;
      if (period?.from !== part.from) period = { from: part.from, opened: await open(part) };
      entry = new PassThrough();
      zip.append(entry, { name: part.path, date: input.generatedAt ?? new Date() });
      await writePart(input, period.opened, part, entry);
    }
    await zip.finalize();
  };
  run().catch((error: unknown) => out.destroy(error as Error));
  return out;
}
