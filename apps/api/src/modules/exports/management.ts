import {
  RECTIFICATION_SERIES,
  exportBlock,
  type ExportBlockId,
  type ExportTable,
} from '@rayrecords/shared';
import type { Filter } from 'mongodb';
import type { CashCloseDoc, TicketDoc } from '../../db/documents';
import { dayRange } from '../../http/mongo';
import { closesTable, ticketRow, TICKET_COLUMNS } from '../cash/export';
import { TOTALS_PROJECTION, forTotals, toCashClose, type TotalsTicketDoc } from '../cash/routes';
import { seriesFilter } from '../sales/ticket-filters';
import {
  addTicket,
  invoicedSalesCents,
  invoicesTable,
  managementChecks,
  managementFigures,
  newAccumulator,
  ticketsFooter,
  vatSummaryTable,
  type ExportTicketWithParty,
} from './management-tables';
import type { BlockTable, ExportProvider } from './types';

/** What the export reads of a stored ticket: what the till adds up, plus who and what it corrects. */
const PROJECTION = { ...TOTALS_PROJECTION, customer: 1, rectifies: 1 } as const;

type ExportTicketDoc = TotalsTicketDoc & Pick<ExportTicketWithParty, 'customer' | 'rectifies'>;

/**
 * A ticket made out to a customer, or a rectifying invoice, as a stored-ticket filter (the same
 * documents as `isInvoice`: one that only sold gift vouchers invoices nothing yet).
 */
const INVOICE_FILTER: Filter<TicketDoc> = {
  $or: [
    { customer: { $type: 'object' }, 'lines.0': { $exists: true } },
    { customer: { $type: 'object' }, 'returns.0': { $exists: true } },
    seriesFilter(RECTIFICATION_SERIES),
  ],
};

/**
 * The management provider: the cash closes, the VAT summary, the issued invoices and the tickets
 * of the period. Opening it reads the closes and makes one pass through the tickets (a cursor, in
 * date order) to add up the summary, the figures and the checks; the tickets block reads them
 * again as it is written, and the others are built once, so every file of a ZIP shares them.
 */
export const managementExports: ExportProvider = {
  service: 'management',
  async open(c, context) {
    const createdAt = dayRange(context.from, context.to)!;
    const live = { createdAt, voidedAt: { $exists: false } };
    const closeDocs: CashCloseDoc[] = await c.cashCloses
      .find({ createdAt })
      .sort({ createdAt: 1 })
      .toArray();
    const closes = closeDocs.map((doc) => toCashClose(doc));

    const acc = newAccumulator();
    const ticketsInOrder = (filter: Filter<TicketDoc> = {}) =>
      c.tickets
        .find<ExportTicketDoc>({ ...live, ...filter }, { projection: PROJECTION })
        .sort({ createdAt: 1 });
    for await (const doc of ticketsInOrder()) addTicket(acc, forTotals(doc), context.timeZone);

    /** What part of each close was invoiced, by close number, as the close counted it. */
    const invoicedByClose = async () => {
      const invoiced = new Map<number, number>();
      if (!closes.length) return invoiced;
      const tickets = c.tickets.find<ExportTicketDoc>(
        { cashClose: { $in: closes.map((close) => close.number) }, ...INVOICE_FILTER },
        { projection: PROJECTION },
      );
      for await (const doc of tickets) {
        const ticket = forTotals(doc);
        const number = ticket.cashClose!;
        invoiced.set(number, (invoiced.get(number) ?? 0) + invoicedSalesCents(ticket));
      }
      return invoiced;
    };

    const block = (id: ExportBlockId, table: ExportTable): BlockTable => ({
      id,
      title: exportBlock(id).label,
      rowCount: table.rows.length,
      ...table,
    });

    const build = async (id: ExportBlockId): Promise<BlockTable> => {
      switch (id) {
        case 'management.closes':
          return block(id, closesTable(closes, context.timeZone, await invoicedByClose()));
        case 'management.vat':
          return block(id, vatSummaryTable(acc, context.invoicesInSummary));
        case 'management.invoices': {
          const invoices = await ticketsInOrder(INVOICE_FILTER).toArray();
          return block(id, invoicesTable(invoices.map(forTotals), context.timeZone));
        }
        case 'management.tickets': {
          const rows = async function* () {
            for await (const doc of ticketsInOrder())
              yield ticketRow(forTotals(doc), context.timeZone);
          };
          return {
            ...block(id, { columns: [...TICKET_COLUMNS], rows: [], footer: ticketsFooter(acc) }),
            rows: { [Symbol.asyncIterator]: rows },
            rowCount: acc.tickets,
          };
        }
        default:
          throw new Error(`Not a management block: ${id}`);
      }
    };
    const built = new Map<ExportBlockId, Promise<BlockTable>>();

    return {
      figures: managementFigures(acc, closes),
      checks: managementChecks(acc, closes),
      table(id) {
        const table = built.get(id) ?? build(id);
        built.set(id, table);
        return table;
      },
    };
  },
};
