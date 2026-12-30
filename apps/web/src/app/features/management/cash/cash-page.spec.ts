import { lossQuestion, gone, modal } from '../../../core/ui/modal.testing';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type {
  CashClose,
  CashMovement,
  CashTotals,
  CreateCashClose,
  CurrentCash,
  RecountCashClose,
  Ticket,
} from '@rayrecords/shared';
import { NEVER, Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../../../core/api/api-client';
import { signIn } from '../../../core/auth/sign-in.testing';
import { TicketPrinter } from '../../../core/print/ticket-printer';
import { providePrimeNgTheme } from '../../../core/theme/provide-primeng';
import { CashPage } from './cash-page';

const totals: CashTotals = {
  tickets: 3,
  firstNumber: 7,
  lastNumber: 9,
  firstAt: '2026-11-19T10:00:00.000Z',
  lastAt: '2026-11-19T18:00:00.000Z',
  totalCents: 9000,
  cashCents: 3000,
  cardCents: 6000,
  voucherPaidCents: 0,
  exchanges: 0,
  returnedCents: 0,
  vouchersIssued: 0,
  vouchersIssuedCents: 0,
  vat: [{ rate: 21, baseCents: 7438, vatCents: 1562, totalCents: 9000 }],
};

const current: CurrentCash = {
  totals,
  openingCents: 5000,
  carriedCents: 5000,
  movements: { count: 0, inCents: 0, outCents: 0 },
  expectedCents: 8000,
  lastClose: { number: 2, createdAt: '2026-11-18T21:00:00.000Z' },
  reopened: null,
};

/** The open tickets of `current`: 7 in cash, 8 and 9 by card, 30 € each. */
function openTicket(number: number, payment: 'cash' | 'card'): Ticket {
  return {
    id: String(number).padStart(24, 'f'),
    number,
    lines: [{ productId: 'a'.repeat(24), name: 'Disco', quantity: 1, unitPriceCents: 3000 }],
    totalCents: 3000,
    payment,
    createdAt: `2026-11-19T1${number - 7}:00:00.000Z`,
  };
}
const openTickets = [openTicket(9, 'card'), openTicket(8, 'card'), openTicket(7, 'cash')];

function close(number: number, overrides: Partial<CashClose> = {}): CashClose {
  return {
    id: String(number).padStart(24, '0'),
    number,
    since: null,
    totals,
    openingCents: 5000,
    movements: { count: 0, inCents: 0, outCents: 0 },
    expectedCents: 8000,
    counts: [{ valueCents: 5000, quantity: 1 }],
    countedCents: 5000,
    differenceCents: -3000,
    keptCents: 5000,
    withdrawnCents: 0,
    note: '',
    createdAt: '2026-11-18T21:00:00.000Z',
    ...overrides,
  };
}

describe('CashPage', () => {
  beforeEach(() => localStorage.clear());

  function setup(overrides: Partial<Record<keyof ApiClient, unknown>> = {}) {
    const api = {
      currentCash: vi.fn(() => of(current)),
      cashCloses: vi.fn(() => of([close(2), close(1)])),
      cashMovements: vi.fn(() => of([])),
      tickets: vi.fn(() => of(openTickets)),
      reopenCashClose: vi.fn((id: string) =>
        of(close(2, { id, reopenedAt: '2026-11-20T09:00:00.000Z', reopenReason: '' })),
      ),
      undoReopenCashClose: vi.fn((id: string) => of(close(2, { id }))),
      recountCashClose: vi.fn((id: string, input: RecountCashClose) =>
        of(
          close(2, {
            id,
            counts: input.counts,
            countedCents: 8000,
            differenceCents: 0,
            keptCents: input.keptCents,
            withdrawnCents: 8000 - input.keptCents,
            note: input.note ?? '',
            revision: 2,
            correctedAt: '2026-11-20T09:00:00.000Z',
            revisions: [
              {
                revision: 1,
                totals,
                openingCents: 5000,
                movements: { count: 0, inCents: 0, outCents: 0 },
                expectedCents: 8000,
                countedCents: 5000,
                differenceCents: -3000,
                keptCents: 5000,
                withdrawnCents: 0,
                note: 'Faltan 30 €',
                createdAt: '2026-11-18T21:00:00.000Z',
                recountedAt: '2026-11-20T09:00:00.000Z',
                recountReason: input.reason ?? '',
              },
            ],
          }),
        ),
      ),
      createCashClose: vi.fn((input: CreateCashClose) =>
        of(close(3, { keptCents: input.keptCents, withdrawnCents: 3000 })),
      ),
      business: vi.fn(() => of({ logo: '', name: '', address: '', taxId: '', footer: '' })),
      ...overrides,
    };
    const printer = { printCashClose: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        providePrimeNgTheme(),
        { provide: ApiClient, useValue: api },
        { provide: TicketPrinter, useValue: printer },
      ],
    });
    signIn();
    const fixture = TestBed.createComponent(CashPage);
    fixture.detectChanges();
    return { fixture, api, printer };
  }

  type Fixture = ComponentFixture<CashPage>;
  const el = (fixture: Fixture) => fixture.nativeElement as HTMLElement;
  const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim();
  const dialog = (title: string) => modal(title) ?? undefined;

  function button(root: ParentNode, label: string): HTMLButtonElement | undefined {
    return [...root.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
      node.textContent?.includes(label),
    );
  }

  async function press(fixture: Fixture, root: ParentNode, label: string): Promise<void> {
    button(root, label)!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function type(
    fixture: Fixture,
    input: HTMLInputElement | HTMLTextAreaElement,
    value: string,
  ): void {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function count(fixture: Fixture, label: string, quantity: string): void {
    type(
      fixture,
      document.querySelector<HTMLInputElement>('input[aria-label="Cantidad de ' + label + '"]')!,
      quantity,
    );
  }

  /** Opens the count, types it and takes it as good. */
  async function countDrawer(fixture: Fixture, notes: Record<string, string>): Promise<void> {
    await press(fixture, el(fixture), 'Contar efectivo');
    for (const [label, quantity] of Object.entries(notes)) count(fixture, label, quantity);
    await press(fixture, dialog('Contar efectivo')!, 'Guardar recuento');
  }

  it('announces the loading until the till arrives', () => {
    const { fixture } = setup({ currentCash: vi.fn(() => NEVER) });
    expect(text(el(fixture).querySelector('.sr-only[role="status"]'))).toBe('Cargando la caja…');
  });

  it('sums up the open till since the last close', () => {
    const { fixture } = setup();
    const today = text(el(fixture).querySelector('app-cash-today-card'));
    expect(today).toContain('Desde el cierre n.º 2');
    expect(today).toContain('3 tickets, del n.º 000007 al n.º 000009');
    expect(today).toMatch(/Efectivo\s*30,00\s€/);
    expect(today).toMatch(/Tarjeta\s*60,00\s€/);
    expect(today).toMatch(/Total ventas\s*90,00\s€/);
    expect(today).toMatch(/Fondo inicial\s*50,00\s€/);
    expect(today).toMatch(/Debería haber en caja\s*80,00\s€/);
    expect(today).not.toContain('Compensaciones');
  });

  it('shows the compensations apart, outside the total sold', () => {
    const { fixture } = setup({
      currentCash: vi.fn(() => of({ ...current, totals: { ...totals, compensationCents: 800 } })),
    });
    const today = el(fixture).querySelector('app-cash-today-card')!;
    const aside = today.querySelector('.aside');
    expect(text(aside)).toMatch(/Compensaciones \(no son ventas\)\s*8,00\s€/);
    expect(aside?.getAttribute('title')).toBe('Pagado con vales de compensación: no es venta');
    expect(text(today)).toMatch(/Total ventas\s*90,00\s€/);
  });

  it('adds the compensations of a close to what its detail lists', async () => {
    const { fixture } = setup({
      cashCloses: vi.fn(() => of([close(2, { totals: { ...totals, compensationCents: 800 } })])),
    });
    const table = el(fixture).querySelector('app-cash-closes-table')!;
    await press(fixture, table.querySelector('tbody tr.close-row')!, '#2');
    expect(text(table.querySelector('.detail .aside'))).toMatch(
      /Compensaciones \(no son ventas\)\s*8,00\s€/,
    );
  });

  it('lays a close out as the card of the open till, with the float and the count', async () => {
    const { fixture } = setup({
      cashCloses: vi.fn(() =>
        of([
          close(2, {
            since: '2026-11-17T21:00:00.000Z',
            movements: { count: 1, inCents: 0, outCents: 1500 },
            expectedCents: 6500,
            countedCents: 6500,
            differenceCents: 0,
            keptCents: 5000,
            withdrawnCents: 1500,
          }),
        ]),
      ),
    });
    const table = el(fixture).querySelector('app-cash-closes-table')!;
    await press(fixture, table.querySelector('tbody tr.close-row')!, '#2');
    const sheet = table.querySelector('.detail .sheet')!;
    expect(text(sheet)).toContain('3 tickets, del n.º 000007 al n.º 000009');
    expect(text(sheet)).toContain('Desde el cierre n.º 1');
    expect(text(sheet)).toMatch(/Total ventas\s*90,00\s€/);
    const [should, count] = [...sheet.querySelectorAll('.sum-list')].map(text);
    expect(should).toMatch(/Fondo inicial\s*50,00\s€/);
    expect(should).toMatch(/Efectivo de ventas\s*30,00\s€/);
    expect(should).toMatch(/Entradas y salidas\s*−15,00\s€/);
    expect(should).toMatch(/Debería haber en caja\s*65,00\s€/);
    expect(count).toMatch(/Contado\s*65,00\s€/);
    expect(count).toMatch(/Cuadra/);
    expect(count).toMatch(/Se dejó en caja\s*50,00\s€/);
    expect(count).toMatch(/Al banco\s*15,00\s€/);
  });

  it('says so when nothing was sold since the last close', () => {
    const { fixture } = setup({
      currentCash: vi.fn(() =>
        of({ ...current, totals: { ...totals, tickets: 0, firstNumber: null, lastNumber: null } }),
      ),
    });
    const today = el(fixture).querySelector('app-cash-today-card')!;
    expect(text(today.querySelector('.empty'))).toContain('Ningún ticket desde el último cierre');
    expect(button(today, 'Cerrar caja')).toBeUndefined();
  });

  it('shows how many movements the period has on their button', () => {
    const { fixture } = setup({
      currentCash: vi.fn(() =>
        of({
          ...current,
          movements: { count: 2, inCents: 0, outCents: 1500 },
          expectedCents: 6500,
        }),
      ),
    });
    expect(text(button(el(fixture), 'Movimientos')!.querySelector('.badge'))).toBe('2');
    expect(text(el(fixture).querySelector('app-cash-today-card'))).toMatch(
      /Entradas y salidas\s*−15,00\s€/,
    );
  });

  it('gives the header tools the secondary look, each with its name', () => {
    const { fixture } = setup({
      currentCash: vi.fn(() =>
        of({ ...current, movements: { count: 2, inCents: 0, outCents: 1500 } }),
      ),
    });
    const header = el(fixture).querySelector('app-page-header')!;
    const link = header.querySelector<HTMLAnchorElement>('a[href="/gestion/exportacion"]')!;
    expect(link.classList).toContain('btn');
    expect(link.classList).not.toContain('ghost');
    expect(text(link)).toBe('Exportar');
    expect(link.getAttribute('title')).toBe('Exportar para la gestoría');
    expect(text(button(header, 'Movimientos')!.querySelector('.badge'))).toBe('2');
    expect(text(button(header, 'Contar efectivo'))).toBe('Contar efectivo');
    expect(text(header.querySelector('h1'))).toBe('Caja');
  });

  it('keeps only the export in the header of a phone, the other tools in a menu', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('width < 768px'),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })) as unknown as typeof window.matchMedia;
    try {
      const { fixture } = setup();
      const header = el(fixture).querySelector('app-page-header')!;
      expect(text(header.querySelector('a[href="/gestion/exportacion"]'))).toBe('Exportar');
      header
        .querySelector<HTMLButtonElement>('button[aria-label="Más opciones de la caja"]')!
        .click();
      await fixture.whenStable();
      const menu = document.querySelector('[role="menu"][aria-label="Más opciones de la caja"]')!;
      expect([...menu.querySelectorAll('[role="menuitem"]')].map(text)).toEqual([
        'Movimientos',
        'Contar efectivo',
      ]);
      await press(fixture, menu, 'Contar efectivo');
      expect(dialog('Contar efectivo')).toBeTruthy();
    } finally {
      window.matchMedia = original;
    }
  });

  it('puts the chip of the count at the head of an opened close too, for a phone', async () => {
    const { fixture } = setup();
    const table = el(fixture).querySelector('app-cash-closes-table')!;
    await press(fixture, table.querySelector('tbody tr.close-row')!, '#2');
    const chip = table.querySelector('.detail .sheet-head .sheet-chips .badge');
    expect(text(chip)).toMatch(/Falta\s*30,00\s€/);
    expect(chip?.classList).toContain('danger');
  });

  it('counts the drawer and says what is short or over', async () => {
    const { fixture } = setup();
    await press(fixture, el(fixture), 'Contar efectivo');
    const result = () => text(dialog('Contar efectivo')!.querySelector('app-cash-balance'));
    count(fixture, '50 €', '1');
    count(fixture, '20 €', '1');
    expect(result()).toMatch(/Contado\s*70,00\s€/);
    expect(result()).toMatch(/Falta\s*−10,00\s€/);
    count(fixture, '10 €', '2');
    expect(result()).toMatch(/Sobra\s*\+10,00\s€/);
    count(fixture, '10 €', '1');
    expect(result()).toMatch(/Cuadra\s*0,00\s€/);
  });

  it('keeps the count across a reload of the page', async () => {
    const first = setup();
    await countDrawer(first.fixture, { '50 €': '1', '10 €': '3' });
    first.fixture.destroy();
    TestBed.resetTestingModule();
    const { fixture } = setup();
    await press(fixture, el(fixture), 'Cerrar caja');
    expect(text(dialog('Cerrar caja'))).toMatch(/Cuadra\s*0,00\s€/);
  });

  it('sends to count before closing when the drawer was not counted', async () => {
    const { fixture } = setup();
    await press(fixture, el(fixture), 'Cerrar caja');
    const confirm = dialog('Cerrar caja')!;
    expect(text(confirm)).toContain('Todavía no has contado el efectivo');
    expect(button(confirm, 'Cerrar e imprimir')!.disabled).toBe(true);
    await press(fixture, confirm, 'Contar ahora');
    count(fixture, '50 €', '1');
    count(fixture, '10 €', '3');
    await press(fixture, dialog('Contar efectivo')!, 'Guardar recuento');
    expect(text(dialog('Cerrar caja'))).toMatch(/Cuadra\s*0,00\s€/);
  });

  it('closes with what stays and what goes to the bank, prints the Z and loads again', async () => {
    const { fixture, api, printer } = setup();
    await countDrawer(fixture, { '50 €': '1', '10 €': '3' });
    await press(fixture, el(fixture), 'Cerrar caja');
    const confirm = dialog('Cerrar caja')!;
    expect(text(confirm)).toContain('Se cierran 3 tickets');
    expect(confirm.querySelector<HTMLInputElement>('#cash-kept')!.value).toBe('50,00');
    expect(text(confirm.querySelector('.bank'))).toMatch(/30,00\s€/);
    type(fixture, confirm.querySelector('textarea')!, ' Todo bien ');
    await press(fixture, confirm, 'Cerrar e imprimir');
    expect(api.createCashClose).toHaveBeenCalledWith({
      counts: [
        { valueCents: 5000, quantity: 1 },
        { valueCents: 1000, quantity: 3 },
      ],
      keptCents: 5000,
      note: 'Todo bien',
    });
    expect(printer.printCashClose).toHaveBeenCalledWith(expect.objectContaining({ number: 3 }));
    expect(api.currentCash).toHaveBeenCalledTimes(2);
    expect(api.cashCloses).toHaveBeenCalledTimes(1);
    const numbers = [...el(fixture).querySelectorAll('tbody tr.close-row td:first-child')];
    expect(numbers.map((cell) => text(cell))).toEqual(['#3', '#2', '#1']);
    expect(JSON.parse(localStorage.getItem('rayrecords.cashCount')!)).toMatchObject({ counts: {} });
    expect(text(el(fixture).querySelector('app-toast'))).toContain('Cierre n.º 3 hecho');
  });

  it('counts the drawer as a total alone and closes with it', async () => {
    const { fixture, api } = setup();
    await press(fixture, el(fixture), 'Contar efectivo');
    const counting = dialog('Contar efectivo')!;
    count(fixture, '50 €', '1');
    await press(fixture, counting, 'Solo el total');
    // It starts from what the notes added up to, and the boxes give way to one.
    const total = counting.querySelector<HTMLInputElement>('#cash-count-total')!;
    expect(total.value).toBe('50,00');
    expect(counting.querySelector('input[aria-label="Cantidad de 50 €"]')).toBeNull();
    type(fixture, total, '79,5');
    expect(total.value).toBe('79,5');
    expect(text(counting.querySelector('app-cash-balance'))).toMatch(/Falta\s*−0,50\s€/);
    await press(fixture, counting, 'Guardar recuento');

    await press(fixture, el(fixture), 'Cerrar caja');
    const confirm = dialog('Cerrar caja')!;
    expect(text(confirm)).toMatch(/Contado Volver a contar 79,50\s€/);
    await press(fixture, confirm, 'Cerrar e imprimir');
    expect(api.createCashClose).toHaveBeenCalledWith({
      counts: [],
      countedCents: 7950,
      keptCents: 5000,
    });
  });

  it('closes from another float than the last close left, and sends it', async () => {
    const { fixture, api } = setup();
    await countDrawer(fixture, { '50 €': '1' });
    await press(fixture, el(fixture), 'Cerrar caja');
    const confirm = dialog('Cerrar caja')!;
    const opening = confirm.querySelector<HTMLInputElement>('#cash-close-opening')!;
    expect(opening.value).toBe('50,00');
    expect(text(confirm)).toContain('Lo que dejó el cierre anterior');
    expect(text(confirm)).toMatch(/Falta\s*−30,00\s€/);

    // 30 € paid an invoice before the day started: the drawer began with 20 €.
    type(fixture, opening, '20');
    expect(opening.value).toBe('20');
    expect(text(confirm)).toMatch(/Cuadra\s*0,00\s€/);
    expect(text(confirm)).toContain('El cierre anterior dejó 50,00 €');
    const today = el(fixture).querySelector('app-cash-today-card')!;
    expect(text(today)).toMatch(/Fondo inicial\s*20,00\s€/);
    expect(text(today)).toMatch(/Cambiado: el cierre anterior dejó\s*50,00\s€/);
    expect(text(today)).toMatch(/Debería haber en caja\s*50,00\s€/);
    expect(JSON.parse(localStorage.getItem('rayrecords.cashCount')!)).toMatchObject({
      openingCents: 2000,
    });

    await press(fixture, confirm, 'Cerrar e imprimir');
    expect(api.createCashClose).toHaveBeenCalledWith({
      counts: [{ valueCents: 5000, quantity: 1 }],
      keptCents: 5000,
      openingCents: 2000,
    });
    // A new period starts from what the close left.
    expect(JSON.parse(localStorage.getItem('rayrecords.cashCount')!)).toMatchObject({
      openingCents: null,
      totalCents: null,
    });
  });

  it('goes back to the float the last close left', async () => {
    const { fixture } = setup();
    await press(fixture, el(fixture), 'Contar efectivo');
    const counting = dialog('Contar efectivo')!;
    type(fixture, counting.querySelector<HTMLInputElement>('#cash-count-opening')!, '20');
    expect(text(counting.querySelector('app-cash-balance'))).toMatch(/50,00\s€/);
    await press(fixture, counting, 'Usar ese');
    expect(counting.querySelector<HTMLInputElement>('#cash-count-opening')!.value).toBe('50,00');
    expect(text(el(fixture).querySelector('app-cash-today-card'))).not.toContain('Cambiado');
  });

  it('does not let more stay in the drawer than was counted', async () => {
    const { fixture } = setup();
    await countDrawer(fixture, { '50 €': '1', '10 €': '3' });
    await press(fixture, el(fixture), 'Cerrar caja');
    const confirm = dialog('Cerrar caja')!;
    type(fixture, confirm.querySelector<HTMLInputElement>('#cash-kept')!, '90');
    expect(text(confirm)).toContain('No se puede dejar más de lo contado.');
    expect(button(confirm, 'Cerrar e imprimir')!.disabled).toBe(true);
  });

  it('asks why when the difference is over the threshold', async () => {
    const { fixture } = setup();
    await countDrawer(fixture, { '50 €': '1', '20 €': '1' });
    await press(fixture, el(fixture), 'Cerrar caja');
    const confirm = dialog('Cerrar caja')!;
    expect(text(confirm)).toContain('Motivo del descuadre');
    expect(button(confirm, 'Cerrar e imprimir')!.disabled).toBe(true);
    type(fixture, confirm.querySelector('textarea')!, 'Cambio mal dado');
    expect(button(confirm, 'Cerrar e imprimir')!.disabled).toBe(false);
  });

  it('shows why a close failed and stays in the confirmation', async () => {
    const { fixture } = setup({
      createCashClose: vi.fn(() =>
        throwError(
          () =>
            new HttpErrorResponse({
              status: 400,
              error: { error: { message: 'No se puede dejar más de lo contado' } },
            }),
        ),
      ),
    });
    await countDrawer(fixture, { '50 €': '1', '10 €': '3' });
    await press(fixture, el(fixture), 'Cerrar caja');
    await press(fixture, dialog('Cerrar caja')!, 'Cerrar e imprimir');
    const confirm = dialog('Cerrar caja')!;
    expect(text(confirm.querySelector('.alert[role="alert"]'))).toContain(
      'No se puede dejar más de lo contado',
    );
    expect(button(confirm, 'Cerrar e imprimir')!.disabled).toBe(false);
  });

  it('lists the closes made, opens one and prints its Z again', async () => {
    const { fixture, printer } = setup();
    const table = el(fixture).querySelector('app-cash-closes-table')!;
    const rows = [...table.querySelectorAll('tbody tr.close-row')];
    expect(rows.map((row) => text(row.querySelector('td')))).toEqual(['#2', '#1']);
    expect(text(rows[0])).toMatch(/Falta\s*30,00\s€/);
    await press(fixture, rows[1]!, '#1');
    const detail = table.querySelector('tr.detail-row')!;
    expect(text(detail)).toMatch(/Fondo inicial\s*50,00\s€/);
    expect(text(detail)).toMatch(/Se dejó en caja\s*50,00\s€/);
    await press(fixture, detail, 'Imprimir Z');
    expect(printer.printCashClose).toHaveBeenCalledWith(expect.objectContaining({ number: 1 }));
  });

  it('asks for the next page of closes', async () => {
    const page = Array.from({ length: 20 }, (_, i) => close(30 - i));
    const cashCloses = vi.fn(() => of(page));
    cashCloses.mockReturnValueOnce(of(page)).mockReturnValueOnce(of([close(10)]));
    const { fixture } = setup({ cashCloses });
    await press(fixture, el(fixture), 'Ver más');
    expect(cashCloses).toHaveBeenLastCalledWith({ limit: 20, before: 11 });
    expect(el(fixture).querySelectorAll('tbody tr.close-row').length).toBe(21);
    expect(button(el(fixture), 'Ver más')).toBeUndefined();
  });

  const numbersOf = (fixture: Fixture) =>
    [...el(fixture).querySelectorAll('tbody tr.close-row td:first-child')].map(text);

  it('sorts the closes by what a header says, and marks which one', async () => {
    const { fixture } = setup({
      cashCloses: vi.fn(() =>
        of([
          close(3, { differenceCents: 200 }),
          close(2, { differenceCents: -3000 }),
          close(1, { differenceCents: 0 }),
        ]),
      ),
    });
    const head = el(fixture).querySelector('app-cash-closes-table thead')!;
    expect(head.querySelector('.c-number')?.getAttribute('aria-sort')).toBe('descending');
    await press(fixture, head, 'Arqueo');
    expect(numbersOf(fixture)).toEqual(['#2', '#1', '#3']);
    expect(head.querySelector('.c-balance')?.getAttribute('aria-sort')).toBe('ascending');
    await press(fixture, head, 'Arqueo');
    expect(numbersOf(fixture)).toEqual(['#3', '#1', '#2']);
  });

  it('asks for all the closes to sort them, and shows a page of them', async () => {
    const page = Array.from({ length: 20 }, (_, i) => close(50 - i));
    const rest = Array.from({ length: 30 }, (_, i) => close(30 - i));
    const cashCloses = vi.fn(() => of(page));
    cashCloses.mockReturnValueOnce(of(page)).mockReturnValueOnce(of(rest));
    const { fixture } = setup({ cashCloses });
    const table = el(fixture).querySelector('app-cash-closes-table')!;
    await press(fixture, table.querySelector('thead')!, 'N.º');
    expect(cashCloses).toHaveBeenLastCalledWith({ limit: 500, before: 31 });
    expect(cashCloses).toHaveBeenCalledTimes(2);
    expect(numbersOf(fixture)).toHaveLength(20);
    expect(numbersOf(fixture)[0]).toBe('#1');
    // The rest is here already: more rows, no more requests.
    await press(fixture, table, 'Ver más');
    expect(numbersOf(fixture)).toHaveLength(40);
    expect(cashCloses).toHaveBeenCalledTimes(2);
  });

  it('keeps the room of the tickets of a close while they load, and sorts them', async () => {
    const answer = new Subject<Ticket[]>();
    const { fixture } = setup({ tickets: vi.fn(() => answer) });
    const table = el(fixture).querySelector('app-cash-closes-table')!;
    await press(fixture, table.querySelector('tbody tr.close-row')!, '#2');
    const ghosts = table.querySelector<HTMLElement>('app-cash-close-tickets .ghosts')!;
    expect(ghosts.style.height).toBe(`${totals.tickets * 40}px`);

    answer.next([openTicket(9, 'card'), openTicket(8, 'card'), openTicket(7, 'cash')]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(table.querySelector('.ghosts')).toBeNull();
    const listed = () =>
      [...table.querySelectorAll('app-cash-ticket-cells')].map((row) => text(row)?.slice(0, 6));
    // As they were sold, until a header is pressed.
    expect(listed()).toEqual(['000007', '000008', '000009']);
    const heads = table.querySelector('app-cash-close-tickets .cols')!;
    await press(fixture, heads, 'Fecha');
    expect(listed()).toEqual(['000009', '000008', '000007']);
    await press(fixture, heads, 'Pago');
    expect(listed()[0]).toBe('000007');
  });

  it('says when there are no closes yet', () => {
    const { fixture } = setup({ cashCloses: vi.fn(() => of([])) });
    expect(text(el(fixture).querySelector('app-cash-closes-table .none'))).toContain(
      'Todavía no hay cierres',
    );
  });

  it('opens the count with C and the movements with E', async () => {
    const { fixture, api } = setup();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(dialog('Contar efectivo')).toBeDefined();
    await press(fixture, dialog('Contar efectivo')!, 'Cancelar');
    await gone(fixture);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(api.cashMovements).toHaveBeenCalled();
  });

  it('updates what the drawer should hold from the movements, without asking the till again', async () => {
    const out: CashMovement = {
      id: 'm'.repeat(24),
      type: 'out',
      reason: 'supplier',
      amountCents: 1500,
      note: '',
      createdAt: '2026-11-19T12:00:00.000Z',
    };
    const { fixture, api } = setup({ createCashMovement: vi.fn(() => of(out)) });
    await press(fixture, el(fixture), 'Movimientos');
    const moves = dialog('Entradas y salidas')!;
    type(fixture, moves.querySelector<HTMLInputElement>('input[name="amount"]')!, '15');
    await press(fixture, moves, 'Añadir');
    expect(api.currentCash).toHaveBeenCalledTimes(1);
    expect(text(button(el(fixture), 'Movimientos')!.querySelector('.badge'))).toBe('1');
    const today = text(el(fixture).querySelector('app-cash-today-card'));
    expect(today).toMatch(/Entradas y salidas\s*−15,00\s€/);
    expect(today).toMatch(/Debería haber en caja\s*65,00\s€/);
    // It is saved: only an amount not added yet would be lost.
    const cross = () => moves.querySelector<HTMLElement>('[aria-label="Cerrar"]')!.click();
    type(fixture, moves.querySelector<HTMLInputElement>('input[name="amount"]')!, '9');
    cross();
    await fixture.whenStable();
    expect(lossQuestion()).not.toBeNull();
    lossQuestion()!.querySelector<HTMLElement>('.btn:not(.danger)')!.click();
    type(fixture, moves.querySelector<HTMLInputElement>('input[name="amount"]')!, '');
    cross();
    await fixture.whenStable();
    expect(lossQuestion()).toBeNull();
  });

  it('closes the count without asking: the page keeps it', async () => {
    const { fixture } = setup();
    await press(fixture, el(fixture), 'Contar efectivo');
    count(fixture, '50 €', '1');
    dialog('Contar efectivo')!.querySelector<HTMLElement>('[aria-label="Cerrar"]')!.click();
    await gone(fixture);
    expect(lossQuestion()).toBeNull();
    expect(dialog('Contar efectivo')).toBeUndefined();
  });

  it('asks to count again when there were movements after the count was saved', async () => {
    const out: CashMovement = {
      id: 'm'.repeat(24),
      type: 'out',
      reason: 'supplier',
      amountCents: 1500,
      note: '',
      createdAt: '2026-11-19T12:00:00.000Z',
    };
    const { fixture } = setup({ createCashMovement: vi.fn(() => of(out)) });
    await countDrawer(fixture, { '50 €': '1', '10 €': '3' });
    await press(fixture, el(fixture), 'Movimientos');
    const moves = dialog('Entradas y salidas')!;
    type(fixture, moves.querySelector<HTMLInputElement>('input[name="amount"]')!, '15');
    await press(fixture, moves, 'Añadir');
    await press(fixture, moves, 'Hecho');
    await press(fixture, el(fixture), 'Cerrar caja');
    const confirm = dialog('Cerrar caja')!;
    expect(text(confirm)).toContain(
      'Ha habido ventas o movimientos desde el recuento: vuelve a contar.',
    );
    expect(button(confirm, 'Cerrar e imprimir')!.disabled).toBe(true);
    await press(fixture, confirm, 'Contar ahora');
    const quantity = document.querySelector<HTMLInputElement>(
      'input[aria-label="Cantidad de 50 €"]',
    );
    expect(quantity!.value).toBe('1');
    count(fixture, '10 €', '1');
    count(fixture, '5 €', '1');
    await press(fixture, dialog('Contar efectivo')!, 'Guardar recuento');
    expect(text(dialog('Cerrar caja'))).toMatch(/Cuadra\s*0,00\s€/);
    expect(JSON.parse(localStorage.getItem('rayrecords.cashCount')!)).toMatchObject({
      saved: true,
      expectedCents: 6500,
    });
  });

  it('takes a stored count from before the expected amount was kept as out of date', async () => {
    localStorage.setItem(
      'rayrecords.cashCount',
      JSON.stringify({ period: 2, counts: { 5000: 1, 1000: 3 }, saved: true }),
    );
    const { fixture } = setup();
    await press(fixture, el(fixture), 'Cerrar caja');
    expect(text(dialog('Cerrar caja'))).toContain('vuelve a contar');
  });

  it('does not overwrite the stored count before reading it back', () => {
    const stored = JSON.stringify({ period: 2, counts: { 5000: 1 }, saved: true });
    localStorage.setItem('rayrecords.cashCount', stored);
    const { fixture } = setup({ currentCash: vi.fn(() => NEVER) });
    fixture.detectChanges();
    expect(localStorage.getItem('rayrecords.cashCount')).toBe(stored);
  });

  it('lists the tickets of the close and leaves out the unticked ones for the next', async () => {
    const { fixture, api } = setup();
    await countDrawer(fixture, { '50 €': '1', '10 €': '3' });
    await press(fixture, el(fixture), 'Cerrar caja');
    const confirm = dialog('Cerrar caja')!;
    const rows = [...confirm.querySelectorAll('.close-tickets-list li')];
    expect(rows.map((row) => text(row.querySelector('.num')))).toEqual([
      '000007',
      '000008',
      '000009',
    ]);

    const first = rows[0]!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    first.click();
    fixture.detectChanges();
    expect(text(confirm)).toContain('Se cierran 2 tickets');
    expect(text(confirm)).toContain('1 pasa al siguiente cierre');
    expect(text(confirm)).toMatch(/Su efectivo, 30,00\s€, se queda en la caja/);

    // What stays must cover the cash of the ticket left out.
    type(fixture, confirm.querySelector<HTMLInputElement>('#cash-kept')!, '20');
    expect(text(confirm)).toContain('Deja al menos 30,00');
    expect(button(confirm, 'Cerrar e imprimir')!.disabled).toBe(true);
    type(fixture, confirm.querySelector<HTMLInputElement>('#cash-kept')!, '50');

    await press(fixture, confirm, 'Cerrar e imprimir');
    expect(api.createCashClose).toHaveBeenCalledWith(
      expect.objectContaining({ keptCents: 5000, exclude: [openTickets[2]!.id] }),
    );
  });

  it('lists the tickets of a close made and reopens only the last one', async () => {
    const { fixture, api } = setup();
    expect(api.tickets).not.toHaveBeenCalled();
    const table = el(fixture).querySelector('app-cash-closes-table')!;
    let rows = [...table.querySelectorAll('tbody tr.close-row')];
    await press(fixture, rows[1]!, '#1');
    expect(api.tickets).toHaveBeenLastCalledWith({ close: 1, limit: 5000 });
    expect(text(table.querySelector('app-cash-close-tickets'))).toContain('000007');
    expect(button(table.querySelector('tr.detail-row')!, 'Reabrir')).toBeUndefined();
    expect(button(table.querySelector('tr.detail-row')!, 'Corregir arqueo')).toBeUndefined();
    // Opened again, it shows the tickets it already has.
    await press(fixture, rows[1]!, '#1');
    await press(fixture, rows[1]!, '#1');
    expect(api.tickets).toHaveBeenCalledTimes(1);
    expect(text(table.querySelector('app-cash-close-tickets'))).toContain('000007');

    rows = [...table.querySelectorAll('tbody tr.close-row')];
    await press(fixture, rows[0]!, '#2');
    // The buttons sit in the head of the close, «Reabrir» last and the main one.
    const head = table.querySelector('tr.detail-row .sheet-head')!;
    const buttons = [...head.querySelectorAll('button')];
    expect(buttons.map((node) => text(node))).toEqual(['Imprimir Z', 'Corregir arqueo', 'Reabrir']);
    expect(buttons[1]!.classList).not.toContain('primary');
    expect(buttons[2]!.classList).toContain('primary');
    await press(fixture, table.querySelector('tr.detail-row')!, 'Reabrir');
    const confirm = dialog('Reabrir el cierre n.º 2')!;
    type(fixture, confirm.querySelector('textarea')!, ' Faltaba un ticket ');
    await press(fixture, confirm, 'Reabrir');
    expect(api.reopenCashClose).toHaveBeenCalledWith(close(2).id, {
      reason: 'Faltaba un ticket',
    });
    expect(text(el(fixture).querySelector('app-toast'))).toContain('Cierre n.º 2 reabierto');
    expect(text(table.querySelector('tbody tr.close-row'))).toContain('Reabierto');
    expect(api.currentCash).toHaveBeenCalledTimes(2);
    // A reopened close can be closed again, not have its count corrected.
    expect(button(table.querySelector('tr.detail-row')!, 'Corregir arqueo')).toBeUndefined();
  });

  it('undoes the reopening of the last close from the till', async () => {
    const reopenedTill: CurrentCash = {
      ...current,
      openingCents: 0,
      carriedCents: 0,
      movements: { count: 1, inCents: 0, outCents: 3000 },
      expectedCents: 0,
      lastClose: null,
      reopened: {
        id: close(2).id,
        number: 2,
        createdAt: close(2).createdAt,
        reopenedAt: '2026-11-20T09:00:00.000Z',
      },
    };
    const currentCash = vi.fn(() => of(reopenedTill));
    const { fixture, api } = setup({
      currentCash,
      cashCloses: vi.fn(() => of([close(2, { reopenedAt: '2026-11-20T09:00:00.000Z' })])),
    });
    const today = el(fixture).querySelector('app-cash-today-card')!;
    // The first close: no previous one to say it was changed from.
    await press(fixture, el(fixture), 'Contar efectivo');
    const counting = dialog('Contar efectivo')!;
    type(fixture, counting.querySelector<HTMLInputElement>('#cash-count-opening')!, '20');
    expect(text(counting)).toContain('Lo que había en la caja al empezar.');
    expect(text(counting)).not.toContain('Usar ese');
    expect(text(today)).not.toContain('Cambiado');
    await press(fixture, counting, 'Cancelar');

    currentCash.mockReturnValue(of(current));
    await press(fixture, today, 'Deshacer reapertura');
    const confirm = dialog('Deshacer la reapertura del cierre n.º 2')!;
    expect(text(confirm)).toContain('Corregir arqueo');
    await press(fixture, confirm, 'Deshacer reapertura');
    expect(api.undoReopenCashClose).toHaveBeenCalledWith(close(2).id);
    expect(text(el(fixture).querySelector('app-toast'))).toContain('Reapertura deshecha');
    expect(text(el(fixture).querySelector('tbody tr.close-row'))).not.toContain('Reabierto');
    expect(button(today, 'Deshacer reapertura')).toBeUndefined();
  });

  it('names the tickets voided after a close and strikes them through in its list', async () => {
    const voided: Ticket = {
      ...openTicket(7, 'cash'),
      cashClose: 2,
      voidedAt: '2026-12-08T12:00:00.000Z',
      voidReason: 'test',
    };
    const { fixture } = setup({
      cashCloses: vi.fn(() =>
        of([
          close(2, {
            voidedLater: [
              {
                ticketId: voided.id,
                number: 124,
                salesCents: 1890,
                cashCents: 1890,
                voidedAt: '2026-12-08T12:00:00.000Z',
                voidReason: 'test',
              },
            ],
          }),
        ]),
      ),
      tickets: vi.fn(() => of([openTicket(8, 'card'), voided])),
    });
    const table = el(fixture).querySelector('app-cash-closes-table')!;
    await press(fixture, table.querySelector('tbody tr.close-row')!, '#2');
    expect(text(table.querySelector('.detail .voided-later'))).toBe(
      'Anulados después del cierre: n.º 000124 (−18,90 €, Prueba). Las cifras del cierre siguen como se contaron.',
    );
    // The figures stay as they were counted.
    expect(text(table.querySelector('.detail .sheet'))).toMatch(/Total ventas\s*90,00\s€/);
    const cells = [...table.querySelectorAll('app-cash-close-tickets app-cash-ticket-cells')];
    const struck = cells.find((node) => node.classList.contains('out'))!;
    expect(text(struck)).toContain('000007');
    expect(struck.querySelector('.badge')?.getAttribute('title')).toBe(
      'Anulado el 8 dic 2026 · Prueba',
    );
    expect(cells.filter((node) => node.classList.contains('out'))).toHaveLength(1);
  });

  it('corrects the count of the last close from its detail, starting from what it says', async () => {
    const { fixture, api, printer } = setup({
      cashCloses: vi.fn(() => of([close(2, { note: 'Faltan 30 €' }), close(1)])),
    });
    const table = el(fixture).querySelector('app-cash-closes-table')!;
    await press(fixture, table.querySelector('tbody tr.close-row')!, '#2');
    await press(fixture, table.querySelector('tr.detail-row')!, 'Corregir arqueo');
    const fix = dialog('Corregir el arqueo del cierre n.º 2')!;
    // Prefilled with the close: one 50 € note, 50 € kept and its note; 30 € short.
    expect(fix.querySelector<HTMLInputElement>('#cash-recount-5000')!.value).toBe('1');
    expect(fix.querySelector<HTMLInputElement>('#cash-kept-again')!.value).toBe('50,00');
    expect(fix.querySelector('textarea')!.value).toBe('Faltan 30 €');
    expect(text(fix)).toMatch(/Falta\s*−30,00\s€/);

    // Over the threshold the reason is needed: emptying the note blocks it.
    type(fixture, fix.querySelector('textarea')!, ' ');
    expect(button(fix, 'Guardar corrección')!.disabled).toBe(true);
    // Counted again: three 10 € notes more, and it matches.
    type(fixture, fix.querySelector<HTMLInputElement>('#cash-recount-1000')!, '3');
    expect(text(fix)).toMatch(/Cuadra\s*0,00\s€/);
    // No more kept than counted.
    type(fixture, fix.querySelector<HTMLInputElement>('#cash-kept-again')!, '90');
    expect(text(fix)).toContain('No se puede dejar más de lo contado');
    expect(button(fix, 'Guardar corrección')!.disabled).toBe(true);
    type(fixture, fix.querySelector<HTMLInputElement>('#cash-kept-again')!, '60');
    expect(text(fix)).toMatch(/Al banco\s*20,00\s€/);
    type(
      fixture,
      fix.querySelector<HTMLInputElement>('input[placeholder^="Opcional: se contó mal"]')!,
      'Un billete pegado',
    );

    await press(fixture, fix, 'Guardar corrección');
    expect(api.recountCashClose).toHaveBeenCalledWith(close(2).id, {
      counts: [
        { valueCents: 5000, quantity: 1 },
        { valueCents: 1000, quantity: 3 },
      ],
      keptCents: 6000,
      reason: 'Un billete pegado',
    });
    expect(text(el(fixture).querySelector('app-toast'))).toContain(
      'Arqueo del cierre n.º 2 corregido (revisión 2)',
    );
    expect(printer.printCashClose).not.toHaveBeenCalled();
    // The current till is asked again: its float follows what stays now.
    expect(api.currentCash).toHaveBeenCalledTimes(2);
    expect(dialog('Corregir el arqueo del cierre n.º 2')).toBeUndefined();

    // The row takes the new figures, and its detail says it was corrected and what it said before.
    const detail = table.querySelector('tr.detail-row')!;
    expect(text(table.querySelector('tbody tr.close-row'))).toContain('Rev. 2');
    expect(text(detail.querySelector('.sheet-head'))).toContain('Rev. 2 · corregido el 20 nov');
    expect(text(detail.querySelector('.history'))).toMatch(
      /Rev\. 1, del 18 nov 2026.*Arqueo corregido el 20 nov 2026.*\(«Un billete pegado»\)/,
    );
    expect(text(detail)).toMatch(/Se dejó en caja\s*60,00\s€/);
  });

  it('corrects a close with its total and its float', async () => {
    const { fixture, api } = setup();
    const table = el(fixture).querySelector('app-cash-closes-table')!;
    await press(fixture, table.querySelector('tbody tr.close-row')!, '#2');
    await press(fixture, table.querySelector('tr.detail-row')!, 'Corregir arqueo');
    const fix = dialog('Corregir el arqueo del cierre n.º 2')!;
    // Started from 20 €, not 50 €: 50 € expected, and 50 € counted.
    type(fixture, fix.querySelector<HTMLInputElement>('#cash-recount-opening')!, '20');
    expect(text(fix)).toMatch(/Cuadra\s*0,00\s€/);
    await press(fixture, fix, 'Solo el total');
    type(fixture, fix.querySelector<HTMLInputElement>('#cash-recount-total')!, '51');
    expect(text(fix)).toMatch(/Sobra\s*\+1,00\s€/);
    type(fixture, fix.querySelector<HTMLInputElement>('#cash-kept-again')!, '20');
    await press(fixture, fix, 'Guardar corrección');
    expect(api.recountCashClose).toHaveBeenCalledWith(close(2).id, {
      counts: [],
      countedCents: 5100,
      keptCents: 2000,
      openingCents: 2000,
    });
  });

  it('opens a close counted as a total in the total, with its own float', async () => {
    const { fixture } = setup({
      cashCloses: vi.fn(() =>
        of([
          close(2, {
            since: '2026-11-17T21:00:00.000Z',
            counts: [],
            countedCents: 7000,
            openingCents: 4000,
            carriedCents: 5000,
          }),
        ]),
      ),
    });
    const table = el(fixture).querySelector('app-cash-closes-table')!;
    await press(fixture, table.querySelector('tbody tr.close-row')!, '#2');
    expect(text(table.querySelector('.detail'))).toMatch(
      /Cambiado: el cierre anterior dejó\s*50,00\s€/,
    );
    await press(fixture, table.querySelector('tr.detail-row')!, 'Corregir arqueo');
    const fix = dialog('Corregir el arqueo del cierre n.º 2')!;
    expect(fix.querySelector<HTMLInputElement>('#cash-recount-total')!.value).toBe('70,00');
    expect(fix.querySelector<HTMLInputElement>('#cash-recount-opening')!.value).toBe('40,00');
    expect(text(fix)).toContain('El cierre anterior dejó 50,00 €');
  });

  it('shows the API refusal of a correction in its dialog', async () => {
    const refusal = new HttpErrorResponse({
      status: 409,
      error: {
        error: { message: 'Solo se puede corregir el arqueo del último cierre (el n.º 3)' },
      },
    });
    const { fixture } = setup({ recountCashClose: vi.fn(() => throwError(() => refusal)) });
    const table = el(fixture).querySelector('app-cash-closes-table')!;
    await press(fixture, table.querySelector('tbody tr.close-row')!, '#2');
    await press(fixture, table.querySelector('tr.detail-row')!, 'Corregir arqueo');
    const fix = dialog('Corregir el arqueo del cierre n.º 2')!;
    type(fixture, fix.querySelector<HTMLInputElement>('#cash-recount-1000')!, '3');
    await press(fixture, fix, 'Guardar corrección');
    expect(text(fix)).toContain('Solo se puede corregir el arqueo del último cierre');
  });
});
