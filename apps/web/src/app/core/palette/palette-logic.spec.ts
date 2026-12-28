import {
  SERVICE_IDS,
  type Item,
  type List,
  type NoteCard,
  type Product,
  type Ticket,
  type Transaction,
  sectionsOf,
  expandSections,
  type SectionId,
} from '@rayrecords/shared';
import {
  captureResult,
  PALETTE_FILTERS,
  cycleFilter,
  expenseResults,
  flattenGroups,
  formatShortDate,
  groupResults,
  highlightSegments,
  itemResults,
  matchesFilter,
  moveSelection,
  noteLine,
  normalize,
  paletteFilters,
  scoreMatch,
  searchCommands,
  searchLists,
  searchNotes,
  searchProducts,
  searchTickets,
  sortByScore,
  type PaletteResult,
} from './palette-logic';

const ID = 'a'.repeat(24);
const NOW = '2026-11-04T10:00:00.000Z';

function list(overrides: Partial<List> = {}): List {
  return {
    id: ID,
    name: 'Reforma del baño',
    slug: 'reforma-del-bano',
    kind: 'free',
    fieldDefs: [],
    order: 0,
    archived: false,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  } as List;
}

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 'b'.repeat(24),
    listId: ID,
    title: 'Pedir presupuesto del alicatado',
    tags: [],
    extra: {},
    order: 0,
    source: 'manual',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function card(text: string, overrides: Partial<NoteCard> = {}): NoteCard {
  return {
    id: 'c'.repeat(24),
    text,
    x: 0,
    y: 0,
    w: 240,
    groupId: null,
    doneAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function transaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'd'.repeat(24),
    accountId: ID,
    date: '2026-11-02',
    month: '2026-11',
    amountCents: -2490,
    description: 'Cortina de ducha',
    category: null,
    categorySource: 'none',
    ...overrides,
  };
}

const context = { themeLabel: 'Claro', username: 'martin' };

function fake(kind: PaletteResult['kind'], label: string, score = 1): PaletteResult {
  return { id: `${kind}:${label}`, kind, label, score, action: { type: 'go', url: '/x' } };
}

describe('scoreMatch', () => {
  it('ignores case and accents', () => {
    expect(scoreMatch('BANO', 'Reforma del baño')).toBeGreaterThan(0);
    expect(normalize('Baño Ñu')).toBe('bano nu');
  });

  it('does not match if a word is missing', () => {
    expect(scoreMatch('baño cocina', 'Reforma del baño')).toBe(0);
    expect(scoreMatch('zzz', 'Reforma del baño')).toBe(0);
  });

  it('accepts words in any order', () => {
    expect(scoreMatch('baño reforma', 'Reforma del baño')).toBeGreaterThan(0);
  });

  it('ranks: exact > starts with > word starts with > inside a word', () => {
    const exact = scoreMatch('baño', 'baño');
    const prefix = scoreMatch('baño', 'baño grande');
    const word = scoreMatch('baño', 'reforma baño');
    const inside = scoreMatch('baño', 'zonabaño');
    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(word);
    expect(word).toBeGreaterThan(inside);
    expect(inside).toBeGreaterThan(0);
  });

  it('with an empty query everything matches', () => {
    expect(scoreMatch('   ', 'cualquier cosa')).toBe(1);
  });

  it('on equal match the shorter text wins', () => {
    expect(scoreMatch('luz', 'luz')).toBeGreaterThan(
      scoreMatch('luz', 'luz de la cocina del piso'),
    );
  });
});

