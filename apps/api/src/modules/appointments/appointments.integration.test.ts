import {
  DEFAULT_APPOINTMENT_SETTINGS,
  DEFAULT_TIME_ZONE,
  SAMPLE_SALON_SERVICES,
  addDays,
  todayIn,
  type AppointmentSettings,
  type BookingPage,
} from '@rayrecords/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { MailMessage } from '../../mail/mailer';
import { createHarness, freshAddress, type TestUser } from '../../test/harness';

const sent: MailMessage[] = [];
let failing = false;
const h = await createHarness({
  mailer: {
    send: async (message) => {
      if (failing) throw new Error('down');
      sent.push(message);
    },
  },
});

const PAGE: BookingPage = {
  slug: 'peluqueria-lua',
  enabled: true,
  name: 'Peluquería Lúa',
  intro: '',
  address: 'Rúa Nova 18',
  phone: '981 555 012',
  email: 'lua@example.com',
  legalName: 'Lúa Peluqueros, S. L.',
  taxId: 'B00000000',
};
const client = { name: 'Iria', phone: '600 112 233', email: 'iria@example.com' };

describe.skipIf(!h)('appointments (integration)', () => {
  const harness = h!;
  let salon: TestUser;
  const day = addDays(todayIn(DEFAULT_TIME_ZONE), 7);
  /** Open every day, so the tests do not depend on today's weekday. */
  const settings = (
    rules: Partial<AppointmentSettings['rules']> = {},
  ): Omit<AppointmentSettings, 'staff'> => ({
    exceptions: [],
    services: [
      ...structuredClone(SAMPLE_SALON_SERVICES),
      {
        id: 'interno',
        name: 'Interno',
        minutes: 60,
        priceCents: null,
        fromPrice: false,
        online: false,
        color: 'grey',
      },
    ],
    week: Array.from({ length: 7 }, () => [{ start: '10:00', end: '14:00' }]),
    rules: { ...DEFAULT_APPOINTMENT_SETTINGS.rules, ...rules },
  });

  /** A request with no session, from an address of its own. */
  const visit = async (method: 'GET' | 'POST', path: string, payload?: object) => {
    const response = await harness.app.inject({
      method,
      url: `/api/book/${path}`,
      remoteAddress: freshAddress(),
      ...(payload && { payload }),
    });
    const json = String(response.headers['content-type']).includes('json');
    return { status: response.statusCode, body: json ? response.json() : response.body };
  };
  const book = (extra: object = {}) =>
    visit('POST', 'peluqueria-lua/appointments', {
      serviceId: 'corte-completo',
      date: day,
      time: '11:00',
      ...client,
      ...extra,
    });
  const timesOf = async (serviceId = 'corte-completo'): Promise<string[]> => {
    const query = `serviceId=${serviceId}&from=${day}&to=${day}`;
    const { body } = await visit('GET', `peluqueria-lua/times?${query}`);
    return body[0]?.times ?? [];
  };
  const agenda = async () =>
    (await salon.call('GET', `/appointments?from=${day}&to=${addDays(day, 1)}`)).body;
  const data = () => harness.database.forUser('lua_');
  const idle = () => harness.app.appointmentMails.idle();

  beforeAll(async () => {
    salon = await harness.createUser('lua', 'lua_', { services: ['appointments'] });
  });
  beforeEach(async () => {
    failing = false;
    await idle();
    sent.length = 0;
    await (await data()).appointments.deleteMany({});
    expect((await salon.call('PATCH', '/appointments/settings', settings())).status).toBe(200);
    expect((await salon.call('PUT', '/appointments/page', PAGE)).status).toBe(200);
  });
  afterAll(() => harness.close());

  describe('settings and page', () => {
    it('refuses settings that do not fit together', async () => {
      const bad = settings();
      bad.week[0] = [{ start: '14:00', end: '10:00' }];
      const response = await salon.call('PATCH', '/appointments/settings', bad);
      expect(response.status).toBe(400);
      expect(response.body.error.details[0].path).toBe('week.0');
    });

    it('changes only the part sent, and knows whether the hours were ever set', async () => {
      const fresh = await harness.createUser('estrena', 'estrena_', { services: ['appointments'] });
      const patch = async (body: object) =>
        (await fresh.call('PATCH', '/appointments/settings', body)).body;
      expect((await fresh.call('GET', '/appointments/settings')).body.scheduled).toBe(false);
      const { services, week, rules } = settings({ slotMinutes: 30 });
      expect(await patch({ services })).toMatchObject({ scheduled: false, services });
      expect(await patch({ week })).toMatchObject({ scheduled: true, services, week });
      expect(await patch({ rules })).toMatchObject({ services, week, rules });
    });

    it('refuses a change worked out from settings that are no longer the ones there', async () => {
      const { version } = (await salon.call('GET', '/appointments/settings')).body;
      const save = () =>
        salon.call('PATCH', '/appointments/settings', { rules: settings().rules, version });
      expect((await save()).body.version).toBe(version + 1);
      const late = await save();
      expect(late.status).toBe(409);
      expect(late.body.error.code).toBe('settings_changed');
    });

    it('offers no hours until the business says which ones it has', async () => {
      const fresh = await harness.createUser('recien', 'recien_', { services: ['appointments'] });
      const { services } = settings();
      await fresh.call('PATCH', '/appointments/settings', { services });
      await fresh.call('PUT', '/appointments/page', { ...PAGE, slug: 'salon-nova' });
      const query = `serviceId=corte-completo&from=${day}&to=${addDays(day, 6)}`;
      expect((await visit('GET', 'salon-nova')).body).toMatchObject({
        accepting: false,
        services: [],
        today: null,
      });
      expect((await visit('GET', `salon-nova/times?${query}`)).body).toEqual([]);
      await fresh.call('PATCH', '/appointments/settings', { week: settings().week });
      expect((await visit('GET', 'salon-nova')).body.accepting).toBe(true);
      expect((await visit('GET', `salon-nova/times?${query}`)).body).toHaveLength(7);
    });

    it('refuses the username, a taken address and a page with no address', async () => {
      const put = (user: TestUser, page: Partial<BookingPage>) =>
        user.call('PUT', '/appointments/page', { ...PAGE, ...page });
      expect((await put(salon, { slug: 'lua' })).body.error.code).toBe('page_invalid');
      const other = await harness.createUser('otra', 'otra_', { services: ['appointments'] });
      expect((await put(other, { slug: '' })).status).toBe(400);
      expect((await put(other, {})).body.error.code).toBe('slug_taken');
      const free = async (user: TestUser, slug: string) =>
        (await user.call('GET', `/appointments/page/free?slug=${slug}`)).body.free;
      expect(await free(other, PAGE.slug)).toBe(false);
      expect(await free(salon, PAGE.slug)).toBe(true);
      expect(await free(other, 'citas')).toBe(false);
      expect(await free(other, 'barberia-pepe')).toBe(true);
    });

    it('an earlier address still leads to the page, and nobody else can take it', async () => {
      await salon.call('PUT', '/appointments/page', { ...PAGE, slug: 'lua-nova' });
      const page = await visit('GET', 'peluqueria-lua');
      expect(page.body.slug).toBe('lua-nova');
      const other = await harness.signIn('otra');
      expect((await other.call('PUT', '/appointments/page', PAGE)).body.error.code).toBe(
        'slug_taken',
      );
    });

    it('keeps the demo account from publishing or emailing anything', async () => {
      const demo = await harness.createUser('muestra', 'demo_');
      const { users } = harness.database.collections;
      await users.updateOne({ username: 'muestra' }, { $set: { demo: true } });
      expect((await demo.call('PUT', '/appointments/page', PAGE)).body.error.code).toBe(
        'demo_locked',
      );
      await demo.call('PATCH', '/appointments/settings', settings());
      const created = await demo.call('POST', '/appointments', {
        kind: 'appointment',
        date: day,
        time: '10:00',
        serviceId: 'solo-barba',
        ...client,
      });
      expect(created.status).toBe(201);
      await idle();
      expect(sent).toEqual([]);
    });
  });

  describe('the public page', () => {
    it('shows only what is offered online', async () => {
      const { status, body } = await visit('GET', 'PELUQUERIA-LUA');
      expect(status).toBe(200);
      expect(body.services.map((s: { id: string }) => s.id)).not.toContain('interno');
      expect(body).not.toHaveProperty('email');
      expect(body.today).toEqual([{ start: '10:00', end: '14:00' }]);
      for (const service of body.services) {
        expect(service).not.toHaveProperty('color');
        expect(service.next.time).toMatch(/^1[0-3]:/);
      }
    });

    it('does not exist for a disabled account or one without the service', async () => {
      const { users } = harness.database.collections;
      expect((await visit('GET', 'no-existe')).status).toBe(404);
      await users.updateOne({ username: 'lua' }, { $set: { services: ['personal'] } });
      expect((await visit('GET', 'peluqueria-lua')).status).toBe(404);
      await users.updateOne(
        { username: 'lua' },
        { $set: { services: ['appointments'], status: 'disabled' } },
      );
      expect((await visit('GET', 'peluqueria-lua')).status).toBe(404);
      await users.updateOne({ username: 'lua' }, { $set: { status: 'active' } });
      salon = await harness.signIn('lua');
    });

    it('books, takes the time, and tells the client and the business', async () => {
      expect(await timesOf()).toContain('11:00');
      const { status, body } = await book();
      expect(status).toBe(201);
      expect(body.appointment).toMatchObject({ status: 'confirmed', time: '11:00', minutes: 30 });
      const free = await timesOf();
      expect(free).not.toContain('10:45');
      expect(free).not.toContain('11:15');
      expect(free).toContain('11:30');

      await idle();
      expect(sent.map((m) => m.to).sort()).toEqual(['iria@example.com', 'lua@example.com']);
      const mail = sent.find((m) => m.to === 'iria@example.com')!;
      expect(mail.text).toContain(`/peluqueria-lua/cita/${body.token}`);
      expect(mail.replyTo).toBe('lua@example.com');

      const [stored] = await agenda();
      expect(stored).toMatchObject({
        name: 'Iria',
        source: 'online',
        serviceName: 'Corte completo',
      });
      for (const secret of ['token', 'holds', 'phoneKey'])
        expect(stored).not.toHaveProperty(secret);
    });

    it('gives a time to only one of many asking at once', async () => {
      const answers = await Promise.all(
        Array.from({ length: 12 }, (_, i) =>
          book({
            // Different lengths and starts, all over 11:15.
            serviceId: i % 2 ? 'corte-completo' : 'corte-y-barba',
            time: i % 2 ? '11:00' : '10:45',
            phone: `6001122${10 + i}`,
            email: `c${i}@example.com`,
          }),
        ),
      );
      expect(answers.filter((a) => a.status === 201)).toHaveLength(1);
      for (const a of answers) if (a.status !== 201) expect(a.body.error.code).toBe('time_taken');
      expect(await agenda()).toHaveLength(1);
    });

    it('refuses times outside the hours, off the grid or too far ahead, and unknown services', async () => {
      for (const extra of [
        { time: '09:00' },
        { time: '13:45' },
        { time: '11:05' },
        { date: addDays(day, 60) },
        { date: addDays(day, -8) },
      ]) {
        expect((await book(extra)).body.error.code, JSON.stringify(extra)).toBe('time_taken');
      }
      expect((await book({ serviceId: 'interno' })).status).toBe(404);
      expect((await book({ website: 'http://spam' })).status).toBe(400);
    });

    it('never says who holds a time', async () => {
      await book();
      const second = await book({ name: 'Otro', phone: '611111111', email: 'o@example.com' });
      expect(second.status).toBe(409);
      expect(JSON.stringify(second.body)).not.toContain('Iria');
    });

    it('limits what one client holds, by phone however written or by email', async () => {
      expect((await book({ time: '10:00' })).status).toBe(201);
      expect((await book({ time: '10:30', phone: '+34600112233', email: 'b@x.es' })).status).toBe(
        201,
      );
      expect((await book({ time: '12:00', email: 'c@x.es' })).body.error.code).toBe('too_many');
      expect((await book({ time: '12:00', phone: '699999999', email: 'c@x.es' })).status).toBe(201);
    });

    it('limits how often one address may book', async () => {
      const remoteAddress = freshAddress();
      const statuses: number[] = [];
      for (let i = 0; i < 11; i++) {
        const { statusCode } = await harness.app.inject({
          method: 'POST',
          url: '/api/book/peluqueria-lua/appointments',
          remoteAddress,
          payload: { serviceId: 'x', date: day, time: '10:00', ...client },
        });
        statuses.push(statusCode);
      }
      expect(statuses.at(-1)).toBe(429);
    });

    it('a paused page takes no bookings but still lets a client cancel', async () => {
      const { token } = (await book()).body;
      await salon.call('PUT', '/appointments/page', { ...PAGE, enabled: false });
      expect((await visit('GET', 'peluqueria-lua')).body).toMatchObject({
        accepting: false,
        services: [],
      });
      expect((await book({ time: '12:00' })).body.error.code).toBe('not_accepting');
      expect((await visit('POST', `peluqueria-lua/appointments/${token}/cancel`)).body.status).toBe(
        'cancelled',
      );
    });
  });

  describe('the private link', () => {
    it('shows the appointment, gives its calendar file and cancels it, freeing the time', async () => {
      const { token } = (await book()).body;
      const link = `peluqueria-lua/appointments/${token}`;
      expect((await visit('GET', link)).body).toMatchObject({ canCancel: true, name: 'Iria' });
      const file = (await visit('GET', `${link}/calendar.ics`)).body as string;
      expect(file).toContain('BEGIN:VEVENT');
      expect(file).toContain('SUMMARY:Corte completo · Peluquería Lúa');
      await idle();
      sent.length = 0;
      const cancelled = await visit('POST', `${link}/cancel`);
      expect(cancelled.body).toMatchObject({ status: 'cancelled', canCancel: false });
      expect(await timesOf()).toContain('11:00');
      await idle();
      expect(sent).toHaveLength(2);
      expect((await agenda())[0].cancelledBy).toBe('client');
      expect((await visit('GET', `peluqueria-lua/appointments/${'a'.repeat(43)}`)).status).toBe(
        404,
      );
    });

    it('does not cancel after the deadline', async () => {
      const { token } = (await book()).body;
      await salon.call(
        'PATCH',
        '/appointments/settings',
        settings({ cancelNoticeMinutes: 43_200 }),
      );
      const answer = await visit('POST', `peluqueria-lua/appointments/${token}/cancel`);
      expect(answer.body.error.code).toBe('too_late');
    });
  });

  describe('the agenda', () => {
    const add = (extra: object = {}) =>
      salon.call('POST', '/appointments', {
        kind: 'appointment',
        date: day,
        time: '11:00',
        serviceId: 'corte-completo',
        name: 'Mateo',
        ...extra,
      });

    it('a block takes time and can be deleted; an appointment cannot', async () => {
      const block = await salon.call('POST', '/appointments', {
        kind: 'block',
        date: day,
        time: '12:00',
        minutes: 60,
      });
      expect(await timesOf()).not.toContain('12:30');
      expect((await salon.call('DELETE', `/appointments/${block.body.id}`)).status).toBe(204);
      expect(await timesOf()).toContain('12:30');
      expect((await salon.call('DELETE', `/appointments/${(await add()).body.id}`)).status).toBe(
        409,
      );
    });

    it('warns of an overlap and stores it when forced, also twice over the same time', async () => {
      await add();
      const clash = await add({ time: '11:15' });
      expect(clash.body.error).toMatchObject({ code: 'slot_busy' });
      expect(clash.body.error.message).toContain('Mateo');
      expect((await add({ time: '11:15', force: true })).status).toBe(201);
      expect((await add({ force: true })).status).toBe(201);
      expect((await add({ force: true })).status).toBe(201);
      // The time stays taken until every one of them is gone.
      const [first] = await agenda();
      await salon.call('POST', `/appointments/${first.id}/status`, { status: 'cancelled' });
      expect(await timesOf()).not.toContain('11:00');
    });

    it('moves an appointment, telling the client, and not onto another', async () => {
      const { id } = (await add({ email: 'mateo@example.com' })).body;
      await add({ time: '12:00' });
      await idle();
      sent.length = 0;
      expect((await salon.call('PATCH', `/appointments/${id}`, { time: '12:15' })).status).toBe(
        409,
      );
      const moved = await salon.call('PATCH', `/appointments/${id}`, { time: '10:00' });
      expect(moved.body.time).toBe('10:00');
      await idle();
      expect(sent.map((m) => m.subject)[0]).toContain('Tu cita ha cambiado');
      expect(await timesOf()).toContain('11:00');
      // Its own time is no obstacle to a small move.
      expect((await salon.call('PATCH', `/appointments/${id}`, { time: '10:10' })).status).toBe(
        200,
      );
      // A change of the notes tells nobody.
      sent.length = 0;
      await salon.call('PATCH', `/appointments/${id}`, { notes: 'Alergia al tinte' });
      await idle();
      expect(sent).toEqual([]);
    });

    it('brings back a cancelled one only while its time is free', async () => {
      const { id } = (await add()).body;
      const status = (to: string) =>
        salon.call('POST', `/appointments/${id}/status`, { status: to });
      await status('cancelled');
      const other = (await add({ name: 'Noa' })).body;
      expect((await status('confirmed')).body.error.code).toBe('slot_busy');
      await salon.call('POST', `/appointments/${other.id}/status`, { status: 'cancelled' });
      const back = await status('confirmed');
      expect(back.body).toMatchObject({ status: 'confirmed' });
      expect(back.body).not.toHaveProperty('cancelledBy');
      expect(await timesOf()).not.toContain('11:00');
    });

    it('without automatic confirmation a booking waits, holding its time', async () => {
      await salon.call('PATCH', '/appointments/settings', settings({ autoConfirm: false }));
      expect((await book()).body.appointment.status).toBe('pending');
      expect(await timesOf()).not.toContain('11:00');
      const [waiting] = await agenda();
      await idle();
      sent.length = 0;
      await salon.call('POST', `/appointments/${waiting.id}/status`, { status: 'confirmed' });
      await idle();
      expect(sent[0]!.subject).toContain('Tu cita está confirmada');
    });

    it('marks an appointment whose email did not go out', async () => {
      failing = true;
      expect((await book()).status).toBe(201);
      await idle();
      expect((await agenda())[0].emailFailed).toBe(true);
    });

    it('closes days and cancels what was to come on them, telling each client', async () => {
      const close = (body: object) =>
        salon.call('POST', '/appointments/close-days', { from: day, to: day, ...body });
      await add({ email: 'mateo@example.com' });
      await add({ time: '12:00', name: 'Noa' });
      const { id } = (await add({ date: addDays(day, 1), name: 'Hugo' })).body;
      const block = await salon.call('POST', '/appointments', {
        kind: 'block',
        date: day,
        time: '10:00',
        minutes: 30,
      });
      await idle();
      sent.length = 0;

      // What ended more than a year ago goes away with the next change.
      const old = addDays(day, -500);
      await salon.call('POST', '/appointments/close-days', { from: old, to: old, cancel: false });
      const kept = await close({ label: 'Festivo', cancel: false });
      expect(kept.body.cancelled).toEqual([]);
      expect(kept.body.settings.exceptions).toEqual([
        { from: day, to: day, ranges: [], label: 'Festivo' },
      ]);
      expect(await timesOf()).toEqual([]);

      const { body } = await close({ cancel: true });
      expect(body.cancelled.map((a: { name: string }) => a.name)).toEqual(['Mateo', 'Noa']);
      await idle();
      expect(sent.map((m) => m.to)).toEqual(['mateo@example.com']);
      const left = (await agenda()).filter((a: { status: string }) => a.status !== 'cancelled');
      expect(left.map((a: { id: string }) => a.id).sort()).toEqual([id, block.body.id].sort());
      expect((await close({ cancel: true })).body.cancelled).toEqual([]);
      expect((await close({ to: addDays(day, 90), cancel: false })).status).toBe(400);
    });

    it('keeps one business out of another', async () => {
      const { id } = (await add()).body;
      const other = await harness.signIn('otra');
      expect((await other.call('GET', `/appointments?from=${day}&to=${day}`)).body).toEqual([]);
      expect((await other.call('PATCH', `/appointments/${id}`, { name: 'x' })).status).toBe(404);
    });

    it('refuses an appointment past midnight and a range too long', async () => {
      expect((await add({ time: '23:45' })).body.error.code).toBe('past_midnight');
      const long = await salon.call('GET', `/appointments?from=${day}&to=${addDays(day, 90)}`);
      expect(long.status).toBe(400);
    });
  });

  it('deleting the account takes its page away', async () => {
    const admin = await harness.createUser('jefa', 'jefa_', { role: 'admin' });
    const { users, bookingPages } = harness.database.collections;
    const user = (await users.findOne({ username: 'lua' }))!;
    const gone = await admin.call('DELETE', `/admin/users/${user._id.toHexString()}`, {
      confirmUsername: 'lua',
    });
    expect(gone.status).toBe(204);
    expect(await bookingPages.countDocuments({ userId: user._id })).toBe(0);
    expect((await visit('GET', 'peluqueria-lua')).status).toBe(404);
  });
});
