import { DEFAULT_TIME_ZONE, instantIn, toMinutes } from '@rayrecords/shared';
import type { AppointmentDoc, BookingPageDoc } from '../../db/documents';

const stamp = (instant: Date) => instant.toISOString().replace(/[-:]|\.\d{3}/g, '');

const escapeText = (text: string) =>
  text.replace(/[\\;,]/g, (char) => `\\${char}`).replace(/\r?\n/g, '\\n');

/** Lines over 75 bytes are folded (RFC 5545), without splitting a character. */
function fold(line: string): string {
  const parts: string[] = [];
  let part = '';
  let size = 0;
  for (const char of line) {
    const bytes = Buffer.byteLength(char);
    if (size + bytes > 73) {
      parts.push(part);
      part = '';
      size = 0;
    }
    part += char;
    size += bytes;
  }
  return [...parts, part].join('\r\n ');
}

/** The appointment as an iCalendar file, in UTC so any calendar places it right. */
export function calendarFile(
  doc: AppointmentDoc,
  page: Pick<BookingPageDoc, 'name' | 'address' | 'phone'>,
): string {
  const start = instantIn(doc.date, toMinutes(doc.time), DEFAULT_TIME_ZONE);
  const cancelled = doc.status === 'cancelled';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//RayRecords//Citas//ES',
    'BEGIN:VEVENT',
    `UID:${doc._id.toHexString()}@rayrecords`,
    `DTSTAMP:${stamp(doc.updatedAt)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(new Date(start.getTime() + doc.minutes * 60_000))}`,
    `SUMMARY:${escapeText([doc.serviceName, page.name].filter(Boolean).join(' · '))}`,
    ...(page.address ? [`LOCATION:${escapeText(page.address)}`] : []),
    ...(page.phone ? [`DESCRIPTION:${escapeText(`Teléfono: ${page.phone}`)}`] : []),
    `STATUS:${cancelled ? 'CANCELLED' : doc.status === 'pending' ? 'TENTATIVE' : 'CONFIRMED'}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n');
}
