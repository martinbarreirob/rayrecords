import {
  DEFAULT_APPOINTMENT_SETTINGS,
  DEFAULT_TIME_ZONE,
  SAMPLE_SALON_SERVICES,
  TEAM_SECTION,
  addDays,
  todayIn,
  type AppointmentStaff,
  type BookingPage,
} from '@rayrecords/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, freshAddress, type TestUser } from '../../test/harness';

const h = await createHarness();

const PAGE: BookingPage = {
  slug: 'clinica-lua',
  enabled: true,
  name: 'Clínica Lúa',
  intro: '',
  address: '',
  phone: '',
  email: '',
  legalName: '',
  taxId: '',
};

describe.skipIf(!h)('the appointments of a team (integration)', () => {
  const harness = h!;
  let team: TestUser;
  const day = addDays(todayIn(DEFAULT_TIME_ZONE), 7);
  const person = (id: string, name: string, extra: Partial<AppointmentStaff> = {}) => ({
    id,
    name,
    position: '',
    color: 'blue' as const,
    serviceIds: null,
    week: null,
    exceptions: [],
    online: true,
    ...extra,
  });
  const laura = person('main', 'Laura');
  const andres = person('andres', 'Andrés', { serviceIds: ['corte-completo'] });
  const settings = (staff: AppointmentStaff[]) => ({
    ...structuredClone(DEFAULT_APPOINTMENT_SETTINGS),
    services: structuredClone(SAMPLE_SALON_SERVICES),
    staff,
    week: Array.from({ length: 7 }, () => [{ start: '10:00', end: '12:00' }]),
    rules: { ...DEFAULT_APPOINTMENT_SETTINGS.rules, slotMinutes: 30, maxActivePerClient: 20 },
  });
  const setStaff = (staff: AppointmentStaff[]) =>
    team.call('PATCH', '/appointments/settings', { staff });
  const add = (extra: object = {}) =>
    team.call('POST', '/appointments', {
      kind: 'appointment',
      staffId: 'main',
      date: day,
      time: '10:00',
      serviceId: 'corte-completo',
      name: 'Iria',
      ...extra,
    });
  const visit = async (method: 'GET' | 'POST', path: string, payload?: object) => {
    const response = await harness.app.inject({
      method,
      url: `/api/book/clinica-lua${path}`,
      remoteAddress: freshAddress(),
      ...(payload && { payload }),
    });
    return { status: response.statusCode, body: response.json() };
  };
  const timesOf = async (serviceId: string): Promise<string[]> => {
    const { body } = await visit('GET', `/times?serviceId=${serviceId}&from=${day}&to=${day}`);
    return body[0]?.times ?? [];
  };
  const book = (time: string, serviceId = 'corte-completo') =>
    visit('POST', '/appointments', {
      serviceId,
      date: day,
      time,
      name: 'Hugo',
      phone: '600 112 233',
      email: 'hugo@example.com',
    });

  beforeAll(async () => {
    team = await harness.createUser('clinica', 'clinica_', {
      services: ['appointments.agenda', 'appointments.services', 'appointments.page', TEAM_SECTION],
    });
  });
  beforeEach(async () => {
    await (await harness.database.forUser('clinica_')).appointments.deleteMany({});
    const saved = await team.call('PATCH', '/appointments/settings', settings([laura, andres]));
    expect(saved.status).toBe(200);
    expect((await team.call('PUT', '/appointments/page', PAGE)).status).toBe(200);
  });
  afterAll(() => harness.close());

  it('gives two people the same time, and one person only once', async () => {
    const first = await add();
    expect(first.body).toMatchObject({ staffId: 'main', staffName: 'Laura' });
    expect((await add({ staffId: 'andres' })).status).toBe(201);
    expect((await add()).body.error.code).toBe('slot_busy');
    expect((await add({ staffId: 'nadie' })).body.error.code).toBe('unknown_staff');
    expect((await add({ staffId: undefined })).body.error.code).toBe('unknown_staff');
  });

  it('moves an appointment to another person, unless they are taken', async () => {
    const mine = (await add()).body;
    const other = (await add({ staffId: 'andres' })).body;
    const move = (id: string, body: object) => team.call('PATCH', `/appointments/${id}`, body);
    expect((await move(mine.id, { staffId: 'andres' })).body.error.code).toBe('slot_busy');
    const moved = await move(mine.id, { staffId: 'andres', time: '11:00' });
    expect(moved.body).toMatchObject({ staffId: 'andres', staffName: 'Andrés', time: '11:00' });
    // The time it had is free again.
    expect((await move(other.id, { staffId: 'main' })).status).toBe(200);
  });

  it('offers online the time of whoever does the service, and shares out the bookings', async () => {
    expect(await timesOf('corte-completo')).toEqual(['10:00', '10:30', '11:00', '11:30']);
    const who = [(await book('10:00')).body, (await book('10:00')).body].map(
      (result) => result.appointment.staffName,
    );
    expect(who.sort()).toEqual(['Andrés', 'Laura']);
    expect((await book('10:00')).body.error.code).toBe('time_taken');
    expect(await timesOf('corte-completo')).toEqual(['10:30', '11:00', '11:30']);
    // Only Laura does this one, and she is taken at ten.
    expect(await timesOf('corte-sencillo')).toEqual(['10:30', '11:00', '11:30']);
  });

  it('never gives one time twice to two clients at once', async () => {
    const results = await Promise.all(['10:30', '10:30', '10:30', '10:30'].map((t) => book(t)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
  });

  it('offers no service that nobody does online', async () => {
    await setStaff([{ ...laura, online: false }, andres]);
    const { services } = (await visit('GET', '')).body;
    expect(services.map((s: { id: string }) => s.id)).toEqual(['corte-completo']);
    expect(await timesOf('corte-sencillo')).toEqual([]);
  });

  it('keeps to the hours of each person', async () => {
    const off = { from: day, to: day, ranges: [], label: 'Vacaciones' };
    await setStaff([{ ...laura, exceptions: [off] }, andres]);
    expect(await timesOf('corte-sencillo')).toEqual([]);
    expect((await book('10:00')).body.appointment.staffName).toBe('Andrés');
  });

  it('lets nobody go with appointments to come', async () => {
    const { id } = (await add({ staffId: 'andres' })).body;
    const refused = await setStaff([laura]);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({ code: 'staff_busy' });
    expect(refused.body.error.message).toContain('Andrés tiene una cita');
    await team.call('POST', `/appointments/${id}/status`, { status: 'cancelled' });
    expect((await setStaff([laura])).body.staff).toHaveLength(1);
  });

  it('back to one person, anything in the agenda takes the time', async () => {
    await add({ staffId: 'andres' });
    const { users } = harness.database.collections;
    const only = (sections: string[]) =>
      users.updateOne({ username: 'clinica' }, { $set: { sections: sections as never } });
    await only(['appointments.agenda', 'appointments.services', 'appointments.page']);
    try {
      expect((await add({ staffId: 'main' })).body.error.code).toBe('slot_busy');
      const later = (await add({ time: '11:00' })).body;
      expect(later.staffId).toBe('main');
      expect(later.staffName).toBeUndefined();
      expect(await timesOf('corte-completo')).toEqual(['10:30', '11:30']);
      // The people are kept for when it is a team again, and only a team changes them.
      expect((await setStaff([])).status).toBe(403);
      expect((await team.call('GET', '/appointments/settings')).body.staff).toHaveLength(2);
    } finally {
      await only([
        'appointments.agenda',
        'appointments.staff',
        'appointments.services',
        'appointments.page',
      ]);
    }
  });
});