describe('searchCommands', () => {
  it('without a query returns all, with "Escribir una nota o tarea" first and each "Ir a" with its shortcut', () => {
    const results = searchCommands('', context);

    expect(results[0]).toMatchObject({
      label: 'Escribir una nota o tarea',
      shortcut: ['/'],
      action: { type: 'start-capture' },
    });
    expect(results[1]?.label).toBe('Nueva tarjeta vacía');
    const go = results.filter((r) => r.shortcut?.[0]?.startsWith('⇧'));
    expect(go.map((r) => r.shortcut?.join(' '))).toEqual(['⇧N', '⇧L', '⇧C', '⇧G']);
    expect(results.at(-1)?.label).toBe('Cerrar sesión');
  });

  it('"ir a notas" and "notas" still find Ir a Notas, and "gn" is no longer a shortcut', () => {
    expect(searchCommands('ir a notas', context)[0]?.label).toBe('Ir a Notas');
    expect(searchCommands('notas', context).map((r) => r.label)).toContain('Ir a Notas');
    expect(searchCommands('gn', context)).toEqual([]);
  });

  it('"nota" finds the write-a-note command and the empty card', () => {
    const labels = searchCommands('nota', context).map((r) => r.label);
    expect(labels).toContain('Escribir una nota o tarea');
    expect(labels).toContain('Nueva tarjeta vacía');
  });

  it('filters by label and by keywords', () => {
    expect(searchCommands('calend', context).map((r) => r.label)).toEqual(['Ir a Calendario']);
    expect(searchCommands('oscuro', context).map((r) => r.label)).toEqual(['Cambiar tema']);
    expect(searchCommands('salir', context)[0]?.label).toBe('Cerrar sesión');
  });

  it('shows the current theme and the user as hints', () => {
    const all = searchCommands('', context);
    expect(all.find((r) => r.label === 'Cambiar tema')?.hint).toBe('ahora: Claro');
    expect(all.find((r) => r.label === 'Cerrar sesión')?.hint).toBe('martin');
  });

  it('a query with no matches returns nothing', () => {
    expect(searchCommands('xyzzy', context)).toEqual([]);
  });

  it('only offers what the services allow: no capture without the personal service', () => {
    const labels = searchCommands('', { ...context, sections: sectionsOf('management') }).map(
      (r) => r.label,
    );
    expect(labels).toContain('Buscar en el stock');
    expect(labels).toContain('Mi cuenta');
    expect(labels).not.toContain('Escribir una nota o tarea');
    expect(labels).not.toContain('Nueva tarjeta vacía');
    expect(labels).not.toContain('Ir a Notas');
    expect(labels).not.toContain('Ir a Calendario');
    expect(labels).not.toContain('Nueva reserva');
  });

  it('the personal service offers capture, the empty card and every personal section', () => {
    const labels = searchCommands('', { ...context, sections: sectionsOf('personal') }).map(
      (r) => r.label,
    );
    for (const label of [
      'Escribir una nota o tarea',
      'Nueva tarjeta vacía',
      'Ir a Notas',
      'Ir a Listas',
      'Ir a Calendario',
      'Ir a Gastos',
    ]) {
      expect(labels).toContain(label);
    }
    expect(labels).not.toContain('Buscar en el stock');
    expect(labels).not.toContain('Nueva reserva');
  });

  it('a section alone offers its own commands', () => {
    const labels = (...sections: SectionId[]) =>
      searchCommands('', { ...context, sections }).map((r) => r.label);
    const seller = labels('management.sales');
    expect(seller).toContain('Buscar en el stock');
    expect(seller).toContain('Ir a Ventas');
    expect(seller).not.toContain('Ir a Stock');
    expect(seller).not.toContain('Nuevo producto');
    expect(labels('management.stock')).not.toContain('Buscar en el stock');
    // Notes or tasks: either is a place to write, only the notes have the empty card.
    expect(labels('personal.notes')).toContain('Nueva tarjeta vacía');
    expect(labels('personal.lists')).toContain('Escribir una nota o tarea');
    expect(labels('personal.lists')).not.toContain('Nueva tarjeta vacía');
    expect(labels('personal.expenses')).not.toContain('Escribir una nota o tarea');
  });

  it('the administration commands are for admins only', () => {
    expect(searchCommands('usuarios', context).map((r) => r.label)).toEqual([]);
    expect(searchCommands('usuarios', { ...context, admin: true }).map((r) => r.label)).toEqual([
      'Ir a Usuarios',
    ]);
    expect(searchCommands('actividad', { ...context, admin: true })[0]?.action).toEqual({
      type: 'go',
      url: '/admin/actividad',
    });
  });
});

