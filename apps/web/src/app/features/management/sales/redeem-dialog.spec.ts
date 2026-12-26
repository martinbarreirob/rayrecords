import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { EMPTY_SHOP, ticketNumbersNamed, type Ticket, type Voucher } from '@rayrecords/shared';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient, type TicketsQuery } from '../../../core/api/api-client';
import { providePrimeNgTheme } from '../../../core/theme/provide-primeng';
import type { AppliedVoucher } from './exchange-logic';
import { RedeemDialog } from './redeem-dialog';

const DAY = 86_400_000;
const sold = (daysAgo: number, returned = [1, 1]): Ticket => ({
  id: 'f'.repeat(24),
  number: 12,
  lines: [
    {
      productId: '1'.repeat(24),
      name: 'Disco',
      quantity: 3,
      unitPriceCents: 1000,
      returnedQuantity: returned[0],
    },
    {
      productId: '2'.repeat(24),
      name: 'Libro',
      quantity: 1,
      unitPriceCents: 1500,
      returnedQuantity: returned[1],
    },
  ],
  totalCents: 4500,
  giftCode: 'RG-7K3Q9X',
  createdAt: new Date(Date.now() - daysAgo * DAY).toISOString(),
});
const voucher = (balanceCents: number, expiresInDays: number | null): Voucher => ({
  id: 'a'.repeat(24),
  code: 'VL-4M8T2Q',
  amountCents: 2500,
  balanceCents,
  expiresAt:
    expiresInDays === null ? null : new Date(Date.now() + expiresInDays * DAY).toISOString(),
  issuedBy: { ticketId: 'b'.repeat(24), number: 40 },
  redemptions: [],
  createdAt: '2026-12-01T10:00:00.000Z',
});

