import { numberRange, type TicketSeries, type TicketState } from '@rayrecords/shared';
import type { Filter } from 'mongodb';
import type { TicketDoc } from '../../db/documents';

/**
 * The tickets in each state for the till (`ticketState`): open ones wait for a close (a voided
 * ticket never enters one), closed ones are in a close and not voided, voided ones count nowhere,
 * even those voided after a close took them in (they keep its number).
 */
export const TICKET_STATE_FILTERS: Record<TicketState, Filter<TicketDoc>> = {
  open: { cashClose: { $exists: false }, voidedAt: { $exists: false } },
  closed: { cashClose: { $exists: true }, voidedAt: { $exists: false } },
  voided: { voidedAt: { $exists: true } },
};

/**
 * The conditions a ticket must still meet, at the moment of writing, to be voided (`voidBlock`):
 * not voided, not an exchange, nothing of it given back and no rectifying invoice against it. In a
 * cash close or not: the void checks separately that it is still where it was read.
 */
export const VOIDABLE: Filter<TicketDoc> = {
  voidedAt: { $exists: false },
  exchangeOf: { $exists: false },
  'lines.returnedQuantity': { $not: { $gt: 0 } },
  'rectifiedBy.0': { $exists: false },
};

/**
 * The tickets a close counts in its totals: those it took in that were not voided when it added
 * them up (`at`). One voided after that stays in its figures (`voidedLater`).
 */
export function countedInClose(number: number, at: Date): Filter<TicketDoc> {
  return {
    cashClose: number,
    $or: [{ voidedAt: { $exists: false } }, { voidedAt: { $gt: at } }],
  };
}

/** The plain tickets, and the documents of each other series (rectifying invoices: `R`). */
export function seriesFilter(series: TicketSeries | undefined): Filter<TicketDoc> {
  return { series: series ?? { $exists: false } };
}

/** The documents of a series numbered in a year: the ones the next number of that year follows. */
export function yearSeriesFilter(
  series: TicketSeries | undefined,
  year: number,
): Filter<TicketDoc> {
  const { after, before } = numberRange(year);
  return { ...seriesFilter(series), number: { $gt: after, $lt: before } };
}
