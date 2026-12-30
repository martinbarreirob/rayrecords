import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  expandSections,
  type AppointmentsBoard,
  type Dashboard,
  type DashboardLayout,
  type ManagementBoard,
  type SectionId,
} from '@rayrecords/shared';
import { NEVER, Subject, of, throwError, type Observable } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../../core/api/api-client';
import { signIn } from '../../core/auth/sign-in.testing';
import { QUERIES } from '../../core/ui/breakpoints';
import { DashboardPage } from './dashboard-page';

const DRINKS = {
  id: 'a'.repeat(24),
  name: 'Bebidas',
  icon: 'bottle',
  color: '#e8effc',
  iconColor: '#1d4fb8',
} as const;
const MAKER = '9'.repeat(24);
const NONE = { totalCents: 0, goodsCents: 0, vatCents: 0, costCents: 0, tickets: 0, units: 0 };

const management: ManagementBoard = {
  totals: { ...NONE, totalCents: 5000, goodsCents: 5000, costCents: 1900, tickets: 3, units: 7 },
  previous: { ...NONE, totalCents: 4000, goodsCents: 4000, costCents: 2000, tickets: 2, units: 4 },
  today: NONE,
  topProducts: [
    { productId: 'b'.repeat(24), name: 'Agua', category: DRINKS, units: 5, totalCents: 300 },
    { productId: 'c'.repeat(24), name: 'Café', category: null, units: 2, totalCents: 700 },
  ],
  categories: [
    { category: DRINKS, units: 6, totalCents: 4500 },
    { category: null, units: 1, totalCents: 500 },
  ],
  manufacturers: [
    { manufacturer: { id: MAKER, name: 'Textil Norte' }, units: 5, totalCents: 4200 },
    { manufacturer: null, units: 2, totalCents: 800 },
  ],
  purchases: { count: 2, units: 30, totalCents: 36_300 },
  lowStock: [{ id: 'd'.repeat(24), name: 'Pilas', quantity: 0, minQuantity: 2 }],
  stock: {
    products: 10,
    units: 120,
    valueCents: 98_765,
    costValueCents: 41_000,
    ok: 7,
    low: 2,
    out: 1,
  },
  topStock: [
    { id: 'b'.repeat(24), name: 'Agua', units: 5, quantity: 40, minQuantity: 0 },
    { id: 'd'.repeat(24), name: 'Pilas', units: 3, quantity: 0, minQuantity: 2 },
    { id: 'e'.repeat(24), name: 'Café', units: 2, quantity: 2, minQuantity: 5 },
  ],
  recentTickets: [
    {
      id: 'f'.repeat(24),
      number: 12,
      createdAt: '2026-11-18T09:32:00.000Z',
      totalCents: 2500,
      units: 3,
    },
  ],
};

const dashboard: Dashboard = {
  from: '2026-11-17',
  to: '2026-11-19',
  income: {
    days: [
      { date: '2026-11-17', totalCents: 1000, tickets: 1, visits: 0 },
      { date: '2026-11-18', totalCents: 4000, tickets: 2, visits: 0 },
      { date: '2026-11-19', totalCents: 0, tickets: 0, visits: 0 },
    ],
    totals: { totalCents: 5000, tickets: 3, visits: 0 },
    previous: { totalCents: 4000, tickets: 2, visits: 0 },
    today: { totalCents: 0, tickets: 0, visits: 0 },
  },
  management,
};

const appointments: AppointmentsBoard = {
  attended: 4,
  previousAttended: 2,
  missed: 1,
  cancelled: 2,
  totalCents: 6000,
  today: { count: 5, left: 3 },
  booked: { count: 12, totalCents: 24_000 },
  next: [
    {
      id: '1'.repeat(24),
      date: '2026-11-19',
      time: '18:00',
      name: 'Iria',
      serviceName: 'Corte',
      staffName: 'Lucía',
    },
    { id: '2'.repeat(24), date: '2026-11-24', time: '10:30', name: 'Brais', serviceName: 'Tinte' },
  ],
  services: [{ name: 'Corte', count: 3, totalCents: 3600 }],
};

