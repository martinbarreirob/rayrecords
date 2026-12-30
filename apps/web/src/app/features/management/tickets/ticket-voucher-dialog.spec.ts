import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Voucher } from '@rayrecords/shared';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { modal } from '../../../core/ui/modal.testing';
import { ApiClient } from '../../../core/api/api-client';
import { providePrimeNgTheme } from '../../../core/theme/provide-primeng';
import { TicketVoucherDialog, type VoucherToApply } from './ticket-voucher-dialog';

const voucher: Voucher = {
  id: '9'.repeat(24),
  code: 'VL-7Q3K2M',
  amountCents: 2000,
  balanceCents: 2000,
  expiresAt: null,
  issuedBy: null,
  redemptions: [],
  createdAt: '2026-11-01T10:00:00.000Z',
};

describe('TicketVoucherDialog', () => {
  async function setup(found: Voucher, method: 'cash' | 'card' = 'cash') {
    const lookUp = vi.fn(() => of(found));
    TestBed.configureTestingModule({
      providers: [providePrimeNgTheme(), { provide: ApiClient, useValue: { voucher: lookUp } }],
    });
    const fixture = TestBed.createComponent(TicketVoucherDialog);
    const applied: VoucherToApply[] = [];
    fixture.componentInstance.applied.subscribe((value) => applied.push(value));
    fixture.componentRef.setInput('dueCents', 750);
    fixture.componentRef.setInput('method', method);
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    await search(fixture, found.code);
    return { fixture, applied, lookUp };
  }

  async function search(fixture: ComponentFixture<TicketVoucherDialog>, text: string) {
    await fixture.whenStable();
    fixture.detectChanges();
    const input = document.querySelector<HTMLInputElement>('#ticket-voucher-code')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    input.form!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  const dialog = () => modal()!;
  const applyButton = () =>
    [...dialog().querySelectorAll<HTMLButtonElement>('.btn.primary')].find((node) =>
      node.textContent?.includes('Aplicar vale'),
    )!;

  it('pays at most what the ticket charged, and gives it back to the card it was paid with', async () => {
    const { fixture, applied } = await setup(voucher, 'card');
    expect(dialog().textContent).toMatch(/Paga de este ticket\s*7,50/);
    expect(dialog().textContent).toMatch(/Devuelve 7,50\s€ a la tarjeta/);
    applyButton().click();
    fixture.detectChanges();
    expect(applied).toEqual([{ code: 'VL-7Q3K2M', acceptExpired: false }]);
  });

  it('takes an expired voucher only as a special case, and says so', async () => {
    const { fixture, applied } = await setup({ ...voucher, expiresAt: '2026-01-01T00:00:00.000Z' });
    expect(dialog().textContent).toContain('Este vale está caducado');
    expect(applyButton().textContent).toContain('Aplicar vale caducado');
    applyButton().click();
    fixture.detectChanges();
    expect(applied).toEqual([{ code: 'VL-7Q3K2M', acceptExpired: true }]);
  });

  it('does not apply a spent voucher', async () => {
    const { applied } = await setup({ ...voucher, balanceCents: 0 });
    expect(dialog().textContent).toContain('ya está gastado');
    expect(applyButton().disabled).toBe(true);
    expect(applied).toEqual([]);
  });
});
