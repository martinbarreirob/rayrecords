import {
  DASHBOARD_SECTIONS,
  EXPORT_SECTIONS,
  SERVICE_IDS,
  type ServiceId,
  SECTION_IDS,
  expandSections,
  isReservedSlug,
  type SectionId,
} from '@rayrecords/shared';
import { routes } from '../../app.routes';
import {
  AREAS,
  accessOf,
  areaById,
  areaOf,
  canVisit,
  firstAllowedUrl,
  navDirection,
  sectionOf,
  visibleAreas,
} from './areas';

const admin = { role: 'admin' as const, sections: [...SECTION_IDS] };
const user = (...access: (ServiceId | SectionId)[]) => ({
  role: 'user' as const,
  sections: expandSections(access),
});

describe('sectionOf', () => {
  it('finds the section, including its sub-pages and ignoring the query', () => {
    expect(sectionOf('/listas')?.label).toBe('Listas');
    expect(sectionOf('/listas/compras?vista=tabla')?.url).toBe('/listas');
    expect(sectionOf('/gestion/stock')?.label).toBe('Stock');
  });

  it('returns nothing for an address that is not a section', () => {
    expect(sectionOf('/')).toBeUndefined();
    expect(sectionOf('/listas-viejas')).toBeUndefined();
    expect(sectionOf('/gestion')).toBeUndefined();
  });
});

describe('areaOf', () => {
  it('everything under /gestion is management', () => {
    expect(areaOf('/gestion')).toBe('gestion');
    expect(areaOf('/gestion/stock')).toBe('gestion');
    expect(areaOf('/gestion/stock?q=cable#top')).toBe('gestion');
  });

  it('the other sections, the root and the unknown are personal', () => {
    expect(areaOf('/notas')).toBe('personal');
    expect(areaOf('/listas/compras')).toBe('personal');
    expect(areaOf('/')).toBe('personal');
    expect(areaOf('/login')).toBe('personal');
  });

  it('a section that only starts with the word is not management', () => {
    expect(areaOf('/gestions')).toBe('personal');
  });
});

describe('AREAS', () => {
  it('has one screen for each section of the catalogue, under its service', () => {
    const access = AREAS.flatMap((area) => area.sections.flatMap((section) => section.access));
    expect(new Set(access)).toEqual(new Set([...SECTION_IDS, 'admin']));
    for (const { access, sections } of AREAS.filter(({ id }) => id !== 'negocio')) {
      for (const section of sections) expect(String(section.access).split('.')[0]).toBe(access);
    }
  });

  it.each([
    ['/dashboard', DASHBOARD_SECTIONS],
    ['/exportacion', EXPORT_SECTIONS],
  ])('has one %s for the services of the business, opened by any of them', (url, sections) => {
    expect(accessOf(url)).toEqual(sections);
    for (const section of sections) {
      expect(canVisit(user(section), url)).toBe(true);
      const areas = visibleAreas(user(section));
      expect(areas.map(({ id }) => id)).toEqual(['negocio']);
      expect(areas[0]!.sections.map((s) => s.url)).toEqual([url]);
    }
    expect(canVisit(user('appointments.agenda', 'restaurant', 'personal'), url)).toBe(false);
  });

  it('every section address belongs to the area that lists it', () => {
    for (const area of AREAS) {
      for (const section of area.sections) expect(areaOf(section.url)).toBe(area.id);
    }
  });

  it('every section has its own icon', () => {
    const icons = AREAS.flatMap((area) => area.sections.map((section) => section.icon));
    expect(new Set(icons).size).toBe(icons.length);
  });

  it('areaById finds the area', () => {
    expect(areaById('gestion').label).toBe('Gestión');
  });
});

describe('navDirection', () => {
  it('goes forward or back along the screens of the same area', () => {
    expect(navDirection('/notas', '/listas')).toBe('forward');
    expect(navDirection('/gastos', '/calendario')).toBe('back');
    expect(navDirection('/gestion/stock', '/gestion/tickets')).toBe('forward');
    expect(navDirection('/gestion/ventas', '/gestion/stock')).toBe('back');
  });

  it('just fades between areas, within one section and for unknown addresses', () => {
    expect(navDirection('/notas', '/dashboard')).toBe('fade');
    expect(navDirection('/gestion/stock', '/gastos')).toBe('fade');
    expect(navDirection('/listas', '/listas/compras')).toBe('fade');
    expect(navDirection('/', '/notas')).toBe('fade');
    expect(navDirection('/login', '/notas')).toBe('fade');
  });
});