describe('data search', () => {
  it('lists: finds by name and by alias, and drops archived ones', () => {
    const lists = [
      list(),
      list({ id: 'e'.repeat(24), name: 'Películas', slug: 'peliculas', captureAlias: 'peli' }),
      list({ id: 'f'.repeat(24), name: 'Baño viejo', slug: 'bano-viejo', archived: true }),
    ];

    expect(searchLists('bano', lists).map((r) => r.label)).toEqual(['Reforma del baño']);
    expect(searchLists('peli', lists).map((r) => r.label)).toEqual(['Películas']);
    expect(searchLists('bano', lists)[0]?.action).toEqual({
      type: 'go',
      url: '/listas/reforma-del-bano',
    });
  });

  it('cards: show their list and cards of unknown lists are dropped', () => {
    const lists = [list()];
    const items = [item(), item({ id: 'z'.repeat(24), listId: '9'.repeat(24) })];

    const results = itemResults('presupuesto', items, lists, true);

    expect(results).toHaveLength(1);
    expect(results[0]?.hint).toBe('Reforma del baño');
  });

  it('cards: if the response is stale, only the ones that still match remain', () => {
    const lists = [list()];
    const items = [item(), item({ id: 'y'.repeat(24), title: 'Comprar plato de ducha' })];

    expect(itemResults('presupuesto', items, lists, false)).toHaveLength(1);
    // With the response for the current query, what the server returned is shown (e.g. matched by a label).
    expect(itemResults('presupuesto', items, lists, true)).toHaveLength(2);
  });

  it('notes: filters by text and shows the matching line', () => {
    const cards = [
      card('Llamar al fontanero\nPedir presupuesto del baño'),
      card('Comprar pan', { id: '1'.repeat(24) }),
    ];

    const results = searchNotes('presupuesto', cards);

    expect(results).toHaveLength(1);
    expect(results[0]?.label).toBe('Pedir presupuesto del baño');
    expect(results[0]?.action).toEqual({ type: 'go', url: '/notas' });
  });

  it('noteLine: first line, truncated and with a notice if empty', () => {
    expect(noteLine('\n  \n', '')).toBe('Nota vacía');
    expect(noteLine('uno\ndos', '')).toBe('uno');
    expect(noteLine('x'.repeat(200), '')).toHaveLength(90);
  });

  it('expenses: show date and amount', () => {
    const [result] = expenseResults('cortina', [transaction()], true);

    expect(result?.label).toBe('Cortina de ducha');
    expect(result?.hint).toContain('02/11/2026');
    expect(result?.hint).toContain('24,90');
    expect(formatShortDate('2026-11-04')).toBe('04/11/2026');
  });
});

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 'p'.repeat(24),
    name: 'Café molido',
    categoryId: null,
    manufacturerId: null,
    quantity: 20,
    minQuantity: 0,
    priceCents: 1290,
    costCents: 0,
    vatRate: 21,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function ticket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 't'.repeat(24),
    number: 12,
    lines: [],
    totalCents: 3450,
    createdAt: '2026-11-04T10:00:00.000Z',
    ...overrides,
  };
}

