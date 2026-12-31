import { modalSave } from '../../core/ui/modal.testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import {
  BASE_SECTIONS,
  DEFAULT_APPOINTMENT_SETTINGS,
  DEFAULT_TIME_ZONE,
  TEAM_SECTION,
  addDays,
  todayIn,
  type Appointment,
  type AppointmentSettings,
  type AppointmentSettingsState,
  type AppointmentStaff,
} from '@rayrecords/shared';
import { of } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { signIn } from '../../core/auth/sign-in.testing';
import { DateField } from '../../core/ui/date-field';
import { AgendaPage } from './agenda-page';
import { ServicesPage } from './services-page';
import { StaffPage } from './staff-page';

const today = todayIn(DEFAULT_TIME_ZONE);
const service = (id: string, name: string, minutes: number) => ({
  id,
  name,
  minutes,
  priceCents: 3000,
  fromPrice: false,
  online: true,
  color: 'grey' as const,
});
const person = (id: string, name: string, patch: Partial<AppointmentStaff> = {}) => ({
  id,
  name,
  position: '',
  color: 'blue' as const,
  serviceIds: null,
  week: null,
  exceptions: [],
  online: true,
  ...patch,
});
const laura = person('main', 'Laura', { position: 'Odontología' });
const pablo = person('pablo', 'Pablo', { color: 'amber', serviceIds: ['higiene'] });
const team: AppointmentSettingsState = {
  ...DEFAULT_APPOINTMENT_SETTINGS,
  services: [service('higiene', 'Higiene', 30), service('empaste', 'Empaste', 60)],
  staff: [laura, pablo],
  // Open every day, so no test depends on the one it runs on.
  week: Array.from({ length: 7 }, () => [{ start: '09:00', end: '21:00' }]),
  scheduled: true,
  version: 1,
};
const visit = (id: string, staffId: string, time: string, patch: Partial<Appointment> = {}) =>
  ({
    id: id.repeat(24),
    kind: 'appointment',
    staffId,
    date: today,
    time,
    minutes: 30,
    serviceId: 'higiene',
    serviceName: 'Higiene',
    name: `Cliente ${id}`,
    status: 'confirmed',
    source: 'manual',
    createdAt: `${today}T08:00:00.000Z`,
    updatedAt: `${today}T08:00:00.000Z`,
    ...patch,
  }) as Appointment;

const buttonIn = (root: ParentNode, text: string) => {
  const all = [...root.querySelectorAll('button')].map((b) => [b, b.textContent.trim()] as const);
  const found = (all.find(([, t]) => t === text) ?? all.find(([, t]) => t.startsWith(text)))?.[0];
  if (!found) throw new Error(`No button «${text}»`);
  return found;
};
const type = (selector: string, value: string, event = 'input') => {
  const field = document.querySelector<HTMLInputElement>(selector)!;
  field.value = value;
  field.dispatchEvent(new Event(event));
};

