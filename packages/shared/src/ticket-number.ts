import { DEFAULT_TIME_ZONE, todayIn } from './dates';
import type { TicketSeries } from './cash';

/*
 * How the documents of the till are numbered. No Zod here, so the web can import it without pulling
 * Zod into its bundle.
 *
 * Each series (the plain tickets, and `R`, the rectifying invoices) starts at 1 every calendar year.
 * Two tickets can never carry the same number, so the year is part of it: it is printed
 * («2027-000001») and kept inside the one integer that is stored, year × 1 000 000 + sequence
 * (2027000001). That way a number still names one document wherever it goes, and sorting by it is
 * sorting by time. The tickets issued before `YEARLY_NUMBERS_FROM` keep the number they were printed
 * with, a plain sequence without a year: all of them are of 2026.
 */

/** The first year whose documents carry the year in their number. */
export const YEARLY_NUMBERS_FROM = 2027;

const PER_YEAR = 1_000_000;

/** The year a number carries; `null` for one from before there was a year in it. */
function yearOf(number: number): number | null {
  return number >= PER_YEAR ? Math.floor(number / PER_YEAR) : null;
}

/** The calendar year of an instant in the app's time zone: the one a document is numbered in. */
export function numberingYear(at: Date = new Date()): number {
  return Number(todayIn(DEFAULT_TIME_ZONE, at).slice(0, 4));
}

/** The number before the first one of a year, and the first one after its last. */
export function numberRange(year: number): { after: number; before: number } {
  const after = year < YEARLY_NUMBERS_FROM ? 0 : year * PER_YEAR;
  return { after, before: after + PER_YEAR };
}

/** The number after `last`, the highest one of its series in that year (`null`: none yet, so 1). */
export function nextNumber(last: number | null | undefined, year: number): number {
  return (last ?? numberRange(year).after) + 1;
}

/** The place of a number in its year: 42 for «2027-000042», where the date next to it tells the rest. */
export function ticketSequence(number: number): number {
  return number % PER_YEAR;
}

/** «000042», or «2027-000042» from the year numbers started over: the number as it is printed. */
export function ticketNumberLabel(number: number): string {
  const year = yearOf(number);
  const sequence = String(ticketSequence(number)).padStart(6, '0');
  return year === null ? sequence : `${year}-${sequence}`;
}

/**
 * The number of any document of the till as it is printed: «2027-000042» for a plain ticket and
 * «R-2027-000003» for a rectifying invoice, whose series is numbered on its own.
 */
export function documentNumberLabel(ticket: {
  number: number;
  series?: TicketSeries | null | undefined;
}): string {
  const label = ticketNumberLabel(ticket.number);
  return ticket.series ? `${ticket.series}-${label}` : label;
}

/** A number written so it names one document only, with its year always: for a link to it. */
export function exactNumberText(number: number): string {
  return yearOf(number) === null
    ? `${YEARLY_NUMBERS_FROM - 1}-${ticketNumberLabel(number)}`
    : ticketNumberLabel(number);
}

/** The same for any document of the till, with its series: «2026-000042», «R-2026-000003». */
export function exactDocumentText(ticket: Parameters<typeof documentNumberLabel>[0]): string {
  const text = exactNumberText(ticket.number);
  return ticket.series ? `${ticket.series}-${text}` : text;
}

/**
 * The numbers a search names, the newest year first: «2027-51» or «2027/51» is one, and «51», «#51»
 * or «000051» the 51 of every year. Empty when the text is not just a number.
 */
export function ticketNumbersNamed(query: string, year?: number): number[] {
  const match = /^#?\s*(?:(\d{4})\s*[-/]\s*)?(\d{1,6})$/.exec(query.trim());
  const sequence = Number(match?.[2] ?? 0);
  if (!match || sequence === 0) return [];
  if (match[1]) {
    const named = Number(match[1]);
    return named < YEARLY_NUMBERS_FROM - 1 ? [] : [numberRange(named).after + sequence];
  }
  const numbers = [sequence];
  const last = year ?? numberingYear();
  for (let each = YEARLY_NUMBERS_FROM; each <= last; each++) {
    numbers.unshift(numberRange(each).after + sequence);
  }
  return numbers;
}

/** The same for a rectifying invoice, which a search names with its series: «R-3», «R-2027-3». */
export function rectificationNumbersNamed(query: string, year?: number): number[] {
  const match = /^R\s*-?\s*(\d[\d\s/-]*)$/i.exec(query.trim());
  return match ? ticketNumbersNamed(match[1]!, year) : [];
}
