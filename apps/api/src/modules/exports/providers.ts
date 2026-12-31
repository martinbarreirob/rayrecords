import {
  exportBlock,
  exportServicesOf,
  type ExportBlockId,
  type ServiceId,
} from '@rayrecords/shared';
import type { Collections } from '../../db/client';
import { appointmentExports } from './appointments';
import { managementExports } from './management';
import type { ExportContext, ExportProvider, ExportSession, ExportSummary } from './types';

/** The provider of each service that has something to export. */
export type ExportProviders = Partial<Record<ServiceId, ExportProvider>>;

export const EXPORT_PROVIDERS: ExportProviders = {
  management: managementExports,
  appointments: appointmentExports,
};

/** A period opened for some blocks: what each of their services says of it, and their tables. */
export interface OpenedExport {
  summary: ExportSummary[];
  table: ExportSession['table'];
}

/** Opens the period in the services of `blocks`, and only in those. */
export async function openExport(
  providers: ExportProviders,
  data: Collections,
  context: ExportContext,
  blocks: readonly ExportBlockId[],
): Promise<OpenedExport> {
  const services = await Promise.all(
    exportServicesOf(blocks).map(async (service) => {
      const provider = providers[service];
      if (!provider) throw new Error(`No export provider for ${service}`);
      return { service, session: await provider.open(data, context) };
    }),
  );
  return {
    summary: services.map(({ service, session: { figures, checks } }) => ({
      service,
      figures,
      checks,
    })),
    table(id) {
      const { service } = exportBlock(id);
      return services.find((opened) => opened.service === service)!.session.table(id);
    },
  };
}