describe('areaOf (administration)', () => {
  it('everything under /admin is the administration; the own account is personal', () => {
    expect(areaOf('/admin/usuarios')).toBe('admin');
    expect(areaOf('/admin/usuarios/abc?x=1')).toBe('admin');
    expect(areaOf('/administrar')).toBe('personal');
    expect(areaOf('/cuenta')).toBe('personal');
  });
});

describe('visibleAreas', () => {
  const ids = (areas: ReturnType<typeof visibleAreas>) => areas.map((area) => area.id);
  const urls = (areas: ReturnType<typeof visibleAreas>, id: string) =>
    areas.find((area) => area.id === id)?.sections.map((section) => section.url);

  it('an admin sees every area with every section', () => {
    const areas = visibleAreas(admin);
    expect(ids(areas)).toEqual([
      ...['personal', 'negocio', 'gestion', 'restauracion', 'citas', 'admin'],
    ]);
    expect(urls(areas, 'personal')).toEqual(['/notas', '/listas', '/calendario', '/gastos']);
    expect(urls(areas, 'admin')).toEqual(['/admin/usuarios', '/admin/actividad']);
  });

  it('a user with every service never sees the administration', () => {
    expect(ids(visibleAreas(user(...SERVICE_IDS)))).toEqual([
      'personal',
      'negocio',
      'gestion',
      'restauracion',
      'citas',
    ]);
  });

  it('the personal service opens the whole personal area, and only it', () => {
    const areas = visibleAreas(user('personal'));
    expect(ids(areas)).toEqual(['personal']);
    expect(urls(areas, 'personal')).toEqual(['/notas', '/listas', '/calendario', '/gastos']);
  });

  it('an area whose access the user lacks is hidden', () => {
    const areas = visibleAreas(user('management'));
    expect(ids(areas)).toEqual(['negocio', 'gestion']);
    expect(ids(visibleAreas(user('restaurant')))).toEqual(['restauracion']);
  });

  it('an area shows only the sections the user has', () => {
    const areas = visibleAreas(user('management.sales', 'management.cash', 'personal.notes'));
    expect(ids(areas)).toEqual(['personal', 'gestion']);
    expect(urls(areas, 'gestion')).toEqual(['/gestion/ventas', '/gestion/caja']);
  });

  it('an admin with a list sees only that, and always the administration', () => {
    expect(ids(visibleAreas({ role: 'admin', sections: ['restaurant.plan'] }))).toEqual([
      'restauracion',
      'admin',
    ]);
    expect(ids(visibleAreas({ role: 'admin', sections: [] }))).toEqual(['admin']);
  });

  it('no user or no service: nothing', () => {
    expect(visibleAreas(null)).toEqual([]);
    expect(visibleAreas(user())).toEqual([]);
  });

  it('does not change the full list of areas', () => {
    visibleAreas(user('restaurant'));
    expect(areaById('personal').sections).toHaveLength(4);
  });
});

describe('firstAllowedUrl', () => {
  it('is the first section in bar order', () => {
    expect(firstAllowedUrl(admin)).toBe('/notas');
    expect(firstAllowedUrl(user('restaurant', 'personal'))).toBe('/notas');
    expect(firstAllowedUrl(user('restaurant', 'management'))).toBe('/dashboard');
    expect(firstAllowedUrl(user('restaurant'))).toBe('/restauracion/reservas');
  });

  it('starts at the first section of an area they have in part', () => {
    expect(firstAllowedUrl(user('management.cash', 'management.sales'))).toBe('/gestion/ventas');
    expect(firstAllowedUrl({ role: 'admin', sections: [] })).toBe('/admin/usuarios');
  });

  it('lands on the exports only without another screen', () => {
    expect(firstAllowedUrl(user('management.sales', 'management.exports'))).toBe('/gestion/ventas');
    expect(firstAllowedUrl(user('management.exports'))).toBe('/exportacion');
  });

  it('without any section, the own account', () => {
    expect(firstAllowedUrl(user())).toBe('/cuenta');
    expect(firstAllowedUrl(null)).toBe('/cuenta');
  });
});