/** Opens a screen for an account with a team, over an API that keeps what is saved. */
async function open<T>(
  page: new () => T,
  { from = team, items = [] as Appointment[], sections = [...BASE_SECTIONS, TEAM_SECTION] } = {},
) {
  let stored = from;
  const save = vi.fn((parts: Partial<AppointmentSettings>) => {
    stored = { ...stored, ...parts, version: stored.version + 1 };
    return of(stored);
  });
  const create = vi.fn((_: object) => of(visit('n', 'main', '10:00')));
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      {
        provide: ApiClient,
        useValue: {
          products: () => of([]),
          appointmentClients: () => of([]),
          appointmentSettings: () => of(stored),
          saveAppointmentSettings: save,
          appointments: () => of(items),
          createAppointment: create,
        },
      },
    ],
  });
  signIn({ sections });
  const fixture: ComponentFixture<T> = TestBed.createComponent(page);
  await fixture.whenStable();
  return {
    fixture,
    root: fixture.nativeElement as HTMLElement,
    save,
    create,
    stored: () => stored,
  };
}

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('the agenda of a team', () => {
  const items = [visit('a', 'main', '10:00'), visit('b', 'pablo', '10:15')];

  it('has a column for each person of the day, and writes in the one pressed', async () => {
    const { fixture, root, create } = await open(AgendaPage, { items });
    buttonIn(root, 'Día').click();
    await fixture.whenStable();
    expect([...root.querySelectorAll('.head strong')].map((h) => h.textContent)).toEqual([
      'Laura',
      'Pablo',
    ]);
    // Each in the colour of whoever gives it.
    expect(root.querySelectorAll('.column')[1]!.querySelector('.item')?.classList).toContain(
      'hue-amber',
    );
    const column = root.querySelectorAll<HTMLElement>('.column')[1]!;
    column.getBoundingClientRect = () => ({ top: 0, height: 720 }) as DOMRect;
    column.dispatchEvent(new MouseEvent('click', { clientY: 180 }));
    await fixture.whenStable();
    type('#quick-name', 'Noa');
    buttonIn(document, 'Añadir cita').click();
    expect(create.mock.calls[0]![0]).toMatchObject({ staffId: 'pablo', time: '12:00' });
    fixture.destroy();
  });

  it('counts the week by hours, and an hour opens with who is in it', async () => {
    const { fixture, root } = await open(AgendaPage, { items });
    const cell = [...root.querySelectorAll<HTMLElement>('app-hour-cell button')].find((b) =>
      b.textContent?.includes('2 citas'),
    )!;
    expect(cell.getAttribute('aria-label')).toBe('10:00, 2 citas');
    expect(cell.textContent).toContain('Cliente a');
    expect(root.querySelectorAll('.item')).toHaveLength(0);
    cell.click();
    await fixture.whenStable();
    const menu = document.querySelector('app-hour-menu')!;
    expect(menu.textContent).toContain('Cliente b');
    expect(menu.textContent).toContain('Pablo');
    fixture.destroy();
  });

  it('with one person picked it is theirs alone', async () => {
    const { fixture, root } = await open(AgendaPage, { items });
    fixture.componentInstance['pickPerson']('pablo');
    await fixture.whenStable();
    expect(root.querySelectorAll('app-hour-cell')).toHaveLength(0);
    expect([...root.querySelectorAll('.item .name')].map((n) => n.textContent)).toEqual([
      'Cliente b',
    ]);
    fixture.destroy();
  });

  it('gives a new appointment and a walk-in to whoever is on screen', async () => {
    const { fixture, create } = await open(AgendaPage);
    const page = fixture.componentInstance;
    page['walkInWith'].set('main');
    page['pickPerson']('pablo');
    page['walkIn'](30);
    expect(create.mock.calls[0]![0]).toMatchObject({ kind: 'block', staffId: 'pablo' });
    page['openNew']();
    await fixture.whenStable();
    type('#quick-name', 'Noa');
    type('#quick-time', '10:00');
    buttonIn(document, 'Añadir cita').click();
    expect(create.mock.calls[1]![0]).toMatchObject({ kind: 'appointment', staffId: 'pablo' });
    fixture.destroy();
  });

  it('proposes for a walk-in somebody who is at work', async () => {
    const always = Array.from({ length: 7 }, () => [{ start: '00:00', end: '23:59' }]);
    const off = { from: today, to: today, ranges: [], label: 'Vacaciones' };
    const { fixture } = await open(AgendaPage, {
      from: { ...team, week: always, staff: [{ ...laura, exceptions: [off] }, pablo] },
    });
    expect(fixture.componentInstance['walkInPerson']()?.id).toBe('pablo');
    fixture.destroy();
  });

  it('is of one person without the section, whoever the settings still keep', async () => {
    const { fixture, root } = await open(AgendaPage, { items, sections: [...BASE_SECTIONS] });
    expect(root.querySelector('.person-button')).toBeNull();
    expect(root.querySelectorAll('.item')).toHaveLength(2);
    fixture.destroy();
  });
});

describe('the agenda on a phone', () => {
  it('goes from the day to the summary of the week and back', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width') || query.includes('width <'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const tomorrow = addDays(today, 1);
    const { fixture, root } = await open(AgendaPage, {
      from: { ...team, staff: [] },
      items: [
        visit('a', 'main', '23:55', { minutes: 5 }),
        visit('b', 'main', '10:00', { date: tomorrow }),
      ],
    });
    expect(root.querySelector('app-agenda-day')).not.toBeNull();
    buttonIn(root.querySelector('.float-bar')!, 'Semana').click();
    await fixture.whenStable();
    expect(root.querySelector('app-week-summary')).not.toBeNull();
    expect(localStorage.getItem('rayrecords.appointments.view')).toBeNull();
    buttonIn(root.querySelector('.float-bar')!, 'Día').click();
    await fixture.whenStable();
    // An appointment opens with what is done most.
    [...root.querySelectorAll<HTMLElement>('button.row')]
      .find((r) => r.textContent?.includes('Cliente a'))!
      .click();
    await fixture.whenStable();
    expect(document.querySelector('app-appointment-details')?.textContent).toContain('Atendida');
    fixture.destroy();
  });
});

