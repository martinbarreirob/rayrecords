import {
  DEFAULT_APPOINTMENT_SETTINGS,
  DEFAULT_TIME_ZONE,
  ERASED_CLIENT_NAME,
  SAMPLE_SALON_SERVICES,
  addDays,
  addMonths,
  instantIn,
  todayIn,
  type AppointmentClient,
} from '@rayrecords/shared';
import { ObjectId } from 'mongodb';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AppointmentDoc } from '../../db/documents';
import type { MailMessage } from '../../mail/mailer';
import { createHarness, type TestUser } from '../../test/harness';
import { runDuties } from './duties';

const sent: MailMessage[] = [];
const h = await createHarness({ mailer: { send: async (message) => void sent.push(message) } });

describe.skipIf(!h)('clients, reminders and charging (integration)', () => {
  const harness = h!;
  const today = todayIn(DEFAULT_TIME_ZONE);
  const tomorrow = addDays(today, 1);
  let salon: TestUser;

  const data = () => harness.database.forUser('noa_');
  /** The duties as they run at `hour` of today. */
  const duties = async (hour = 11) => {
    const log = { info: () => undefined, error: (e: unknown) => expect.fail(JSON.stringify(e)) };
    const at = instantIn(today, hour * 60, DEFAULT_TIME_ZONE);
    await runDuties(harness.database, harness.app.appointmentMails, log, at);
    await harness.app.appointmentMails.idle();
  };
  /** An appointment as stored, booked some days ago. */
  async function put(extra: Partial<AppointmentDoc> = {}): Promise<string> {
    const at = new Date(Date.now() - 3 * 86_400_000);
    const doc: AppointmentDoc = {
      _id: new ObjectId(),
      staffId: 'main',
      kind: 'appointment',
      date: tomorrow,
      time: '11:00',
      minutes: 30,
      serviceId: 'corte-completo',
      serviceName: 'Corte completo',
      priceCents: 1500,
      name: 'Iria',
      phone: '600 112 233',
      phoneKey: '600112233',
      email: 'iria@example.com',
      status: 'confirmed',
      source: 'online',
      token: new ObjectId().toHexString(),
      createdAt: at,
      updatedAt: at,
      ...extra,
    };
    await (await data()).appointments.insertOne(doc);
    return doc._id.toHexString();
  }
  const stored = async (id: string) =>
    (await (await data()).appointments.findOne({ _id: new ObjectId(id) }))!;
  const rules = (extra: object) =>
    salon.call('PATCH', '/appointments/settings', {
      rules: { ...DEFAULT_APPOINTMENT_SETTINGS.rules, ...extra },
    });

  beforeAll(async () => {
    salon = await harness.createUser('noa', 'noa_', { services: ['appointments', 'management'] });
    await salon.call('PUT', '/appointments/page', {
      slug: 'salon-noa',
      enabled: true,
      name: 'Salón Noa',
      intro: '',
      address: 'Rúa Nova 18',
      phone: '981 555 012',
      email: 'noa@example.com',
      legalName: 'Noa Vidal',
      taxId: '00000000T',
    });
  });
  beforeEach(async () => {
    sent.length = 0;
    const c = await data();
    await Promise.all([c.appointments.deleteMany({}), c.appointmentClients.deleteMany({})]);
    await rules({});
  });
  afterAll(() => harness.close());

  describe('the reminder', () => {
    it('goes out once, the day before, with the link to cancel and the privacy notice', async () => {
      const id = await put();
      await duties(8);
      expect(sent).toEqual([]);
      await duties();
      await duties(12);
      expect(sent.map((m) => m.to)).toEqual(['iria@example.com']);
      expect(sent[0]!.subject).toContain('Recordatorio');
      expect(sent[0]!.text).toContain(`/salon-noa/cita/${(await stored(id)).token}`);
      expect(sent[0]!.text).toContain('/salon-noa/privacidad');
    });

    it('leaves out who cannot get it, who has just booked and who is not coming', async () => {
      await put({ time: '09:00', status: 'cancelled' });
      await put({ time: '10:00', status: 'pending' });
      await put({ time: '12:00', createdAt: new Date() });
      await put({ time: '13:00', date: addDays(today, 2) });
      const id = await put({ time: '14:00' });
      await (
        await data()
      ).appointments.updateOne({ _id: new ObjectId(id) }, { $unset: { email: '' } });
      await duties();
      expect(sent).toEqual([]);
    });

    it('is not sent when the business turns it off', async () => {
      await rules({ reminder: false });
      await put();
      await duties();
      expect(sent).toEqual([]);
    });
  });

  describe('the clients', () => {
    const list = async (): Promise<AppointmentClient[]> =>
      (await salon.call('GET', '/appointments/clients')).body;

    it('are put together by phone or, without one, by email', async () => {
      await put({ date: addDays(today, -40), status: 'done', name: 'Iria C.' });
      await put({ date: addDays(today, -20), status: 'no_show' });
      await put({ date: addDays(today, -10), status: 'cancelled' });
      const next = await put();
      const other = await put({ date: addDays(today, -1), status: 'done', name: 'Mateo' });
      await (
        await data()
      ).appointments.updateOne(
        { _id: new ObjectId(other) },
        { $unset: { phone: '', phoneKey: '' }, $set: { email: 'mateo@example.com' } },
      );
      const [iria, mateo, ...rest] = await list();
      expect(rest).toEqual([]);
      expect(iria).toEqual({
        id: next,
        name: 'Iria',
        phone: '600 112 233',
        email: 'iria@example.com',
        note: '',
        visits: 1,
        missed: 1,
        cancelled: 1,
        spentCents: 1500,
        lastVisit: addDays(today, -40),
        next: { date: tomorrow, time: '11:00' },
      });
      expect(mateo).toMatchObject({ id: other, name: 'Mateo', visits: 1, next: null });
      const history = (await salon.call('GET', `/appointments/clients/${next}`)).body;
      expect(history.map((a: { date: string }) => a.date)).toEqual(
        [1, -10, -20, -40].map((days) => addDays(today, days)),
      );
      expect(history[0].token).toBeUndefined();
    });

    it('carry a note', async () => {
      const id = await put();
      const url = `/appointments/clients/${id}/note`;
      await salon.call('PUT', url, { note: ' Tinte 6.1 ' });
      expect((await list())[0]!.note).toBe('Tinte 6.1');
      await salon.call('PUT', url, { note: '' });
      expect((await list())[0]!.note).toBe('');
    });

    it('are erased when they ask, once they have nothing to come', async () => {
      const past = await put({ date: addDays(today, -5), status: 'done', notes: 'Alergia' });
      const next = await put();
      await salon.call('PUT', `/appointments/clients/${past}/note`, { note: 'Puntual' });
      const refused = await salon.call('DELETE', `/appointments/clients/${past}`);
      expect(refused.body.error.code).toBe('has_appointments');
      await salon.call('POST', `/appointments/${next}/status`, { status: 'cancelled' });
      expect((await salon.call('DELETE', `/appointments/clients/${past}`)).status).toBe(204);
      expect(await list()).toEqual([]);
      const doc = await stored(past);
      expect(doc).toMatchObject({ name: ERASED_CLIENT_NAME, priceCents: 1500, status: 'done' });
      for (const key of ['phone', 'phoneKey', 'email', 'notes', 'token']) {
        expect(doc).not.toHaveProperty(key);
      }
      expect(await (await data()).appointmentClients.countDocuments()).toBe(0);
    });

    it('are forgotten on their own after the months the business says', async () => {
      const edge = addMonths(today, -24);
      const old = await put({ date: addDays(edge, -1), status: 'done' });
      const recent = await put({
        date: edge,
        status: 'done',
        name: 'Hugo',
        phone: '600 000 001',
        phoneKey: '600000001',
      });
      for (const id of [old, recent]) {
        await salon.call('PUT', `/appointments/clients/${id}/note`, { note: 'x' });
      }
      await duties();
      expect((await stored(old)).name).toBe(ERASED_CLIENT_NAME);
      expect((await stored(recent)).name).toBe('Hugo');
      const notes = await (await data()).appointmentClients.find().toArray();
      expect(notes.map((n) => n._id)).toEqual(['600000001']);
      expect((await list()).map((c) => c.name)).toEqual(['Hugo']);
    });
  });

  it('the privacy notice says who keeps the data and for how long', async () => {
    const body = (await harness.app.inject('/api/book/salon-noa/privacy')).json();
    expect(body).toEqual({
      businessName: 'Salón Noa',
      legalName: 'Noa Vidal',
      taxId: '00000000T',
      address: 'Rúa Nova 18',
      phone: '981 555 012',
      keepMonths: 24,
    });
  });

  it('exports the appointments, the income by service and the clients', async () => {
    await put({ date: addDays(today, -3), status: 'done' });
    await put({ date: addDays(today, -2), status: 'no_show', serviceName: 'Barba' });
    await put({ date: addDays(today, -1) });
    const query = `from=${addDays(today, -5)}&to=${today}`;
    const blocks = 'appointments.list,appointments.services,appointments.clients';
    const { body } = await salon.call('GET', `/exports/preview?${query}&blocks=${blocks}`);
    const [{ figures, checks, blocks: tables }] = body.services;
    expect(figures.map((f: { value: number }) => f.value)).toEqual([3, 1, 1, 1500]);
    expect(checks[0].ok).toBe(false);
    const [all, services, clients] = tables;
    expect(all.rows[0][0]).toBe(addDays(today, -3).split('-').reverse().join('/'));
    expect(services.rows).toEqual([
      ['Corte completo', 2, 1, 0, 0, 1500],
      ['Barba', 1, 0, 1, 0, 0],
    ]);
    expect(services.footer).toEqual([['Total', 3, 1, 1, 0, 1500]]);
    expect(clients.rows[0].slice(0, 5)).toEqual(['Iria', '600 112 233', 'iria@example.com', 1, 1]);
  });

  it('charges an appointment in the till, once, and again when its ticket is voided', async () => {
    const product = (
      await salon.call('POST', '/stock/products', {
        name: 'Peluquería',
        priceCents: 0,
        noStock: true,
        openPrice: true,
      })
    ).body;
    const [service, ...others] = SAMPLE_SALON_SERVICES;
    await salon.call('PATCH', '/appointments/settings', {
      services: [{ ...service!, id: 'corte-completo', productId: product.id }, ...others.slice(2)],
    });
    const id = await put({ date: today });
    const charge = await salon.call('GET', `/appointments/${id}/charge`);
    expect(charge.body).toMatchObject({ name: 'Iria', priceCents: 1500, productId: product.id });

    const sell = () =>
      salon.call('POST', '/tickets', {
        lines: [{ productId: product.id, quantity: 1, unitPriceCents: 1800 }],
        appointmentId: id,
      });
    const ticket = (await sell()).body;
    const agenda = async () =>
      (await salon.call('GET', `/appointments?from=${today}&to=${today}`)).body[0];
    expect(await agenda()).toMatchObject({ status: 'done', ticketId: ticket.id });
    expect((await sell()).body.error.code).toBe('charged');
    expect((await salon.call('GET', `/appointments/${id}/charge`)).status).toBe(409);

    await salon.call('POST', `/tickets/${ticket.id}/void`, {
      number: ticket.number,
      reason: 'test',
    });
    expect(await agenda()).not.toHaveProperty('ticketId');
    expect((await salon.call('POST', `/tickets/${ticket.id}/reopen`)).status).toBe(200);
    expect(await agenda()).toMatchObject({ ticketId: ticket.id });

    const till = await harness.createUser('cajera', 'cajera_', { services: ['management.sales'] });
    const refused = await till.call('POST', '/tickets', {
      lines: [{ productId: product.id, quantity: 1, unitPriceCents: 1800 }],
      appointmentId: id,
    });
    expect(refused.status).toBe(403);
  });
});
