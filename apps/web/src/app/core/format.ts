import { DEFAULT_TIME_ZONE } from '@rayrecords/shared';

const euros = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  // es-ES does not group 4-digit thousands by default. The `lib.dom` type still only allows booleans.
  useGrouping: 'always' as unknown as boolean,
});

/** Cents to "1.234,56 €". */
export function formatCents(cents: number): string {
  return euros.format(cents / 100);
}

/** Euro amount text ("89,50" or "89.5") to cents, or `null` if it is not a number. */
export function eurosToCents(text: string): number | null {
  const normalized = text.trim().replace(/\s/g, '').replace(',', '.');
  if (normalized === '') return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

/** Cents as the text of a euro field, the inverse of `eurosToCents`: 750 is "7,50". */
export function centsToField(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

const units = new Intl.NumberFormat('es-ES');

/** A whole count with thousands grouping: "1.234". */
export function formatUnits(value: number): string {
  return units.format(value);
}

/** A difference with its sign: "+1,20 €", "−0,50 €", or the amount alone when it is zero. */
export function formatSignedCents(cents: number): string {
  if (cents === 0) return formatCents(0);
  return `${cents > 0 ? '+' : '−'}${formatCents(Math.abs(cents))}`;
}

/** "50 €", "0,50 €": a note or coin by its value, with the decimals only when it has them. */
export function denominationLabel(cents: number): string {
  return cents % 100 === 0 ? `${cents / 100} €` : `${centsToField(cents)} €`;
}

const dateTime = new Intl.DateTimeFormat('es-ES', {
  timeZone: DEFAULT_TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const dateOnly = new Intl.DateTimeFormat('es-ES', {
  timeZone: DEFAULT_TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** An instant as "9 dic 2026, 18:05" in the app's time zone; `—` when missing or unreadable. */
export function formatDateTime(iso: string | undefined | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : dateTime.format(date);
}

const timeOnly = new Intl.DateTimeFormat('es-ES', {
  timeZone: DEFAULT_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
});

/** An instant as "18:05" in the app's time zone; `—` when missing or unreadable. */
export function formatClock(iso: string | undefined | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : timeOnly.format(date);
}

/** An instant as "9 dic 2026" in the app's time zone; `—` when missing or unreadable. */
export function formatDate(iso: string | undefined | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : dateOnly.format(date);
}

const longDate = new Intl.DateTimeFormat('es-ES', {
  timeZone: DEFAULT_TIME_ZONE,
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

/** An instant as "9 de diciembre de 2026" in the app's time zone. */
export function formatLongDate(iso: string | Date): string {
  return longDate.format(new Date(iso));
}

/** «1 cita», «3 citas». */
export function countLabel(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "3 usuarios", or "2 de 5 usuarios" while a search or a filter leaves some out. */
export function shownLabel(shown: number, total: number, one: string, many: string): string {
  const all = countLabel(total, one, many);
  return shown === total ? all : `${shown} de ${all}`;
}

/** «desde 35,00 €»; nothing when the price is not shown. */
export function servicePrice(service: { priceCents: number | null; fromPrice: boolean }): string {
  if (service.priceCents === null) return '';
  return `${service.fromPrice ? 'desde ' : ''}${formatCents(service.priceCents)}`;
}

export const telHref = (phone: string): string => `tel:${phone.replace(/[^\d+]/g, '')}`;
