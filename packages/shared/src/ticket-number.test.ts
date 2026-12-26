import { describe, expect, it } from 'vitest';
import {
  documentNumberLabel,
  exactDocumentText,
  exactNumberText,
  nextNumber,
  numberRange,
  numberingYear,
  rectificationNumbersNamed,
  ticketNumberLabel,
  ticketNumbersNamed,
  ticketSequence,
} from './ticket-number';

describe('the number of a ticket', () => {
  it('starts at 1 every year and goes up one by one', () => {
    const first = nextNumber(null, 2027);
    expect(ticketNumberLabel(first)).toBe('2027-000001');
    expect(ticketNumberLabel(nextNumber(first, 2027))).toBe('2027-000002');
    expect(ticketNumberLabel(nextNumber(undefined, 2028))).toBe('2028-000001');
  });

  it('goes on with the plain sequence during 2026, printed as it always was', () => {
    expect(nextNumber(null, 2026)).toBe(1);
    expect(nextNumber(157, 2026)).toBe(158);
    expect(ticketNumberLabel(158)).toBe('000158');
    expect([158, 2027000158].map(ticketSequence)).toEqual([158, 158]);
  });

  it('keeps every year apart, in order', () => {
    const [a, b, c] = [2026, 2027, 2028].map(numberRange);
    expect(a!.before).toBeLessThan(b!.after);
    expect(b!.before).toBe(c!.after);
    expect(nextNumber(null, 2027)).toBeGreaterThan(b!.after);
  });

  it('changes year at midnight in the shop, not in UTC', () => {
    expect(numberingYear(new Date('2026-12-31T22:59:59Z'))).toBe(2026);
    expect(numberingYear(new Date('2026-12-31T23:00:00Z'))).toBe(2027);
  });

  it('labels a rectifying invoice with its series and a plain ticket without one', () => {
    expect(documentNumberLabel({ number: 3, series: 'R' })).toBe('R-000003');
    expect(documentNumberLabel({ number: 2027000003, series: 'R' })).toBe('R-2027-000003');
    expect(documentNumberLabel({ number: 42, series: null })).toBe('000042');
  });
});

describe('the numbers a search names', () => {
  it('reads a number typed alone as the one of every year, the newest first', () => {
    expect(ticketNumbersNamed('51', 2026)).toEqual([51]);
    expect(ticketNumbersNamed(' #000051 ', 2028)).toEqual([2028000051, 2027000051, 51]);
  });

  it('reads one with its year as that one only', () => {
    expect(ticketNumbersNamed('2027-000051', 2028)).toEqual([2027000051]);
    expect(ticketNumbersNamed('2027/51', 2028)).toEqual([2027000051]);
    expect(ticketNumbersNamed('2026-51', 2028)).toEqual([51]);
  });

  it('is empty for anything else', () => {
    for (const text of ['', '0', '2027-0', '2025-3', '51 cafe', 'RG-7K3Q9X']) {
      expect(ticketNumbersNamed(text, 2028)).toEqual([]);
    }
  });

  it('reads a rectifying invoice however it is typed', () => {
    expect(rectificationNumbersNamed('R-3', 2026)).toEqual([3]);
    expect(rectificationNumbersNamed(' r000003 ', 2027)).toEqual([2027000003, 3]);
    expect(rectificationNumbersNamed('R-2027-000012', 2028)).toEqual([2027000012]);
    for (const text of ['R-0', '3', 'Rojo']) {
      expect(rectificationNumbersNamed(text, 2028)).toEqual([]);
    }
  });

  it('finds a number again by the text of its link, whatever the year', () => {
    for (const number of [51, 2027000051]) {
      expect(ticketNumbersNamed(exactNumberText(number), 2028)).toEqual([number]);
    }
  });

  it('writes any document so it names one only, with its series', () => {
    expect(exactDocumentText({ number: 42 })).toBe('2026-000042');
    expect(exactDocumentText({ number: 3, series: 'R' })).toBe('R-2026-000003');
    expect(exactDocumentText({ number: 2_027_000_003, series: 'R' })).toBe('R-2027-000003');
  });
});
