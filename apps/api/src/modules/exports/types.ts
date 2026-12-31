import type {
  Business,
  ExportBlockId,
  ExportCell,
  ExportCheck,
  ExportColumn,
  ExportFigure,
  ServiceId,
} from '@rayrecords/shared';
import type { Collections } from '../../db/client';

/*
 * The contract between the export module and the services: a provider opens a period and gives
 * its figures, its checks and each block as a table. The writers (CSV, Excel, PDF) and the
 * packaging know nothing of tickets or reservations. See docs/EXPORTS.md §1.3.
 */

/** What is exported: the days, the time zone the dates are written in, and the block options. */
export interface ExportContext {
  from: string;
  to: string;
  timeZone: string;
  invoicesInSummary: boolean;
}

/**
 * A block ready to write. `rows` may stream from the database; `footer` and `rowCount` are known
 * before they are read, so a preview can stop after a few rows. Each pass over `rows` starts again,
 * so the files of a ZIP can share a table.
 */
export interface BlockTable {
  id: ExportBlockId;
  title: string;
  columns: ExportColumn[];
  rows: Iterable<ExportCell[]> | AsyncIterable<ExportCell[]>;
  rowCount: number;
  footer: ExportCell[][];
}

/** A period opened by a provider: what it adds up once, and its blocks on demand. */
export interface ExportSession {
  figures: ExportFigure[];
  checks: ExportCheck[];
  table(id: ExportBlockId): Promise<BlockTable>;
}

export interface ExportProvider {
  open(data: Collections, context: ExportContext): Promise<ExportSession>;
}

/** What a service says of the period, for the preview, the «Resumen» sheet and the PDF. */
export type ExportSummary = Pick<ExportSession, 'figures' | 'checks'> & { service: ServiceId };

/** What heads every document: the business, the services and the period. */
export interface ExportHeading {
  business: Pick<Business, 'name' | 'taxId' | 'address'>;
  /** «Gestión», or «Gestión y Citas». */
  services: string;
  period: string;
  generatedAt: Date;
}