describe('StaffPage', () => {
  it('the first person takes the agenda there was; the next ones, an id of their own', async () => {
    const { fixture, root, stored } = await open(StaffPage, { from: { ...team, staff: [] } });
    const add = async (name: string) => {
      buttonIn(root, 'Añadir persona').click();
      await fixture.whenStable();
      type('app-card-modal input[id$="-name"]', name);
      document.querySelector('app-staff-form form')!.dispatchEvent(new Event('submit'));
      await fixture.whenStable();
      fixture.componentInstance['form'].set(null);
      await fixture.whenStable();
    };
    await add('Laura');
    await add('Andrés');
    expect(stored().staff.map((p) => p.id)).toEqual(['main', 'andres']);
    expect(stored().staff[0]!.color).not.toBe(stored().staff[1]!.color);
    fixture.destroy();
  });

  it('edits in the modal: a position of others, and only some services', async () => {
    const { fixture, root, stored } = await open(StaffPage);
    root.querySelector<HTMLElement>('[data-staff="pablo"] .open')!.click();
    await fixture.whenStable();
    root.querySelector<HTMLElement>('app-staff-form app-dropdown button')!.click();
    await fixture.whenStable();
    const option = [...document.querySelectorAll<HTMLElement>('.dd-opt')].find((o) =>
      o.textContent?.includes('Odontología'),
    )!;
    expect(option.textContent).toContain('Laura');
    option.click();
    buttonIn(root, 'Higiene').click();
    await fixture.whenStable();
    const submit = () =>
      root.querySelector('app-staff-form form')!.dispatchEvent(new Event('submit'));
    submit();
    await fixture.whenStable();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('al menos un servicio');
    buttonIn(root, 'Empaste').click();
    submit();
    expect(stored().staff[1]).toMatchObject({ position: 'Odontología', serviceIds: ['empaste'] });
    fixture.destroy();
  });

  it('gives hours of their own and days off, and warns of the appointments in them', async () => {
    const from = addDays(today, 3);
    const items = [visit('a', 'pablo', '10:00', { date: from })];
    const { fixture, stored } = await open(StaffPage, { items });
    fixture.componentInstance['edit'](pablo, true);
    await fixture.whenStable();
    const modal = () => document.querySelector('app-card-modal .panel')!;
    buttonIn(modal(), 'Propio').click();
    await fixture.whenStable();
    modal().querySelector<HTMLElement>('app-week-editor [aria-label="domingo"]')!.click();
    buttonIn(modal(), 'Días libres').click();
    await fixture.whenStable();
    for (const field of fixture.debugElement.queryAll(By.directive(DateField))) {
      (field.componentInstance as DateField).value.set(from);
    }
    await fixture.whenStable();
    expect(modal().textContent).toContain('Tiene 1 cita esos días');
    buttonIn(modal(), 'Añadir').click();
    await fixture.whenStable();
    expect(modal().textContent).toContain('Libra domingo');
    buttonIn(modal(), 'Guardar').click();
    const saved = stored().staff[1]!;
    expect(saved.week![6]).toEqual([]);
    expect(saved.week![0]).toEqual(team.week[0]);
    expect(saved.exceptions).toEqual([{ from, to: from, ranges: [], label: 'Vacaciones' }]);
    // The business keeps its own.
    expect(stored().week).toEqual(team.week);
    fixture.destroy();
  });

  it('asks before deleting somebody, saying what must be done before', async () => {
    const { fixture, stored } = await open(StaffPage);
    fixture.componentInstance['removing'].set(pablo);
    await fixture.whenStable();
    expect(document.body.textContent).toContain(
      'antes hay que dársela a otra persona o cancelarla',
    );
    expect(stored().staff).toHaveLength(2);
    modalSave().click();
    expect(stored().staff.map((p) => p.id)).toEqual(['main']);
    fixture.destroy();
  });
});

describe('the services of a team', () => {
  it('say who does each', async () => {
    const nobody = { ...laura, serviceIds: ['higiene'] };
    const { fixture, root } = await open(ServicesPage, {
      from: { ...team, staff: [nobody, pablo] },
    });
    const who = (id: string) =>
      root.querySelector(`[data-service="${id}"] .who span`)?.textContent?.trim();
    expect(who('higiene')).toBe('Todo el personal');
    expect(who('empaste')).toBe('Nadie lo hace');
    fixture.destroy();
  });
});
