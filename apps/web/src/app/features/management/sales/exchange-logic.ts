import {
  DAY_MS,
  DEFAULT_TIME_ZONE,
  expiryAfter,
  normalizeCode,
  ticketNumbersNamed,
  todayIn,
  type Ticket,
} from '@rayrecords/shared';

/*
 * The pure part of an exchange in Ventas: how a ticket is looked up, what is left to return of it
 * and what the customer pays or is owed once the returns are taken off the new cart.
 */

/**
 * What the cashier typed in «Canjear»: a ticket number, the code printed on a gift copy (`RG-`)
 * or the code of a voucher (`VL-`).
 */
export type RedeemCode =
  | { kind: 'ticket'; numbers: number[] }
  | { kind: 'gift'; giftCode: string }
  | { kind: 'voucher'; code: string };

/** The characters after the prefix of a gift or voucher code. */
const CODE_BODY = 6;

/**
 * "12" and "#12" are a ticket number, of any year, and "2027-12" of that one. A code must be whole, with its prefix: "RG-7K3Q9X" (or
 * "rg7k3q9x") is a gift ticket and "VL-7K3Q9X" a voucher. Anything else is no code.
 */
export function parseRedeemCode(text: string): RedeemCode | null {
  const numbers = ticketNumbersNamed(text);
  if (numbers.length) return { kind: 'ticket', numbers };
  const value = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (value.length !== 2 + CODE_BODY) return null;
  if (value.startsWith('RG')) return { kind: 'gift', giftCode: normalizeCode(value, 'RG') };
  if (value.startsWith('VL')) return { kind: 'voucher', code: normalizeCode(value, 'VL') };
  return null;
}

/** Whole days between the sale and `now` (0 on the day itself). */
export function ticketAgeDays(ticket: Pick<Ticket, 'createdAt'>, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(ticket.createdAt)) / DAY_MS));
}

/**
 * Past the exchange period: only a warning, the cashier decides (a special case, a good customer).
 * With no period (0 days) nothing is ever late.
 */
export function isPastPeriod(
  ticket: Pick<Ticket, 'createdAt'>,
  periodDays: number,
  now: number,
): boolean {
  // The same deadline the gift receipt prints ("Cambios hasta el …"): late from the day after it.
  const until = expiryAfter(new Date(ticket.createdAt), periodDays);
  return !!until && todayIn(DEFAULT_TIME_ZONE, new Date(now)) > todayIn(DEFAULT_TIME_ZONE, until);
}

/** A line chosen to be given back. */
export interface ReturnPick {
  productId: string;
  name: string;
  quantity: number;
  /** What the customer paid per unit: the value the units are given back at. */
  unitPriceCents: number;
  /** The units go back on the shelf; false for a defective one. */
  restock: boolean;
}

/** What is chosen of one line of the loaded ticket: how many units come back, and where they go. */
export interface ReturnChoice {
  quantity: number;
  restock: boolean;
}

/** The lines of the ticket the cashier ticked, in the ticket's order, at the price they were sold. */
export function returnPicks(
  ticket: Pick<Ticket, 'lines'>,
  choices: Readonly<Record<string, ReturnChoice>>,
): ReturnPick[] {
  return ticket.lines.flatMap((line) => {
    const choice = choices[line.productId];
    return choice
      ? [
          {
            productId: line.productId,
            name: line.name,
            quantity: choice.quantity,
            unitPriceCents: line.unitPriceCents,
            restock: choice.restock,
          },
        ]
      : [];
  });
}

/** A voucher chosen to pay with, and whether the cashier took it past its date. */
export interface AppliedVoucher {
  code: string;
  balanceCents: number;
  /** The date it was valid until, if it has one, to show on its card. */
  expiresAt: string | null;
  acceptExpired: boolean;
}

/** The returns of one ticket, waiting in the cart for the new products. */
export interface ExchangeDraft {
  ticketId: string;
  ticketNumber: number;
  returns: ReturnPick[];
}

export function returnedCents(returns: readonly ReturnPick[]): number {
  return returns.reduce((sum, pick) => sum + pick.quantity * pick.unitPriceCents, 0);
}

/**
 * What is left once the returns are taken off the new products: the customer pays `payCents`, or
 * the returns are worth more and `owedCents` is left in their favour, which is given as a voucher
 * (never as money).
 */
export function exchangeBalance(
  newCents: number,
  returned: number,
): { payCents: number; owedCents: number } {
  return {
    payCents: Math.max(0, newCents - returned),
    owedCents: Math.max(0, returned - newCents),
  };
}
