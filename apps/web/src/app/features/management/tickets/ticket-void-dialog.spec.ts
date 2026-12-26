import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { VoidTicket } from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import { providePrimeNgTheme } from '../../../core/theme/provide-primeng';
import { TicketVoidDialog } from './ticket-void-dialog';

describe('TicketVoidDialog', () => {
  function setup(number = 51, series?: 'R', cashClose?: number) {
    TestBed.configureTestingModule({ providers: [providePrimeNgTheme()] });
    const fixture = TestBed.createComponent(TicketVoidDialog);
    const confirmed: VoidTicket[] = [];
    fixture.componentInstance.confirmed.subscribe((value) => confirmed.push(value));
    fixture.componentRef.setInput('number', number);
    if (series) fixture.componentRef.setInput('series', series);
    if (cashClose) fixture.componentRef.setInput('cashClose', cashClose);
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    return { fixture, confirmed };
  }

  const doc = () => document.body;
  const confirmButton = () =>
    [...doc().querySelectorAll<HTMLButtonElement>('button')].find(
      (node) => node.textContent?.trim() === 'Anular ticket',
    )!;
  const submit = () => doc().querySelector('form')!.dispatchEvent(new Event('submit'));

  /** Lets the ngModel of a box register before it is typed in, then types. */
  async function typeIn(
    fixture: ComponentFixture<TicketVoidDialog>,
    selector: string,
    text: string,
  ): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    const input = doc().querySelector<HTMLInputElement>(selector)!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }
  const type = (fixture: ComponentFixture<TicketVoidDialog>, text: string) =>
    typeIn(fixture, '#ticket-void-number', text);

  /** Picks a reason by its label. */
  function pick(fixture: ComponentFixture<TicketVoidDialog>, label: string): void {
    const option = [...doc().querySelectorAll<HTMLLabelElement>('.reason')].find(
      (node) => node.textContent?.trim() === label,
    )!;
    const radio = option.querySelector<HTMLInputElement>('input')!;
    radio.checked = true;
    radio.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  it('shows the number of the ticket to void and the four reasons', () => {
    setup();
    expect(doc().textContent).toContain('000051');
    expect([...doc().querySelectorAll('.reason')].map((node) => node.textContent?.trim())).toEqual([
      'Prueba',
      'Ticket duplicado',
      'El cliente no compró',
      'Otro motivo',
    ]);
  });

  it('has room for the longest number, a rectifying invoice with its year', () => {
    setup(2_027_000_003, 'R');
    const box = doc().querySelector<HTMLInputElement>('#ticket-void-number')!;
    expect(box.placeholder).toBe('R-2027-000003');
    expect(box.maxLength).toBeGreaterThanOrEqual(box.placeholder.length);
  });

  it('waits for the number typed again and a reason before it voids', async () => {
    const { fixture, confirmed } = setup();
    expect(confirmButton().disabled).toBe(true);

    await type(fixture, '52');
    pick(fixture, 'Prueba');
    expect(confirmButton().disabled).toBe(true);
    submit();
    expect(confirmed).toEqual([]);

    // With or without the zeros in front.
    await type(fixture, '000051');
    expect(confirmButton().disabled).toBe(false);
    await type(fixture, '51');
    expect(confirmButton().disabled).toBe(false);
    submit();
    expect(confirmed).toEqual([{ number: 51, reason: 'test' }]);
  });

  it('needs a reason even with the number right', async () => {
    const { fixture, confirmed } = setup();
    await type(fixture, '51');
    expect(confirmButton().disabled).toBe(true);
    submit();
    expect(confirmed).toEqual([]);
    pick(fixture, 'El cliente no compró');
    expect(confirmButton().disabled).toBe(false);
  });

  it('asks for the words of «Otro motivo», and sends them', async () => {
    const { fixture, confirmed } = setup();
    await type(fixture, '51');
    expect(doc().querySelector('#ticket-void-note')).toBeNull();
    pick(fixture, 'Otro motivo');
    expect(doc().querySelector('#ticket-void-note')).not.toBeNull();
    expect(confirmButton().disabled).toBe(true);

    await typeIn(fixture, '#ticket-void-note', '   ');
    expect(confirmButton().disabled).toBe(true);
    await typeIn(fixture, '#ticket-void-note', ' Se cobró dos veces ');
    expect(confirmButton().disabled).toBe(false);
    submit();
    expect(confirmed).toEqual([{ number: 51, reason: 'other', note: 'Se cobró dos veces' }]);
  });

  it('says a closed ticket leaves its close as it was', () => {
    setup(51, undefined, 4);
    expect(doc().textContent).toContain(
      'Está en el cierre n.º 4: el cierre no cambia; la anulación se verá en su detalle.',
    );
    expect(doc().textContent).not.toContain('Se puede reabrir después');
  });

  it('asks for a rectifying invoice by its number, with or without the series', async () => {
    const { fixture } = setup(3, 'R');
    expect(doc().textContent).toContain('R-000003');
    pick(fixture, 'Ticket duplicado');
    await type(fixture, 'R-4');
    expect(confirmButton().disabled).toBe(true);
    await type(fixture, '3');
    expect(confirmButton().disabled).toBe(false);
    await type(fixture, 'R-3');
    expect(confirmButton().disabled).toBe(false);
    await type(fixture, 'r-000003');
    expect(confirmButton().disabled).toBe(false);
  });

  it('starts empty every time it opens', async () => {
    const { fixture } = setup();
    await type(fixture, '51');
    pick(fixture, 'Prueba');
    fixture.componentRef.setInput('open', false);
    fixture.detectChanges();
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(doc().querySelector<HTMLInputElement>('#ticket-void-number')!.value).toBe('');
    expect(doc().querySelectorAll<HTMLInputElement>('.reason input:checked')).toHaveLength(0);
  });
});