describe('management results', () => {
  it('products: match by name, reference and notes, best first', () => {
    const products = [
      product({ id: '1'.repeat(24), name: 'Filtro', notes: 'para café' }),
      product({ id: '2'.repeat(24), name: 'Café molido' }),
      product({ id: '3'.repeat(24), name: 'Pilas', sku: 'CAFE-01' }),
      product({ id: '4'.repeat(24), name: 'Agua' }),
    ];
    const results = searchProducts('cafe', products);

    expect(results.map((r) => r.label)).toEqual(['Café molido', 'Pilas', 'Filtro']);
    expect(results.every((r) => r.kind === 'product' && r.area === 'gestion')).toBe(true);
    expect(searchProducts('zzz', products)).toEqual([]);
  });

  it('products: the hint shows price and stock, or "Agotado"', () => {
    const [full] = searchProducts('cafe', [product()]);
    expect(full?.hint).toContain('12,90');
    expect(full?.hint).toContain('20 uds.');
    expect(searchProducts('cafe', [product({ quantity: 1 })])[0]?.hint).toContain('1 ud.');
    expect(searchProducts('cafe', [product({ quantity: 0 })])[0]?.hint).toContain('Agotado');
  });

  it('products: the action goes to the stock with the name to search', () => {
    const [result] = searchProducts('cafe', [product({ name: 'Café & té' })]);
    expect(result?.action).toEqual({
      type: 'go',
      url: `/gestion/stock?buscar=${encodeURIComponent('Café & té')}`,
    });
  });

  it('tickets: found by number as "12", "#12" or "ticket 12", with date and total', () => {
    const tickets = [ticket(), ticket({ id: 'u'.repeat(24), number: 13 })];
    for (const query of ['12', '#12', 'ticket 12', 'Ticket#12']) {
      const results = searchTickets(query, tickets);
      expect(results.map((r) => r.label)).toEqual(['Ticket n.º 000012']);
    }
    const [result] = searchTickets('ticket 12', tickets);
    expect(result?.hint).toContain('04/11/2026');
    expect(result?.hint).toContain('34,50');
    expect(result?.action).toEqual({
      type: 'go',
      url: `/gestion/tickets?ticket=${'t'.repeat(24)}`,
    });
    expect(searchTickets('#12', tickets)[0]?.score).toBeGreaterThan(
      searchTickets('12', tickets)[0]!.score,
    );
  });

  it('tickets: the date is the one of the app time zone, not the UTC one', () => {
    // 23:30 UTC on the 4th is already the 5th in Madrid.
    const late = ticket({ createdAt: '2026-11-04T23:30:00.000Z' });
    expect(searchTickets('12', [late])[0]?.hint).toContain('05/11/2026');
  });

  it('tickets: only a typed number matches', () => {
    const tickets = [ticket()];
    expect(searchTickets('cafe', tickets)).toEqual([]);
    expect(searchTickets('ticket', tickets)).toEqual([]);
    expect(searchTickets('99', tickets)).toEqual([]);
    expect(searchTickets('12 uds', tickets)).toEqual([]);
  });

  it('the management commands carry the area, the personal ones do not', () => {
    const context = { themeLabel: 'Claro', username: 'martin' };
    const area = (label: string) =>
      searchCommands(label, context).find((r) => r.label === label)?.area;
    expect(area('Nuevo producto')).toBe('gestion');
    expect(area('Buscar en el stock')).toBe('gestion');
    expect(area('Ir a Notas')).toBeUndefined();
  });

  it('the "Gestión" filter keeps products, tickets and management commands only', () => {
    const context = { themeLabel: 'Claro', username: 'martin' };
    const results = [
      ...searchProducts('cafe', [product()]),
      ...searchTickets('12', [ticket()]),
      ...searchCommands('', context),
      fake('note', 'Café'),
    ];
    const rows = flattenGroups(groupResults(results, 'gestion'));

    expect(rows.length).toBeGreaterThan(2);
    expect(rows.every((r) => r.area === 'gestion')).toBe(true);
    expect(rows.map((r) => r.kind)).toContain('product');
    expect(rows.map((r) => r.kind)).toContain('ticket');
    expect(rows.map((r) => r.label)).toContain('Nuevo producto');
    expect(rows.map((r) => r.label)).not.toContain('Ir a Notas');
  });

  it('groups products and tickets before the commands, with their own titles and limits', () => {
    const many = [
      ...Array.from({ length: 10 }, (_, i) => fake('product', `p${i}`)),
      fake('ticket', 'Ticket n.º 1'),
      fake('command', 'Ir a Notas'),
      fake('list', 'Reforma'),
    ];
    const groups = groupResults(many, 'all');

    expect(groups.map((g) => g.label)).toEqual(['Listas', 'Productos', 'Tickets', 'Comandos']);
    expect(groups[1]?.rows).toHaveLength(6);
  });
});