describe('canVisit', () => {
  it('each section needs its service, sub-pages included', () => {
    const ana = user('personal');
    for (const url of ['/notas', '/listas/compras', '/calendario', '/gastos/cuentas']) {
      expect(canVisit(ana, url), url).toBe(true);
    }
    expect(canVisit(ana, '/gestion/stock')).toBe(false);
    expect(canVisit(ana, '/restauracion/reservas')).toBe(false);
    const luis = user('management', 'restaurant');
    expect(canVisit(luis, '/notas')).toBe(false);
    expect(canVisit(luis, '/gastos/cuentas')).toBe(false);
  });

  it('a section alone opens its screens and not its neighbours', () => {
    const seller = user('management.sales');
    expect(canVisit(seller, '/gestion/ventas?cambio=1')).toBe(true);
    expect(canVisit(seller, '/gestion/tickets')).toBe(false);
    expect(canVisit(seller, '/gestion/tickets/formato')).toBe(false);
    expect(canVisit(user('management.tickets'), '/gestion/tickets/formato')).toBe(true);
    // An address of the area that is none of its sections takes any of them.
    expect(canVisit(seller, '/gestion')).toBe(true);
    expect(canVisit(user('personal'), '/gestion')).toBe(false);
  });

  it('management screens outside the bar need management too', () => {
    expect(canVisit(user('personal', 'restaurant'), '/gestion/tickets/formato')).toBe(false);
    expect(canVisit(user('management'), '/gestion/tickets/formato')).toBe(true);
  });

  it('the administration is for admins only', () => {
    expect(canVisit(user(...SERVICE_IDS), '/admin/usuarios/abc')).toBe(false);
    expect(canVisit(admin, '/admin/actividad')).toBe(true);
  });

  it('the root, the own account and public pages are open to everyone', () => {
    for (const url of ['/', '/cuenta', '/cuenta/contrasena', '/restablecer?token=x', '/login']) {
      expect(canVisit(user(), url)).toBe(true);
    }
  });
});

describe('restaurant area', () => {
  it('lives under /restauracion with its four sections, Reservas first', () => {
    const area = areaById('restauracion');
    expect(area.label).toBe('Restauración');
    expect(area.sections.map((s) => s.label)).toEqual(['Reservas', 'Servicio', 'Plano', 'Ajustes']);
  });

  it('areaOf and sectionOf know its addresses', () => {
    expect(areaOf('/restauracion/plano?plan=1')).toBe('restauracion');
    expect(areaOf('/restauracionx')).toBe('personal');
    expect(sectionOf('/restauracion/servicio')?.label).toBe('Servicio');
  });

  it('is shown only with the restaurant service, apart from Gestión', () => {
    expect(visibleAreas(user('personal')).map((a) => a.id)).not.toContain('restauracion');
    expect(visibleAreas(user('management')).map((a) => a.id)).not.toContain('restauracion');
    const areas = visibleAreas(user('restaurant'));
    expect(areas.map((a) => a.id)).toEqual(['restauracion']);
  });

  it('canVisit needs the restaurant for every restaurant address, unknown sub-pages included', () => {
    expect(canVisit(user('personal'), '/restauracion/reservas')).toBe(false);
    expect(canVisit(user('management'), '/restauracion/otra')).toBe(false);
    expect(canVisit(user('restaurant'), '/restauracion/plano')).toBe(true);
    expect(canVisit(user('restaurant'), '/restauracion/otra')).toBe(true);
  });

  it('navDirection follows its order', () => {
    expect(navDirection('/restauracion/reservas', '/restauracion/plano')).toBe('forward');
    expect(navDirection('/restauracion/ajustes', '/restauracion/servicio')).toBe('back');
    expect(navDirection('/gestion/stock', '/restauracion/plano')).toBe('fade');
  });
});

describe('the addresses of the app', () => {
  it('cannot be the page of any business, whose address is just its name', () => {
    const screens = routes.flatMap((r) => [r, ...(r.children ?? [])]).map((r) => r.path!);
    const areas = AREAS.flatMap((area) => area.sections.map((s) => s.url.split('/')[1]!));
    const names = [...new Set([...screens, ...areas])].filter((n) => /^[a-z]/.test(n));
    expect(names).toContain('citas');
    expect(names.filter((name) => !isReservedSlug(name))).toEqual([]);
    expect(isReservedSlug('api')).toBe(true);
  });
});
