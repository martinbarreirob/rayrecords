import {
  DEFAULT_TIME_ZONE,
  ExportFileQuerySchema,
  ExportPreviewQuerySchema,
  ExportPreviewSchema,
  exportBlock,
  exportPlan,
  type ExportBlockId,
  type ExportBlockPreview,
  type ExportCell,
  type ServiceId,
} from '@rayrecords/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ObjectId } from 'mongodb';
import { ApiError } from '../../http/errors';
import { assertAccess } from '../auth/access';
import { toBusiness } from '../business/routes';
import { appointmentExports } from './appointments';
import { managementExports } from './management';
import { CONTENT_TYPES, exportStream } from './package';
import type { ExportProvider } from './types';

/** How many rows of each block the preview shows. */
const PREVIEW_ROWS = 8;

/** The provider of each service that has something to export. */
export const EXPORT_PROVIDERS: Partial<Record<ServiceId, ExportProvider>> = {
  management: managementExports,
  appointments: appointmentExports,
};

/**
 * The export module, common to every service: a preview of what a selection holds, and the file
 * (or ZIP) itself, streamed. The route is reachable with any section that exports; the user must
 * have the section of every block asked for. See docs/EXPORTS.md.
 */
export const exportsRoutes: FastifyPluginAsyncZod = async (app) => {
  const providerFor = (
    user: Parameters<typeof assertAccess>[0],
    service: ServiceId,
    blocks: readonly ExportBlockId[],
  ) => {
    for (const id of blocks) assertAccess(user, [exportBlock(id).section]);
    const provider = EXPORT_PROVIDERS[service];
    if (!provider) throw new ApiError(404, 'not_found', 'Este servicio no tiene exportación');
    return provider;
  };

  app.get(
    '/exports/preview',
    { schema: { querystring: ExportPreviewQuerySchema, response: { 200: ExportPreviewSchema } } },
    async (request) => {
      const { service, from, to, blocks, invoicesInSummary } = request.query;
      const provider = providerFor(request.user!, service, blocks);
      const session = await provider.open(app.data, {
        from,
        to,
        timeZone: DEFAULT_TIME_ZONE,
        invoicesInSummary,
      });
      const previews: ExportBlockPreview[] = [];
      for (const id of blocks) {
        const table = await session.table(id);
        const rows: ExportCell[][] = [];
        for await (const row of table.rows) {
          if (rows.length === PREVIEW_ROWS) break;
          rows.push(row);
        }
        previews.push({
          id,
          columns: table.columns,
          rows,
          rowCount: table.rowCount,
          footer: table.footer,
        });
      }
      return { figures: session.figures, checks: session.checks, blocks: previews };
    },
  );

  app.get(
    '/exports/file',
    { schema: { querystring: ExportFileQuerySchema } },
    async (request, reply) => {
      const { service, from, to, blocks, formats, splitByMonth, invoicesInSummary } = request.query;
      const provider = providerFor(request.user!, service, blocks);
      const plan = exportPlan({ service, from, to, blocks, formats, splitByMonth });
      const user = await app.db.collections.users.findOne(
        { _id: new ObjectId(request.user!.id) },
        { projection: { business: 1 } },
      );
      const stream = exportStream({
        data: app.data,
        provider,
        plan,
        business: toBusiness(user?.business),
        context: { timeZone: DEFAULT_TIME_ZONE, invoicesInSummary },
      });
      return reply
        .header('Content-Type', CONTENT_TYPES[plan.zip ? 'zip' : plan.parts[0]!.format])
        .header('Content-Disposition', `attachment; filename="${plan.fileName}"`)
        .send(stream);
    },
  );
};