describe('groupResults', () => {
  const results: PaletteResult[] = [
    fake('command', 'Ir a Notas'),
    fake('expense', 'Cortina'),
    fake('item', 'Plato de ducha'),
    fake('note', 'Llamar'),
    fake('list', 'Reforma'),
    fake('item', 'Alicatado'),
  ];

  it('groups in the order Lists, Cards, Notes and expenses, Commands and numbers continuously', () => {
    const groups = groupResults(results, 'all');

    expect(groups.map((g) => g.label)).toEqual([
      'Listas',
      'Tarjetas',
      'Notas y gastos',
      'Comandos',
    ]);
    expect(flattenGroups(groups).map((r) => [r.index, r.label])).toEqual([
      [0, 'Reforma'],
      [1, 'Plato de ducha'],
      [2, 'Alicatado'],
      [3, 'Cortina'],
      [4, 'Llamar'],
      [5, 'Ir a Notas'],
    ]);
  });

  it('the notes and expenses group title says what it contains', () => {
    expect(groupResults([fake('note', 'a')], 'all')[0]?.label).toBe('Notas');
    expect(groupResults([fake('expense', 'a')], 'all')[0]?.label).toBe('Gastos');
  });

  it('a filter keeps only its type; "Listas" also includes cards', () => {
    expect(groupResults(results, 'lists').map((g) => g.id)).toEqual(['lists', 'cards']);
    expect(groupResults(results, 'notes').flatMap((g) => g.rows.map((r) => r.kind))).toEqual([
      'note',
    ]);
    expect(groupResults(results, 'expenses').flatMap((g) => g.rows.map((r) => r.kind))).toEqual([
      'expense',
    ]);
    expect(matchesFilter('capture', 'commands')).toBe(true);
    expect(matchesFilter('capture', 'notes')).toBe(false);
  });

  it('trims each type, with more room when there is a filter', () => {
    const many = Array.from({ length: 20 }, (_, i) => fake('item', `t${i}`));

    expect(flattenGroups(groupResults(many, 'all'))).toHaveLength(6);
    expect(flattenGroups(groupResults(many, 'lists'))).toHaveLength(12);
  });

  it('the cap is per type: many notes do not hide the expenses of the same group', () => {
    const mixed = [
      ...Array.from({ length: 10 }, (_, i) => fake('note', `n${i}`)),
      fake('expense', 'Cortina'),
    ];

    const rows = flattenGroups(groupResults(mixed, 'all'));

    expect(rows.filter((r) => r.kind === 'note')).toHaveLength(5);
    expect(rows.filter((r) => r.kind === 'expense')).toHaveLength(1);
  });

  it('with no results there are no groups', () => {
    expect(groupResults([], 'all')).toEqual([]);
  });

  it('"Capturar" goes in the commands group', () => {
    const [group] = groupResults([captureResult('hola', 'Nota nueva')], 'all');
    expect(group?.label).toBe('Comandos');
    expect(group?.rows[0]?.label).toBe('Capturar: hola');
  });

  it('sortByScore sorts high to low and keeps ties in order', () => {
    const sorted = sortByScore([fake('list', 'a', 1), fake('list', 'b', 3), fake('list', 'c', 1)]);
    expect(sorted.map((r) => r.label)).toEqual(['b', 'a', 'c']);
  });
});

