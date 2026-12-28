import type { AppointmentClient } from '@rayrecords/shared';
import { dayParts } from '../../core/day-labels';
import { normalizeText } from '../../core/text';

/** Search by name, phone (however it is spaced), email or note, ignoring accents and case. */
export function filterClients(
  clients: readonly AppointmentClient[],
  query: string,
): readonly AppointmentClient[] {
  const needle = normalizeText(query);
  if (!needle) return clients;
  const digits = needle.replace(/\s/g, '');
  const isNumber = /^\+?\d+$/.test(digits);
  return clients.filter(
    ({ name, phone, email, note }) =>
      [name, email, note].some((text) => text && normalizeText(text).includes(needle)) ||
      (isNumber && !!phone?.replace(/\s/g, '').includes(digits)),
  );
}

/** «7 ene», and «7 ene 2026» in another year than `today`. */
export function visitLabel(date: string, today: string): string {
  const { day, monthShort, year } = dayParts(date);
  return `${day} ${monthShort}${today.startsWith(String(year)) ? '' : ` ${year}`}`;
}