const NO_INCOME = { totalCents: 0, tickets: 0, visits: 0 };
const blank: Dashboard = {
  ...dashboard,
  income: {
    days: dashboard.income.days.map(({ date }) => ({ date, ...NO_INCOME })),
    totals: NO_INCOME,
    previous: NO_INCOME,
    today: NO_INCOME,
  },
  management: {
    ...management,
    totals: NONE,
    previous: NONE,
    topProducts: [],
    categories: [],
    manufacturers: [],
    purchases: { count: 0, units: 0, totalCents: 0 },
    lowStock: [],
    stock: { products: 0, units: 0, valueCents: 0, costValueCents: 0, ok: 0, low: 0, out: 0 },
    topStock: [],
    recentTickets: [],
  },
};

describe('DashboardPage', () => {
  function setup(
    load: (days: number) => unknown = () => of(dashboard),
    saved: DashboardLayout['tiles'] = [],
    sections: SectionId[] = expandSections(['management']),
  ) {
    const api = {
      dashboard: vi.fn(load),
      dashboardLayout: (): Observable<DashboardLayout> => of({ tiles: saved }),
      saveDashboardLayout: vi.fn((layout: DashboardLayout) => of(layout)),
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ApiClient, useValue: api }],
    });
    signIn({ sections });
    const fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();
    return { fixture, api };
  }

  const el = (fixture: ComponentFixture<DashboardPage>) => fixture.nativeElement as HTMLElement;
  const text = (node: Element | null | undefined) =>
    node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  // Without spaces: the templates do not always leave one between two inline elements.
  const squashed = (node: Element | null | undefined) => text(node).replace(/ /g, '');

  it('announces the loading until the figures arrive', () => {
    const { fixture, api } = setup(() => NEVER);
    expect(api.dashboard).toHaveBeenCalledWith(30);
    expect(el(fixture).querySelector('[role="status"]')?.textContent).toContain('Cargando');
  });

  it('shows the headline figures with their context', () => {
    const { fixture } = setup();
    const tiles = [...el(fixture).querySelectorAll('section.tile')].map((tile) => text(tile));
    expect(tiles[0]).toContain('50,00');
    expect(tiles[0]).toContain('+25 % frente a los 3 días anteriores');
    expect(tiles[0]).toContain('3 tickets · ticket medio 16,67');
    expect(tiles[2]).toContain('0 tickets');
    expect(tiles[3]).toContain('987,65');
    expect(tiles[3]).toContain('10 productos · 120 unidades');
    expect(tiles[3]).toContain('A coste 410,00');
  });

  it('shows the profit of the period, its margin and how it moved', () => {
    const { fixture } = setup();
    const tile = text(el(fixture).querySelectorAll('section.tile')[1]);
    // 5.000 of sales, 1.900 of cost: 31,00 € left, 62 % of the sales; before it was 20,00 €.
    expect(tile).toContain('Beneficio');
    expect(tile).toContain('31,00');
    expect(tile).toContain('Margen 62 % · coste 19,00');
    expect(tile).toContain('+55 % frente a los 3 días anteriores');
  });

  it('asks for the costs when the sales have none, instead of calling it all profit', () => {
    const noCosts: Dashboard = {
      ...dashboard,
      management: {
        ...management,
        totals: { ...management.totals, costCents: 0 },
        stock: { ...management.stock, costValueCents: 0 },
      },
    };
    const { fixture } = setup(() => of(noCosts));
    const tiles = [...el(fixture).querySelectorAll('section.tile')].map((tile) => text(tile));
    expect(tiles[1]).toContain('Sin costes');
    expect(tiles[1]).not.toContain('frente a los');
    expect(tiles[3]).not.toContain('A coste');
  });

  it('draws a bar per day scaled to the best one, with a table for screen readers', () => {
    const { fixture } = setup();
    const heights = [...el(fixture).querySelectorAll<HTMLElement>('.bars .bar')].map(
      (bar) => bar.style.height,
    );
    expect(heights).toEqual(['25%', '100%', '0%']);
    expect(text(el(fixture).querySelector('.readout'))).toContain('Mejor día: 40,00 € el 18 nov');
    expect(el(fixture).querySelectorAll('app-daily-chart table tbody tr')).toHaveLength(3);
  });

  it('reads out the day under the pointer', () => {
    const { fixture } = setup();
    const slot = el(fixture).querySelectorAll<HTMLElement>('.bars .slot')[0]!;
    slot.dispatchEvent(new Event('mouseenter'));
    fixture.detectChanges();
    expect(text(el(fixture).querySelector('.readout'))).toContain(
      '10,00 € martes, 17 de noviembre · 1 ticket',
    );
    expect(slot.classList.contains('active')).toBe(true);

    el(fixture).querySelector('.bars')!.dispatchEvent(new Event('mouseleave'));
    fixture.detectChanges();
    expect(text(el(fixture).querySelector('.readout'))).toContain('Mejor día');
  });

  it('ranks best sellers and categories, the latter with their badge', () => {
    const { fixture } = setup();
    const [top, cats] = [...el(fixture).querySelectorAll('ol.rank')];
    expect([...top!.querySelectorAll('li')].map((li) => squashed(li))).toEqual([
      'Agua5uds.',
      'Café2uds.',
    ]);
    const rows = [...cats!.querySelectorAll('li')];
    expect(text(rows[0])).toContain('Bebidas45,00');
    expect(rows[0]?.querySelector('app-category-badge')).not.toBeNull();
    expect(text(rows[1])).toContain('Sin categoría5,00');
    expect(rows[1]?.querySelector<HTMLElement>('.fill')?.style.width).toBe('11%');
  });

  it('shows the state of the stock with counts, and the stock left of the best sellers', () => {
    const { fixture } = setup();
    expect([...el(fixture).querySelectorAll('.legend li')].map((li) => text(li))).toEqual([
      'Con stock 7',
      'Stock bajo 2',
      'Agotado 1',
    ]);
    expect([...el(fixture).querySelectorAll('.stock-rank li')].map((li) => squashed(li))).toEqual([
      'Agua40enstock',
      'PilasAgotado',
      'CaféQuedan2',
    ]);
  });

  it('lists the recent tickets as a table, like the tickets screen', () => {
    const { fixture } = setup();
    const table = el(fixture).querySelector('table.recent')!;
    // No header row: the three columns are self-explanatory; the table is named by its card title.
    expect(table.querySelector('thead')).toBeNull();
    expect(table.getAttribute('aria-labelledby')).toBe('dash-recentTickets');
    const link = table.querySelector<HTMLAnchorElement>('tbody a.number')!;
    expect(text(link)).toContain('#12');
    expect(link.getAttribute('href')).toBe(`/gestion/tickets?ticket=${'f'.repeat(24)}`);
  });

  it('asks for the new period when it changes', () => {
    const { fixture, api } = setup();
    const week = [...el(fixture).querySelectorAll<HTMLButtonElement>('.segmented button')].find(
      (button) => button.textContent?.trim() === '7 días',
    )!;
    week.click();
    fixture.detectChanges();
    expect(api.dashboard).toHaveBeenLastCalledWith(7);
    expect(week.getAttribute('aria-pressed')).toBe('true');
  });

  it('says what is missing when there are no sales and no products', () => {
    const { fixture } = setup(() => of(blank));
    expect(text(el(fixture).querySelector('app-daily-chart .none'))).toContain(
      'Sin ingresos en este periodo',
    );
    expect(text(el(fixture).querySelector('[data-tile="topStock"] .none'))).toContain(
      'Todavía no hay productos',
    );
    expect(text(el(fixture).querySelector('section.tile .detail'))).toBe('Sin ingresos todavía');
    expect(el(fixture).querySelector('.bars')).toBeNull();
  });

  it('shows the error when the dashboard cannot be loaded', () => {
    const { fixture } = setup(() => throwError(() => new Error('sin conexión')));
    expect(el(fixture).querySelector('.alert[role="alert"]')).not.toBeNull();
    expect(el(fixture).querySelector('[role="status"]')).toBeNull();
  });

  it('ranks the sales by manufacturer and links each one to its stock', () => {
    const { fixture } = setup();
    const rows = [...el(fixture).querySelectorAll('[data-tile="manufacturers"] .rank li')];
    expect(rows.map((row) => text(row.querySelector('.rank-label')))).toEqual([
      'Textil Norte',
      'Sin proveedor',
    ]);
    const link = rows[0]!.querySelector('a')!;
    expect(link.getAttribute('href')).toContain('/gestion/stock');
    expect(link.getAttribute('href')).toContain(`proveedor=${MAKER}`);
    expect(link.getAttribute('href')).toContain('orden=vendidos');
    expect(rows[1]!.querySelector('a')).toBeNull();
  });

  it('leads from the stock of the best sellers to the stock sorted by sales and to the tickets', () => {
    const { fixture } = setup();
    const head = el(fixture).querySelector('[data-tile="topStock"] .card-head a')!;
    expect(head.getAttribute('href')).toBe('/gestion/stock?orden=vendidos');
    const row = el(fixture).querySelector('[data-tile="topStock"] .stock-rank a')!;
    expect(row.getAttribute('href')).toBe('/gestion/tickets?buscar=Agua');
  });

  it('leads nowhere the user may not go: the figures stay, without their links', () => {
    const { fixture } = setup();
    signIn({ sections: ['management.dashboard'] });
    fixture.detectChanges();
    const links = [...el(fixture).querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    expect(links).toEqual([]);
    expect(el(fixture).querySelector('[data-tile="topStock"] .card-head a')).toBeNull();
    expect(text(el(fixture).querySelector('[data-tile="topStock"] .stock-rank a'))).toContain(
      'Agua',
    );
  });

  it('shows the saved arrangement: only its widgets, in its order and at its sizes', () => {
    const { fixture } = setup(undefined, [
      { id: 'lowStock', w: 2, h: 2 },
      { id: 'purchases', w: 1, h: 1 },
    ]);
    const cells = [...el(fixture).querySelectorAll<HTMLElement>('app-tile-grid .cell')];
    expect(cells.map((cell) => cell.dataset['tile'])).toEqual(['lowStock', 'purchases']);
    expect(cells[0]!.style.gridColumn).toContain('span 2');
    expect(text(el(fixture).querySelector('[data-tile="lowStock"]'))).toContain('Pilas');
    expect(squashed(cells[1])).toContain('363,00');
    expect(el(fixture).querySelector('app-daily-chart')).toBeNull();
  });

  it('adds, removes and resets widgets while arranging, saving each change', () => {
    const { fixture, api } = setup();
    const button = (label: string) =>
      [...el(fixture).querySelectorAll<HTMLButtonElement>('app-page-header button')].find((node) =>
        text(node).includes(label),
      );
    expect(el(fixture).querySelector('.remove')).toBeNull();
    button('Editar distribución')!.click();
    fixture.detectChanges();

    // Taking a widget off saves the arrangement without it.
    el(fixture).querySelector<HTMLButtonElement>('[data-tile="today"] .remove')!.click();
    fixture.detectChanges();
    const saved = api.saveDashboardLayout.mock.calls.at(-1)![0];
    expect(saved.tiles.map((tile) => tile.id)).not.toContain('today');
    expect(el(fixture).querySelector('[data-tile="today"]')).toBeNull();

    // With something saved the default can be brought back.
    button('Restablecer')!.click();
    fixture.detectChanges();
    expect(api.saveDashboardLayout.mock.calls.at(-1)![0]).toEqual({ tiles: [] });
    expect(el(fixture).querySelector('[data-tile="today"]')).not.toBeNull();

    button('Hecho')!.click();
    fixture.detectChanges();
    expect(el(fixture).querySelector('.remove')).toBeNull();
  });

  describe('with the appointments', () => {
    const headings = (fixture: ComponentFixture<DashboardPage>) =>
      [...el(fixture).querySelectorAll('app-tile-grid h2')].map((h2) => text(h2));

    it('alone, shows their widgets and nothing of the sales', () => {
      const { fixture } = setup(
        () => of({ ...dashboard, management: undefined, appointments }),
        [],
        expandSections(['appointments']),
      );
      expect(headings(fixture)).toEqual([
        'Ingresos · 3 días',
        'Hoy',
        'Citas · 3 días',
        'Citas por venir',
        'Ingresos por día',
        'Próximas citas',
        'Servicios más pedidos',
      ]);
      const next = [...el(fixture).querySelectorAll('.next li')];
      expect(next.map((row) => squashed(row))).toEqual([
        'IriaHoy18:00Corte·Lucía',
        'BraisMar24nov10:30Tinte',
      ]);
      expect(next[1]!.querySelector('a')!.getAttribute('href')).toBe(
        '/citas/agenda?dia=2026-11-24',
      );
    });

    it('and the sales, shows both and offers the rest', () => {
      const { fixture } = setup(
        () => of({ ...dashboard, appointments }),
        [],
        expandSections(['management', 'appointments']),
      );
      expect(headings(fixture)).toEqual(
        expect.arrayContaining(['Beneficio · 3 días', 'Citas · 3 días', 'Más vendidos']),
      );
      expect(text(el(fixture).querySelector('[data-tile="sales"]'))).toContain('Ventas 50,00');
      for (const cell of el(fixture).querySelectorAll('.cell')) {
        expect(cell.querySelectorAll('section')).toHaveLength(1);
      }
    });
  });

  it('waits for the saved arrangement, so the widgets do not jump, and lets them in once', () => {
    vi.useFakeTimers();
    try {
      const layout = new Subject<DashboardLayout>();
      const { fixture, api } = setup();
      const board = () => el(fixture).querySelector('app-tile-grid');
      expect(board()!.className).toContain('entering');
      vi.advanceTimersByTime(3000);
      fixture.detectChanges();
      expect(board()!.className).not.toContain('entering');
      expect(board()!.className).not.toContain('fresh');

      // Another period moves the figures, not the widgets.
      el(fixture).querySelector<HTMLButtonElement>('.segmented button')!.click();
      fixture.detectChanges();
      expect(board()!.className).toContain('fresh');
      expect(board()!.className).not.toContain('entering');

      api.dashboardLayout = () => layout;
      const slow = TestBed.createComponent(DashboardPage);
      slow.detectChanges();
      expect(el(slow).querySelector('app-tile-grid')).toBeNull();
      layout.next({ tiles: [{ id: 'sales', w: 1, h: 1 }] });
      slow.detectChanges();
      expect(el(slow).querySelectorAll('.cell')).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('on a phone the arrangement is edited from the end of the page', () => {
    const original = window.matchMedia;
    window.matchMedia = ((media: string) => ({
      matches: media === QUERIES.phone,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    try {
      const { fixture } = setup();
      const header = el(fixture).querySelector('app-page-header')!;
      const foot = el(fixture).querySelector('app-tile-grid ~ .arrange-foot')!;
      expect(text(header)).not.toContain('Editar distribución');
      foot.querySelector<HTMLButtonElement>('.arrange')!.click();
      fixture.detectChanges();
      expect(text(foot)).toContain('Añadir widget');
      foot.querySelector<HTMLButtonElement>('.btn.primary')!.click();
      fixture.detectChanges();
      expect(text(foot)).toBe('Editar distribución');
    } finally {
      window.matchMedia = original;
    }
  });
});
