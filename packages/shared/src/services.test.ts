import { describe, expect, it } from 'vitest';
import {
  BASE_SECTIONS,
  DEFAULT_NEW_USER_SECTIONS,
  SECTION_IDS,
  SECTION_LABELS,
  SERVICE_DESCRIPTIONS,
  SERVICE_IDS,
  SERVICE_LABELS,
  TEAM_SECTION,
  compactSections,
  effectiveSections,
  expandSections,
  hasEverything,
  isSectionId,
  isServiceId,
  sectionsOf,
  sectionsProblem,
  sectionsSummary,
  servicesOf,
} from './services';

describe('catalogue', () => {
  it('names every service and section in Spanish', () => {
    for (const id of SERVICE_IDS) {
      expect(SERVICE_LABELS[id]).toBeTruthy();
      expect(SERVICE_DESCRIPTIONS[id]).toBeTruthy();
      expect(sectionsOf(id).length).toBeGreaterThan(1);
    }
    for (const id of SECTION_IDS) expect(SECTION_LABELS[id]).toBeTruthy();
    expect(SECTION_LABELS['management.exports']).toBe('Exportación');
  });

  it('starts each section id with its service', () => {
    for (const service of SERVICE_IDS) {
      for (const id of sectionsOf(service)) expect(id.startsWith(`${service}.`), id).toBe(true);
    }
    expect(new Set(SECTION_IDS).size).toBe(SECTION_IDS.length);
  });

  it('tells ids apart from anything else', () => {
    expect(isServiceId('personal')).toBe(true);
    expect(isServiceId('personal.notes')).toBe(false);
    expect(isServiceId('lists')).toBe(false);
    expect(isSectionId('personal.notes')).toBe(true);
    expect(isSectionId('personal')).toBe(false);
    expect(isSectionId('admin')).toBe(false);
    expect(isSectionId(3)).toBe(false);
  });

  it('starts a new user with the whole of Personal', () => {
    expect(DEFAULT_NEW_USER_SECTIONS).toEqual(sectionsOf('personal'));
  });
});

describe('expandSections and compactSections', () => {
  it('orders, removes repeats, opens whole services and drops the unknown', () => {
    expect(
      expandSections(['restaurant.plan', 'personal', 'personal.notes', 'chess', 'restaurant.plan']),
    ).toEqual([...sectionsOf('personal'), 'restaurant.plan']);
    expect(expandSections(['notes'])).toEqual([]);
  });

  it('writes a whole service as itself, and reads back the same', () => {
    const sections = expandSections(['personal', 'management.sales', 'management.cash']);
    expect(compactSections(sections)).toEqual(['personal', 'management.sales', 'management.cash']);
    expect(expandSections(compactSections(sections))).toEqual(sections);
    expect(compactSections(BASE_SECTIONS)).toEqual([...SERVICE_IDS]);
    expect(compactSections([])).toEqual([]);
  });

  it('leaves the sections of a team out of a whole service, unless they are named', () => {
    const one = expandSections(['appointments']);
    expect(one).toContain('appointments.agenda');
    expect(one).not.toContain(TEAM_SECTION);
    const team = expandSections(['appointments', TEAM_SECTION]);
    expect(team).toEqual(sectionsOf('appointments'));
    expect(compactSections(team)).toEqual(['appointments', TEAM_SECTION]);
    expect(sectionsSummary(one)).toEqual(['Citas']);
    expect(sectionsSummary(team)).toEqual(['Citas (con equipo)']);
    expect(hasEverything(BASE_SECTIONS)).toBe(true);
    expect(hasEverything(one)).toBe(false);
  });

  it('puts them in words', () => {
    expect(sectionsSummary(expandSections(['personal', 'management.sales']))).toEqual([
      'Personal',
      'Gestión (Ventas)',
    ]);
    expect(sectionsSummary([])).toEqual([]);
  });

  it('gives a service with any of its sections', () => {
    expect(servicesOf(['restaurant.plan', 'personal.lists'])).toEqual(['personal', 'restaurant']);
    expect(servicesOf([])).toEqual([]);
  });
});

describe('effectiveSections', () => {
  it('takes the stored list, for an admin too', () => {
    const sections = ['management.sales', 'management.chess', 'personal.notes'];
    const expected = ['personal.notes', 'management.sales'];
    expect(effectiveSections({ role: 'user', sections })).toEqual(expected);
    expect(effectiveSections({ role: 'admin', sections })).toEqual(expected);
    expect(effectiveSections({ role: 'admin', sections: [] })).toEqual([]);
    // The list wins over the services next to it.
    expect(effectiveSections({ sections, services: ['restaurant'] })).toEqual(expected);
  });

  it('without a list, a user has every section of its services', () => {
    expect(effectiveSections({ role: 'user', services: ['restaurant', 'chess'] })).toEqual(
      sectionsOf('restaurant'),
    );
    expect(effectiveSections({ services: [] })).toEqual([]);
    // The services of an old account were never sections.
    expect(effectiveSections({ services: ['management.sales'] })).toEqual([]);
  });

  it('without anything stored, an account has it all', () => {
    expect(effectiveSections({})).toEqual(BASE_SECTIONS);
    expect(effectiveSections({ role: 'user' })).toEqual(BASE_SECTIONS);
  });

  it('without a list, an admin has it all whatever services are stored', () => {
    expect(effectiveSections({ role: 'admin' })).toEqual(BASE_SECTIONS);
    expect(effectiveSections({ role: 'admin', services: ['personal'] })).toEqual(BASE_SECTIONS);
    expect(effectiveSections({ role: 'admin', services: [] })).toEqual(BASE_SECTIONS);
  });
});

describe('sectionsProblem', () => {
  it('asks a user for at least one section, and an admin for none', () => {
    expect(sectionsProblem('user', [])).toBe('services_required');
    expect(sectionsProblem(undefined, [])).toBe('services_required');
    expect(sectionsProblem('user', ['personal.notes'])).toBeNull();
    expect(sectionsProblem('admin', [])).toBeNull();
  });
});
