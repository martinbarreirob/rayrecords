import type { DateOnly } from '@rayrecords/shared';
import type { Db } from 'mongodb';
import { DATA_PREFIX } from './client';

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysFrom(from: DateOnly, to: DateOnly): number {
  const utc = (date: DateOnly) => Date.parse(`${date}T00:00:00Z`);
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/** Whether `name` is the collection `base` or the `<prefix><base>` of a valid data prefix. */
export function isDataCollection(name: string, base: string): boolean {
  if (name === base) return true;
  return name.endsWith(`_${base}`) && DATA_PREFIX.test(name.slice(0, -base.length));
}

/** The collections `base` of every user. */
export async function dataCollections(db: Db, base: string): Promise<string[]> {
  const all = await db.listCollections({}, { nameOnly: true }).toArray();
  return all.map(({ name }) => name).filter((name) => isDataCollection(name, base));
}
