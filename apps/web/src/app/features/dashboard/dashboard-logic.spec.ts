import type { AppointmentsBoard, Dashboard, ManagementBoard } from '@rayrecords/shared';
import { describe, expect, it } from 'vitest';
import { UNCATEGORIZED_LOOK } from '../categories/uncategorized';
import {
  average,
  axisDays,
  bestDay,
  changeLabel,
  changePercent,
  dayBars,
  figuresOf,
  longDay,
  marginPercent,
  netSales,
  originLabel,
  profitOf,
  ranksOf,
  shortDay,
  stockSlices,
  type IncomeDay,
} from './dashboard-logic';

const day = (date: string, totalCents: number): IncomeDay => ({
  date,
  totalCents,
  tickets: totalCents ? 1 : 0,
  visits: 0,
});

const days = [
  day('2026-11-13', 1000),
  day('2026-11-14', 0),
  day('2026-11-15', 4000),
  day('2026-11-16', 20),
  day('2026-11-17', 2000),
];

describe('dates', () => {
  it('writes a day short and long, without shifting it', () => {
    expect(shortDay('2026-11-18')).toBe('18 nov');
    expect(longDay('2026-11-18')).toBe('miércoles, 18 de noviembre');
    expect(shortDay('2026-01-01')).toBe('1 ene');
  });
});

describe('change against the period before', () => {
  it('is a whole percentage, up or down', () => {
    expect(changePercent(150, 100)).toBe(50);
    expect(changePercent(75, 100)).toBe(-25);
    expect(changePercent(100, 100)).toBe(0);
  });

  it('is nothing when there is no earlier figure', () => {
    expect(changePercent(100, 0)).toBeNull();
  });

  it('reads as a sentence', () => {
    expect(changeLabel(150, 100, 30)).toBe('+50 % frente a los 30 días anteriores');
    expect(changeLabel(75, 100, 7)).toBe('−25 % frente a los 7 días anteriores');
    expect(changeLabel(100, 100, 7)).toBe('0 % frente a los 7 días anteriores');
    expect(changeLabel(100, 0, 7)).toBe('Sin datos anteriores');
    expect(changeLabel(100, -50, 7)).toBe('Sin datos anteriores');
    expect(changeLabel(0, 0, 7)).toBe('Sin ingresos todavía');
  });
});

describe('average', () => {
  it('divides the money by the count, and is 0 with none', () => {
    expect(average(1000, 3)).toBe(333);
    expect(average(0, 0)).toBe(0);
  });
});

describe('daily chart', () => {
  it('scales every bar to the best day and keeps a small sale visible', () => {
    expect(dayBars(days).map((bar) => bar.height)).toEqual([25, 0, 100, 2, 50]);
  });

  it('is flat when nothing was sold', () => {
    expect(dayBars([day('2026-11-13', 0), day('2026-11-14', 0)]).map((b) => b.height)).toEqual([
      0, 0,
    ]);
  });

  it('finds the best day, if there is one', () => {
    expect(bestDay(days)?.date).toBe('2026-11-15');
    expect(bestDay([day('2026-11-13', 0)])).toBeNull();
  });

  it('labels the first, the middle and the last day', () => {
    expect(axisDays(days)).toEqual(['13 nov', '15 nov', '17 nov']);
    expect(axisDays([day('2026-11-13', 0)])).toEqual(['13 nov']);
    expect(axisDays([])).toEqual([]);
  });
});

