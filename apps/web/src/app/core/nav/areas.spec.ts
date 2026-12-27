import { SERVICE_IDS, type ServiceId } from '@rayrecords/shared';
import {
  AREAS,
  areaById,
  areaOf,
  canVisit,
  firstAllowedUrl,
  navDirection,
  sectionOf,
  visibleAreas,
} from './areas';

const admin = { role: 'admin' as const, services: [...SERVICE_IDS] };
const user = (...services: ServiceId[]) => ({ role: 'user' as const, services });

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
  it('each area home is one of its own sections', () => {
    for (const area of AREAS) {
      expect(area.sections.map((s) => s.url)).toContain(area.home);
    }
  });

  it('every section address belongs to the area that lists it', () => {
    for (const area of AREAS) {
      for (const section of area.sections) expect(areaOf(section.url)).toBe(area.id);
    }
  });

  it('areaById finds the area', () => {
    expect(areaById('gestion').label).toBe('Gestión');
  });
});

describe('navDirection', () => {
  it('goes forward or back along the tabs of the same area', () => {
    expect(navDirection('/notas', '/listas')).toBe('forward');
    expect(navDirection('/gastos', '/calendario')).toBe('back');
    expect(navDirection('/gestion/dashboard', '/gestion/tickets')).toBe('forward');
    expect(navDirection('/gestion/ventas', '/gestion/stock')).toBe('back');
  });

  it('just fades between areas, within one section and for unknown addresses', () => {
    expect(navDirection('/notas', '/gestion/dashboard')).toBe('fade');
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

  it('an admin sees the five areas with every section', () => {
    const areas = visibleAreas(admin);
    expect(ids(areas)).toEqual(['personal', 'gestion', 'restauracion', 'citas', 'admin']);
    expect(urls(areas, 'personal')).toEqual(['/notas', '/listas', '/calendario', '/gastos']);
    expect(urls(areas, 'admin')).toEqual(['/admin/usuarios', '/admin/actividad']);
  });

  it('a user with every service never sees the administration', () => {
    expect(ids(visibleAreas(user(...SERVICE_IDS)))).toEqual([
      'personal',
      'gestion',
      'restauracion',
      'citas',
    ]);
  });

  it('the personal service opens the whole personal area, and only it', () => {
    const areas = visibleAreas(user('personal'));
    expect(ids(areas)).toEqual(['personal']);
    expect(urls(areas, 'personal')).toEqual(['/notas', '/listas', '/calendario', '/gastos']);
    expect(areas[0]?.home).toBe('/notas');
  });

  it('an area whose access the user lacks is hidden', () => {
    const areas = visibleAreas(user('management'));
    expect(ids(areas)).toEqual(['gestion']);
    expect(areas[0]?.home).toBe('/gestion/dashboard');
    expect(ids(visibleAreas(user('restaurant')))).toEqual(['restauracion']);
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
    expect(firstAllowedUrl(user('restaurant', 'management'))).toBe('/gestion/dashboard');
    expect(firstAllowedUrl(user('restaurant'))).toBe('/restauracion/reservas');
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

  it('management screens outside the bar need management too', () => {
    expect(canVisit(user('personal', 'restaurant'), '/gestion/tickets/formato')).toBe(false);
    expect(canVisit(user('management'), '/gestion/exportacion')).toBe(true);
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
    expect(area.shortLabel).toBe('Resto');
    expect(area.home).toBe('/restauracion/reservas');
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
    expect(areas.find((a) => a.id === 'restauracion')?.home).toBe('/restauracion/reservas');
  });

  it('canVisit needs the restaurant for every restaurant address, unknown sub-pages included', () => {
    expect(canVisit(user('personal'), '/restauracion/reservas')).toBe(false);
    expect(canVisit(user('management'), '/restauracion/otra')).toBe(false);
    expect(canVisit(user('restaurant'), '/restauracion/plano')).toBe(true);
    expect(canVisit(user('restaurant'), '/restauracion/otra')).toBe(true);
  });

  it('navDirection follows its tabs', () => {
    expect(navDirection('/restauracion/reservas', '/restauracion/plano')).toBe('forward');
    expect(navDirection('/restauracion/ajustes', '/restauracion/servicio')).toBe('back');
    expect(navDirection('/gestion/stock', '/restauracion/plano')).toBe('fade');
  });
});