describe('keyboard navigation', () => {
  it('moveSelection wraps at the ends', () => {
    expect(moveSelection(0, 1, 3)).toBe(1);
    expect(moveSelection(2, 1, 3)).toBe(0);
    expect(moveSelection(0, -1, 3)).toBe(2);
    expect(moveSelection(0, 1, 0)).toBe(0);
  });

  it('cycleFilter walks Todo, Listas, Notas, Gastos, Gestión, Restauración, Comandos both ways', () => {
    expect(cycleFilter('all', 1)).toBe('lists');
    expect(cycleFilter('lists', 1)).toBe('notes');
    expect(cycleFilter('expenses', 1)).toBe('gestion');
    expect(cycleFilter('gestion', 1)).toBe('restauracion');
    expect(cycleFilter('restauracion', 1)).toBe('citas');
    expect(cycleFilter('commands', 1)).toBe('all');
    expect(cycleFilter('all', -1)).toBe('commands');
  });

  it('cycleFilter only walks the chips shown', () => {
    const restaurantOnly = paletteFilters({
      role: 'user',
      sections: sectionsOf('restaurant'),
    });
    expect(cycleFilter('all', 1, restaurantOnly)).toBe('restauracion');
    expect(cycleFilter('restauracion', 1, restaurantOnly)).toBe('commands');
    expect(cycleFilter('commands', 1, restaurantOnly)).toBe('all');
    expect(cycleFilter('all', -1, restaurantOnly)).toBe('commands');
    // A filter that is not shown starts from "Todo".
    expect(cycleFilter('lists', 1, restaurantOnly)).toBe('restauracion');
  });
});

describe('paletteFilters', () => {
  const user = (access: readonly string[]) => ({
    role: 'user' as const,
    sections: expandSections(access),
  });
  const ids = (access: readonly string[]) =>
    paletteFilters(user(access)).map((option) => option.id);

  it('shows every chip with every service, in the fixed order', () => {
    expect(paletteFilters(user(SERVICE_IDS))).toEqual(PALETTE_FILTERS);
    expect(PALETTE_FILTERS.map((option) => option.label)).toEqual([
      'Todo',
      'Listas',
      'Notas',
      'Gastos',
      'Gestión',
      'Restauración',
      'Citas',
      'Comandos',
    ]);
  });

  it('follows the services: personal chips, «Gestión» and «Restauración» each need theirs', () => {
    expect(ids(['personal'])).toEqual(['all', 'lists', 'notes', 'expenses', 'commands']);
    expect(ids(['management'])).toEqual(['all', 'gestion', 'commands']);
    expect(ids(['restaurant'])).toEqual(['all', 'restauracion', 'commands']);
    expect(ids(['personal', 'restaurant'])).toEqual([
      'all',
      'lists',
      'notes',
      'expenses',
      'restauracion',
      'commands',
    ]);
    expect(ids(['personal.notes', 'management.cash'])).toEqual([
      'all',
      'notes',
      'gestion',
      'commands',
    ]);
    expect(ids([])).toEqual(['all', 'commands']);
    expect(paletteFilters(null).map((option) => option.id)).toEqual(['all', 'commands']);
  });
});