const NONE = { totalCents: 0, goodsCents: 0, vatCents: 0, costCents: 0, tickets: 0, units: 0 };
const management: ManagementBoard = {
  totals: { ...NONE, totalCents: 5000, goodsCents: 5000, costCents: 1900, tickets: 3, units: 7 },
  previous: { ...NONE, totalCents: 4000, goodsCents: 4000, costCents: 2000, tickets: 2, units: 4 },
  today: { ...NONE, totalCents: 500, tickets: 1, units: 2 },
  topProducts: [],
  categories: [],
  manufacturers: [],
  purchases: { count: 1, units: 30, totalCents: 36_300 },
  lowStock: [],
  stock: { products: 20, units: 40, valueCents: 0, costValueCents: 0, ok: 15, low: 3, out: 2 },
  topStock: [],
  recentTickets: [],
};
const appointments: AppointmentsBoard = {
  attended: 4,
  previousAttended: 2,
  missed: 1,
  cancelled: 2,
  totalCents: 6000,
  today: { count: 5, left: 3 },
  booked: { count: 12, totalCents: 24_000 },
  next: [],
  services: [
    { name: 'Corte', count: 3, totalCents: 3600 },
    { name: 'Tinte', count: 1, totalCents: 4000 },
  ],
};
/** What came in by each service, with one appointment (1.000) charged at the till. */
const board = (
  parts: Pick<Dashboard, 'management' | 'appointments'>,
  cents: number,
): Dashboard => ({
  from: '2026-11-13',
  to: '2026-11-17',
  income: {
    days,
    totals: { totalCents: cents, tickets: 3, visits: 4 },
    previous: { totalCents: 4000, tickets: 2, visits: 2 },
    today: { totalCents: 2000, tickets: 1, visits: 1 },
  },
  ...parts,
});
const texts = (label: string | undefined) => label?.replace(/\s/g, ' ');

describe('figures', () => {
  it('gives the average ticket with the sales alone', () => {
    const { sales, today, appointments: visits } = figuresOf(board({ management }, 5000));
    expect(sales?.value).toBe(5000);
    expect(texts(sales?.details[0])).toBe('+25 % frente a los 5 días anteriores');
    expect(texts(sales?.details[1])).toBe('3 tickets · ticket medio 16,67 €');
    expect(today?.details).toEqual(['1 ticket · 2 unidades']);
    expect(visits).toBeUndefined();
  });

  it('gives the average appointment with the appointments alone, and no figure of the sales', () => {
    const { sales, today, profit, ...rest } = figuresOf(board({ appointments }, 6000));
    expect(texts(sales?.details[1])).toBe('4 citas · media 15,00 €');
    expect(today?.details).toEqual(['5 citas · quedan 3']);
    expect(profit).toBeUndefined();
    expect(rest.appointments).toMatchObject({
      value: 4,
      details: ['+100 % frente a los 5 días anteriores', '1 no vino · 2 canceladas'],
    });
    expect(rest.booked?.value).toBe(12);
  });

  it('with both adds them up and says what is of each', () => {
    const { sales, today, profit } = figuresOf(board({ management, appointments }, 10_000));
    expect(sales?.value).toBe(10_000);
    expect(texts(sales?.details[1])).toBe('Ventas 50,00 € · Citas 50,00 €');
    expect(today?.value).toBe(2000);
    expect(today?.details).toEqual(['1 ticket · 2 unidades', '5 citas · quedan 3']);
    // The profit is only of what has a cost, and says so.
    expect(profit?.details[0]).toBe('De las ventas · margen 62 %');
  });

  it('says where the money of a day came from', () => {
    expect(originLabel({ totalCents: 1, tickets: 1, visits: 2 })).toBe('1 ticket · 2 citas');
    expect(originLabel({ totalCents: 1, tickets: 3, visits: 0 })).toBe('3 tickets');
    expect(originLabel({ totalCents: 0, tickets: 0, visits: 0 })).toBe('');
  });
});

