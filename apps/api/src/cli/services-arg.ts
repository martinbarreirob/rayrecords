import {
  SERVICE_IDS,
  expandSections,
  isSectionId,
  isServiceId,
  sectionsOf,
  type SectionId,
} from '@rayrecords/shared';

/**
 * `--services personal,management.sales` as sections: a service is all of its own. Throws on an
 * unknown one or an empty list.
 */
export function parseServices(raw: string): SectionId[] {
  const values = raw
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const unknown = values.filter((value) => !isServiceId(value) && !isSectionId(value));
  if (unknown.length > 0 || values.length === 0) {
    throw new Error(
      `Unknown services "${unknown.join(',')}": use ${SERVICE_IDS.join(', ')}, or single sections:\n` +
        SERVICE_IDS.map((service) => `  ${sectionsOf(service).join(', ')}`).join('\n'),
    );
  }
  return expandSections(values);
}
