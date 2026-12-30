import type {
  CashClose,
  ExportPreview,
  Dashboard,
  Product,
  ProductSales,
  Ticket,
  Voucher,
} from '@rayrecords/shared';
import { DEFAULT_TIME_ZONE, todayIn } from '@rayrecords/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../../test/harness';

const h = await createHarness();

describe.skipIf(!h)('void reasons and voided closed tickets (integration)', () => {
  const { call, createProduct, quantityOf, currentCash, closeTill } = h ?? ({} as Harness);

  afterAll(async () => {
    await h?.close();
  });

  const voidTicket = (ticket: Ticket, body: Record<string, unknown>) =>
    call('POST', `/tickets/${ticket.id}/void`, { number: ticket.number, ...body });
  const byId = async (id: string) =>
    ((await call('GET', '/tickets?limit=500')).body as Ticket[]).find((t) => t.id === id)!;

  describe('the reason', () => {
    let product: Product;

    it('stores each reason, and the note that goes with it', async () => {
      product = await createProduct('Motivo', 100, 1000);
      for (const reason of ['test', 'duplicate', 'not_bought'] as const) {
        const ticket = await h!.sell(product.id);
        const res = await voidTicket(ticket, { reason });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ voidReason: reason });
        expect((res.body as Ticket).voidNote).toBeUndefined();
      }
      const other = await h!.sell(product.id);
      const res = await voidTicket(other, { reason: 'other', note: '  Se cobró dos veces  ' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ voidReason: 'other', voidNote: 'Se cobró dos veces' });
      expect(await byId(other.id)).toMatchObject({ voidReason: 'other' });
    });

    it('refuses a void with no reason, «other» with no note, or a note too long', async () => {
      const ticket = await h!.sell(product.id);
      expect((await voidTicket(ticket, {})).status).toBe(400);
      expect((await voidTicket(ticket, { reason: 'other' })).status).toBe(400);
      expect((await voidTicket(ticket, { reason: 'other', note: '   ' })).status).toBe(400);
      expect((await voidTicket(ticket, { reason: 'mistake' })).status).toBe(400);
      expect((await voidTicket(ticket, { reason: 'test', note: 'x'.repeat(201) })).status).toBe(
        400,
      );
      expect((await byId(ticket.id)).voidedAt).toBeUndefined();
    });

    it('clears the reason when a voided ticket is reopened', async () => {
      const ticket = await h!.sell(product.id);
      await voidTicket(ticket, { reason: 'other', note: 'Equivocado' });
      const res = await call('POST', `/tickets/${ticket.id}/reopen`);
      expect(res.status).toBe(200);
      const reopened = res.body as Ticket;
      expect(reopened.voidedAt).toBeUndefined();
      expect(reopened.voidReason).toBeUndefined();
      expect(reopened.voidNote).toBeUndefined();
    });
  });

  describe('a ticket a cash close took in', () => {
    let disc: Product;
    let lamp: Product;
    let close: CashClose;
    let cashTicket: Ticket;
    let voucherTicket: Ticket;
    let kept: Ticket;
    let code: string;
    const today = todayIn(DEFAULT_TIME_ZONE);

    const dashboardTickets = async () =>
      ((await call('GET', '/dashboard?days=7')).body as Dashboard).income.totals.tickets;
    const exportedTickets = async () =>
      (
        (
          await call(
            'GET',
            `/exports/preview?service=management&from=${today}&to=${today}&blocks=management.tickets`,
          )
        ).body as ExportPreview
      ).blocks[0]!.rowCount;
    const unitsSold = async (productId: string) =>
      ((await call('GET', '/sales/top-products')).body as ProductSales[]).find(
        (row) => row.productId === productId,
      )?.units ?? 0;
    const closeById = async (id: string) =>
      (await call('GET', `/cash-closes/${id}`)).body as CashClose;

    it('is voided: it keeps the close, which keeps its figures and lists it as voided later', async () => {
      // Whatever the tests above left open goes in a close of its own first.
      expect((await closeTill({ note: 'Antes' })).status).toBe(201);
      disc = await createProduct('Cierre disco', 10, 1890);
      lamp = await createProduct('Cierre lámpara', 10, 2000);
      // A voucher from an exchange that gives everything back.
      const original = await h!.sell(lamp.id);
      const exchange = (
        await call('POST', '/tickets', {
          lines: [],
          exchange: {
            ticketId: original.id,
            returns: [{ productId: lamp.id, quantity: 1, restock: true }],
          },
        })
      ).body as Ticket;
      code = exchange.voucherIssued!.code;
      cashTicket = await h!.sell(disc.id);
      voucherTicket = await h!.sell(lamp.id, 1, { voucher: { code } });
      kept = await h!.sell(disc.id, 1, { payment: 'card' });
      const res = await closeTill({ note: 'Cierre' });
      expect(res.status).toBe(201);
      close = res.body;
      expect(close.voidedLater).toBeUndefined();

      const before = {
        till: await currentCash(),
        dashboard: await dashboardTickets(),
        exported: await exportedTickets(),
        units: await unitsSold(disc.id),
      };
      expect(await quantityOf(disc.id)).toBe(8);

      const voided = await voidTicket(cashTicket, { reason: 'test' });
      expect(voided.status).toBe(200);
      expect(voided.body).toMatchObject({ cashClose: close.number, voidReason: 'test' });
      expect(await quantityOf(disc.id)).toBe(9);

      // The open till does not change: the ticket's cash was in that close's drawer.
      const till = await currentCash();
      expect(till.expectedCents).toBe(before.till.expectedCents);
      expect(till.totals).toEqual(before.till.totals);

      // Nor does the close; it says what no longer counts.
      const stored = await closeById(close.id);
      expect(stored.totals).toEqual(close.totals);
      expect(stored.expectedCents).toBe(close.expectedCents);
      expect(stored.voidedLater).toEqual([
        {
          ticketId: cashTicket.id,
          number: cashTicket.number,
          salesCents: 1890,
          cashCents: 1890,
          voidedAt: expect.any(String),
          voidReason: 'test',
        },
      ]);
      const listed = (await call('GET', `/cash-closes?limit=1`)).body as CashClose[];
      expect(listed[0]?.voidedLater).toHaveLength(1);

      // Out of the dashboard, the exports and the top sellers.
      expect(await dashboardTickets()).toBe(before.dashboard - 1);
      expect(await exportedTickets()).toBe(before.exported - 1);
      expect(await unitsSold(disc.id)).toBe(before.units - 1);
    });

    it('gives the voucher its balance back, as an open ticket does', async () => {
      const res = await voidTicket(voucherTicket, { reason: 'other', note: 'Prueba de vale' });
      expect(res.status).toBe(200);
      const voucher = (await call('GET', `/vouchers/${code}`)).body as Voucher;
      expect(voucher.balanceCents).toBe(2000);
      expect(voucher.redemptions).toEqual([]);
      const stored = await closeById(close.id);
      expect(stored.voidedLater?.map((t) => [t.number, t.salesCents, t.cashCents])).toEqual([
        [cashTicket.number, 1890, 1890],
        [voucherTicket.number, 2000, 0],
      ]);
    });

    it('is listed by state: voided wins over closed, and it stays among the close’s tickets', async () => {
      const numbers = async (query: string) =>
        ((await call('GET', `/tickets?${query}`)).body as Ticket[]).map((t) => t.number).sort();
      const voided = [cashTicket.number, voucherTicket.number].sort();
      expect(await numbers(`close=${close.number}`)).toEqual(expect.arrayContaining(voided));
      expect(await numbers(`close=${close.number}&state=voided`)).toEqual(voided);
      const closed = await numbers(`close=${close.number}&state=closed`);
      expect(closed).toContain(kept.number);
      expect(closed).not.toContain(cashTicket.number);
      expect(await numbers('state=open')).toEqual([]);
    });

    it('is not reopened: the close it was in is a day already counted', async () => {
      const res = await call('POST', `/tickets/${cashTicket.id}/reopen`);
      expect(res.status).toBe(409);
      expect(JSON.stringify(res.body)).toContain(`cierre de caja n.º ${close.number}`);
      expect((await byId(cashTicket.id)).voidedAt).toBeDefined();
    });

    it('stays marked when its close is reopened, and the close counts it out when closed again', async () => {
      const reopened = await call('POST', `/cash-closes/${close.id}/reopen`, {});
      expect(reopened.status).toBe(200);
      expect((await byId(cashTicket.id)).cashClose).toBe(close.number);
      expect((await byId(voucherTicket.id)).cashClose).toBe(close.number);
      expect((await byId(kept.id)).cashClose).toBeUndefined();

      // The till open again holds the close's tickets but the voided ones.
      const till = await currentCash();
      expect(till.totals.tickets).toBe(close.totals.tickets - 2);

      const again = await closeTill({ note: 'Otra vez' });
      expect(again.status).toBe(201);
      const redone = again.body;
      expect(redone.number).toBe(close.number);
      expect(redone.totals.tickets).toBe(close.totals.tickets - 2);
      expect(redone.totals.cashCents).toBe(close.totals.cashCents - 1890);
      expect(redone.voidedLater).toBeUndefined();
      expect((await byId(cashTicket.id)).cashClose).toBe(close.number);
      expect((await byId(kept.id)).cashClose).toBe(close.number);

      // Voided after it was closed again: listed, and only that one.
      const late = await voidTicket(kept, { reason: 'duplicate' });
      expect(late.status).toBe(200);
      const stored = await closeById(close.id);
      expect(stored.totals).toEqual(redone.totals);
      expect(stored.voidedLater?.map((t) => t.number)).toEqual([kept.number]);
    });

    it('keeps the voided-later list through a corrected count', async () => {
      const recount = await call('POST', `/cash-closes/${close.id}/recount`, {
        counts: [],
        keptCents: 0,
        note: 'Recuento',
      });
      expect(recount.status).toBe(200);
      expect((recount.body as CashClose).voidedLater?.map((t) => t.number)).toEqual([kept.number]);
    });
  });
});