describe('ranks', () => {
  const drinks = {
    id: 'c'.repeat(24),
    name: 'Bebidas',
    icon: 'bottle',
    color: '#e8effc',
    iconColor: '#1d4fb8',
  } as const;
  const maker = { id: 'e'.repeat(24), name: 'Textil Norte' };
  const ranks = ranksOf(
    board(
      {
        appointments,
        management: {
          ...management,
          topProducts: [
            { productId: 'a'.repeat(24), name: 'Agua', category: drinks, units: 20, totalCents: 1 },
            { productId: 'b'.repeat(24), name: 'Café', category: null, units: 5, totalCents: 1 },
          ],
          categories: [
            { category: drinks, units: 9, totalCents: 4000 },
            { category: null, units: 3, totalCents: 2000 },
          ],
          manufacturers: [
            { manufacturer: maker, units: 5, totalCents: 4000 },
            { manufacturer: null, units: 3, totalCents: 1200 },
          ],
        },
      },
      0,
    ),
  );
  const rows = (id: keyof typeof ranks) =>
    ranks[id]!.rows.map((row) => [row.label, texts(row.value), row.width]);

  it('sizes every row against the largest one', () => {
    expect(rows('topProducts')).toEqual([
      ['Agua', '20 uds.', 100],
      ['Café', '5 uds.', 25],
    ]);
    expect(rows('topServices')).toEqual([
      ['Corte', '3 citas', 100],
      ['Tinte', '1 cita', 33],
    ]);
  });

  it('gives what has no category its own name and badge', () => {
    expect(rows('categories')).toEqual([
      ['Bebidas', '40,00 €', 100],
      ['Sin categoría', '20,00 €', 50],
    ]);
    const [first, second] = ranks.categories!.rows;
    expect(first?.look).toBe(drinks);
    expect(second?.look).toBe(UNCATEGORIZED_LOOK);
  });

  it('leads each supplier to its products, and the ones with none nowhere', () => {
    expect(rows('manufacturers')).toEqual([
      ['Textil Norte', '40,00 €', 100],
      ['Sin proveedor', '12,00 €', 30],
    ]);
    const [first, second] = ranks.manufacturers!.rows;
    expect(first?.link?.query).toMatchObject({ proveedor: maker.id });
    expect(second?.link).toBeUndefined();
  });

  it('has only the lists of the services there are', () => {
    expect(Object.keys(ranksOf(board({ appointments }, 0)))).toEqual(['topServices']);
  });
});

describe('stockSlices', () => {
  it('shares the products out by state', () => {
    const slices = stockSlices(management.stock);
    expect(slices.map((slice) => [slice.id, slice.count])).toEqual([
      ['ok', 15],
      ['low', 3],
      ['out', 2],
    ]);
  });
});

describe('profit', () => {
  it('is what the sales left after the cost, and its share of the sales', () => {
    const totals = {
      totalCents: 5000,
      goodsCents: 5000,
      vatCents: 0,
      costCents: 1900,
      tickets: 3,
      units: 7,
    };
    expect(profitOf(totals)).toBe(3100);
    expect(marginPercent(totals)).toBe(62);
  });

  it('sets the VAT of the sales aside before working out the profit and the margin', () => {
    const totals = {
      totalCents: 12100,
      goodsCents: 12100,
      vatCents: 2100,
      costCents: 6000,
      tickets: 2,
      units: 4,
    };
    expect(netSales(totals)).toBe(10000);
    expect(profitOf(totals)).toBe(4000);
    expect(marginPercent(totals)).toBe(40);
  });

  it('goes by the goods sold, however they were paid, and not by the gift vouchers', () => {
    // 50 € of vouchers sold, and 12,10 € of goods paid with one of another day.
    const totals = {
      totalCents: 5000,
      goodsCents: 1210,
      vatCents: 210,
      costCents: 500,
      tickets: 2,
      units: 1,
    };
    expect(profitOf(totals)).toBe(500);
    expect(marginPercent(totals)).toBe(50);
  });

  it('has no margin when nothing was sold', () => {
    const none = { totalCents: 0, goodsCents: 0, vatCents: 0, costCents: 0, tickets: 0, units: 0 };
    expect(profitOf(none)).toBe(0);
    expect(marginPercent(none)).toBeNull();
  });
});
