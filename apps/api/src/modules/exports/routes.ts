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
} from '@rayrecords/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ObjectId } from 'mongodb';
import { assertAccess } from '../auth/access';
import { toBusiness } from '../business/routes';
import { CONTENT_TYPES, exportStream } from './package';
import { EXPORT_PROVIDERS, openExport } from './providers';

/** How many rows of each block the preview shows. */
const PREVIEW_ROWS = 8;

/**
 * The export module, one for the whole business, with blocks of any of its services: a preview of
 * what a selection holds, and the file (or ZIP) itself, streamed. The route is reachable with any
 * section that exports; the user must have the section of every block asked for. See
 * docs/EXPORTS.md.
 */
export const exportsRoutes: FastifyPluginAsyncZod = async (app) => {
  const assertBlocks = (
    user: Parameters<typeof assertAccess>[0],
    blocks: readonly ExportBlockId[],
  ) => {
    for (const id of blocks) assertAccess(user, [exportBlock(id).section]);
  };

  app.get(
    '/exports/preview',
    { schema: { querystring: ExportPreviewQuerySchema, response: { 200: ExportPreviewSchema } } },
    async (request) => {
      const { from, to, blocks, invoicesInSummary } = request.query;
      assertBlocks(request.user!, blocks);
      const context = { from, to, timeZone: DEFAULT_TIME_ZONE, invoicesInSummary };
      const opened = await openExport(EXPORT_PROVIDERS, app.data, context, blocks);
      const previews: ExportBlockPreview[] = [];
      const tables = await Promise.all(blocks.map((id) => opened.table(id)));
      for (const [i, table] of tables.entries()) {
        const rows: ExportCell[][] = [];
        for await (const row of table.rows) {
          if (rows.length === PREVIEW_ROWS) break;
          rows.push(row);
        }
        previews.push({
          id: blocks[i]!,
          columns: table.columns,
          rows,
          rowCount: table.rowCount,
          footer: table.footer,
        });
      }
      return {
        services: opened.summary.map((part) => ({
          ...part,
          blocks: previews.filter(({ id }) => exportBlock(id).service === part.service),
        })),
      };
    },
  );

  app.get(
    '/exports/file',
    { schema: { querystring: ExportFileQuerySchema } },
    async (request, reply) => {
      const { from, to, blocks, formats, splitByMonth, invoicesInSummary } = request.query;
      assertBlocks(request.user!, blocks);
      const plan = exportPlan({ from, to, blocks, formats, splitByMonth });
      const user = await app.db.collections.users.findOne(
        { _id: new ObjectId(request.user!.id) },
        { projection: { business: 1 } },
      );
      const stream = exportStream({
        data: app.data,
        providers: EXPORT_PROVIDERS,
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