describe('RedeemDialog', () => {
  function setup(found: { tickets?: Ticket[]; voucher?: Voucher } = {}, lookup = '') {
    const api = {
      tickets: vi.fn((_query?: TicketsQuery) => of(found.tickets ?? [])),
      voucher: vi.fn((_code: string) => of(found.voucher)),
      business: () => of({ ...EMPTY_SHOP, giftDays: 15 }),
    };
    TestBed.configureTestingModule({
      providers: [providePrimeNgTheme(), { provide: ApiClient, useValue: api }],
    });
    const fixture = TestBed.createComponent(RedeemDialog);
    const tickets: Ticket[] = [];
    const vouchers: AppliedVoucher[] = [];
    fixture.componentInstance.ticketLoaded.subscribe((ticket) => tickets.push(ticket));
    fixture.componentInstance.voucherLoaded.subscribe((value) => vouchers.push(value));
    fixture.componentRef.setInput('lookup', lookup);
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    return { fixture, api, tickets, vouchers };
  }

  const doc = () => document.body;
  const find = (fixture: ComponentFixture<RedeemDialog>, text: string) => {
    fixture.detectChanges();
    return [...doc().querySelectorAll<HTMLButtonElement>('button')].find(
      (node) => node.textContent?.trim() === text,
    );
  };

  /** Lets the ngModel of the box register before it is typed in, then types and searches. */
  async function search(fixture: ComponentFixture<RedeemDialog>, text: string): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    const input = doc().querySelector<HTMLInputElement>('#redeem-code')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    input.form!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  it('looks a ticket up by its number or by its whole gift code', async () => {
    const { fixture, api } = setup({ tickets: [sold(1)] });
    await search(fixture, '#12');
    expect(api.tickets).toHaveBeenLastCalledWith({
      number: ticketNumbersNamed('12'),
      limit: 100,
    });
    await search(fixture, 'rg7k3q9x');
    expect(api.tickets).toHaveBeenLastCalledWith({ giftCode: 'RG-7K3Q9X', limit: 100 });
    expect(doc().textContent).toContain('Ticket n.º 000012');
  });

  it('asks which one when several years have a ticket with that number', async () => {
    const old = sold(1);
    const { fixture, tickets } = setup({
      tickets: [{ ...old, id: 'e'.repeat(24), number: 2027000012 }, old],
    });
    await search(fixture, '12');
    expect(doc().querySelector('.preview')).toBeNull();
    const choices = [...doc().querySelectorAll<HTMLButtonElement>('.choices button')];
    expect(choices.map((b) => b.querySelector('strong')?.textContent)).toEqual([
      '2027-000012',
      '000012',
    ]);
    choices[1]!.click();
    fixture.detectChanges();
    expect(doc().querySelector('.choices')).toBeNull();
    find(fixture, 'Cargar ticket')!.click();
    expect(tickets.map(({ number }) => number)).toEqual([12]);
  });

  it('wants the whole code', async () => {
    const { fixture, api } = setup();
    await search(fixture, '7K3Q9X');
    expect(api.tickets).not.toHaveBeenCalled();
    expect(doc().querySelector('[role="alert"]')?.textContent).toContain('código completo');
  });

  it('says so when there is no such ticket', async () => {
    const { fixture } = setup();
    await search(fixture, '99');
    expect(doc().querySelector('[role="alert"]')?.textContent).toContain('No hay ningún ticket');
  });

  it('shows the ticket read-only and loads it from the foot', async () => {
    const { fixture, tickets } = setup({ tickets: [sold(1)] });
    await search(fixture, '12');
    const preview = doc().querySelector<HTMLElement>('.preview')!;
    expect(preview.textContent).toContain('quedan 2');
    expect(preview.textContent).toContain('ya devuelto');
    expect(preview.querySelector('button, input')).toBeNull();
    find(fixture, 'Cargar ticket')!.click();
    expect(tickets.map(({ number }) => number)).toEqual([12]);
  });

  it('warns past the exchange period but lets the cashier go on', async () => {
    const { fixture } = setup({ tickets: [sold(20)] });
    await search(fixture, '12');
    expect(doc().querySelector('.alert.warning')?.textContent).toContain(
      'plazo de cambio es de 15',
    );
    expect(find(fixture, 'Cargar ticket')!.disabled).toBe(false);
  });

  it('cannot load a ticket with everything already given back', async () => {
    const { fixture } = setup({ tickets: [sold(1, [3, 1])] });
    await search(fixture, '12');
    expect(doc().textContent).toContain('Ya se devolvió todo');
    expect(find(fixture, 'Cargar ticket')!.disabled).toBe(true);
  });

  it('looks up the ticket it is opened with', () => {
    const { api } = setup({ tickets: [sold(1)] }, '000012');
    expect(api.tickets).toHaveBeenCalledWith({
      number: ticketNumbersNamed('12'),
      limit: 100,
    });
  });

  it('shows a voucher and uses it', async () => {
    const { fixture, api, vouchers } = setup({ voucher: voucher(1200, 30) });
    await search(fixture, 'vl-4m8t2q');
    expect(api.voucher).toHaveBeenCalledWith('VL-4M8T2Q');
    expect(doc().querySelector('.preview')?.textContent).toContain('Vale VL-4M8T2Q');
    expect(doc().querySelector('.preview')?.textContent).toContain('cambio n.º 000040');
    find(fixture, 'Usar vale')!.click();
    expect(vouchers).toEqual([
      expect.objectContaining({ code: 'VL-4M8T2Q', balanceCents: 1200, acceptExpired: false }),
    ]);
  });

  it('says a compensation voucher came from no exchange', async () => {
    const { fixture } = setup({
      voucher: { ...voucher(1200, 30), issuedBy: null, compensation: { reason: '' } },
    });
    await search(fixture, 'VL-4M8T2Q');
    const preview = doc().querySelector('.preview')?.textContent ?? '';
    expect(preview).toContain('Compensación');
    expect(preview).not.toContain('cambio n.º');
  });

  it('takes an expired voucher only as the cashier says so', async () => {
    const { fixture, vouchers } = setup({ voucher: voucher(1200, -2) });
    await search(fixture, 'VL-4M8T2Q');
    expect(doc().querySelector('.alert.warning')?.textContent).toContain('caducado');
    find(fixture, 'Usar vale caducado')!.click();
    expect(vouchers).toEqual([expect.objectContaining({ acceptExpired: true })]);
  });

  it('does not use a spent voucher', async () => {
    const { fixture } = setup({ voucher: voucher(0, 30) });
    await search(fixture, 'VL-4M8T2Q');
    expect(doc().textContent).toContain('ya está gastado');
    expect(find(fixture, 'Usar vale')!.disabled).toBe(true);
  });
});