describe('highlightSegments', () => {
  const joined = (parts: { text: string; match: boolean }[]) => parts.map((p) => p.text).join('');

  it('marks the match without altering the text', () => {
    const parts = highlightSegments('Reforma del baño', 'ban');
    expect(joined(parts)).toBe('Reforma del baño');
    expect(parts.filter((p) => p.match).map((p) => p.text)).toEqual(['bañ']);
  });

  it('ignora tildes y mayúsculas', () => {
    const parts = highlightSegments('Café con leche', 'CAFE');
    expect(parts).toEqual([
      { text: 'Café', match: true },
      { text: ' con leche', match: false },
    ]);
  });

  it('marks each typed word and merges overlaps', () => {
    const parts = highlightSegments('Llamar al fontanero', 'fon llam');
    expect(parts.filter((p) => p.match).map((p) => p.text)).toEqual(['Llam', 'fon']);
    expect(highlightSegments('abcdef', 'abc cde')).toEqual([
      { text: 'abcde', match: true },
      { text: 'f', match: false },
    ]);
  });

  it('with no query or no match returns the whole text', () => {
    expect(highlightSegments('Dune', '')).toEqual([{ text: 'Dune', match: false }]);
    expect(highlightSegments('Dune', 'zzz')).toEqual([{ text: 'Dune', match: false }]);
  });
});

describe('management commands', () => {
  it('"gestion" finds the four sections, the stock search and the new product', () => {
    const labels = searchCommands('gestion', context).map((r) => r.label);
    expect(labels).toEqual(
      expect.arrayContaining([
        'Ir a Dashboard',
        'Ir a Stock',
        'Ir a Ventas',
        'Ir a Tickets',
        'Buscar en el stock',
        'Nuevo producto',
      ]),
    );
  });

  it('"buscar stock" runs the stock search and "nuevo producto" opens the stock form', () => {
    expect(searchCommands('buscar stock', context)[0]?.action).toEqual({ type: 'stock-search' });
    expect(searchCommands('nuevo producto', context)[0]?.action).toEqual({
      type: 'go',
      url: '/gestion/stock?nuevo=1',
    });
  });
});

describe('restaurant commands', () => {
  it('"restauracion" finds its four sections and the new reservation', () => {
    const labels = searchCommands('restauracion', context).map((r) => r.label);
    expect(labels).toEqual(
      expect.arrayContaining([
        'Ir a Reservas',
        'Ir a Servicio',
        'Ir a Plano',
        'Ir a Ajustes de restauración',
        'Nueva reserva',
      ]),
    );
  });

  it('"nueva reserva" opens the reservation dialog and carries the restaurant area', () => {
    const first = searchCommands('nueva reserva', context)[0];
    expect(first?.action).toEqual({ type: 'go', url: '/restauracion/reservas?nueva=1' });
    expect(first?.area).toBe('restauracion');
    expect(
      searchCommands('restauracion', context)
        .filter((r) => r.action.type === 'go' && r.action.url.startsWith('/restauracion'))
        .every((r) => r.area === 'restauracion'),
    ).toBe(true);
  });

  it('the "Restauración" filter keeps the restaurant commands only, "Gestión" none of them', () => {
    const results = [
      ...searchProducts('cafe', [product()]),
      ...searchCommands('', context),
      fake('note', 'Café'),
    ];
    const restaurant = flattenGroups(groupResults(results, 'restauracion'));
    expect(restaurant.map((r) => r.label)).toEqual(
      expect.arrayContaining(['Ir a Reservas', 'Nueva reserva']),
    );
    expect(restaurant.every((r) => r.area === 'restauracion')).toBe(true);

    const management = flattenGroups(groupResults(results, 'gestion')).map((r) => r.label);
    expect(management).toContain('Nuevo producto');
    expect(management).not.toContain('Nueva reserva');
    expect(management).not.toContain('Ir a Reservas');
  });

  it('is not offered without the restaurant service, management included', () => {
    for (const service of ['personal', 'management'] as const) {
      const labels = searchCommands('reserva', { ...context, sections: sectionsOf(service) }).map(
        (r) => r.label,
      );
      expect(labels).not.toContain('Nueva reserva');
      expect(labels).not.toContain('Ir a Reservas');
    }
    const labels = searchCommands('reserva', {
      ...context,
      sections: sectionsOf('restaurant'),
    }).map((r) => r.label);
    expect(labels).toContain('Nueva reserva');
    expect(labels).toContain('Ir a Reservas');
  });
});
