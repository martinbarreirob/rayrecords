import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Item, List, ListTile, ListsLayout } from '@rayrecords/shared';
import { Subject, of } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { ListDetailPage } from './list-detail-page';
import { ListsPage } from './lists-page';
import { ListsSkeleton, type ListsSkeletonVariant } from './lists-skeleton';
import { signIn } from '../../core/auth/sign-in.testing';

const stamp = '2026-11-04T09:00:00.000Z';

function list(name: string, extra: Partial<List> = {}): List {
  return {
    id: name.padStart(24, '0'),
    name,
    slug: name.toLowerCase(),
    kind: 'free',
    fieldDefs: [],
    order: 1000,
    archived: false,
    createdAt: stamp,
    updatedAt: stamp,
    ...extra,
  } as List;
}

describe('ListsSkeleton', () => {
  function render(variant: ListsSkeletonVariant) {
    const fixture = TestBed.createComponent(ListsSkeleton);
    fixture.componentRef.setInput('variant', variant);
    fixture.componentRef.setInput('message', 'Cargando algo…');
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('the grid draws ghost cards with title, chips and footer', () => {
    const el = render('grid');

    expect(el.querySelectorAll('.grid-card').length).toBeGreaterThanOrEqual(4);
    expect(el.querySelector('.grid-card .title')).not.toBeNull();
    expect(el.querySelector('.grid-card .chips .pill')).not.toBeNull();
    expect(el.querySelector('.grid-card .foot .btn-ghost')).not.toBeNull();
  });

  it('the table draws a header and rows with checkbox, title, chips and date', () => {
    const el = render('table');

    expect(el.querySelectorAll('.trow:not(.head)').length).toBeGreaterThanOrEqual(5);
    expect(el.querySelector('.trow .check')).not.toBeNull();
    expect(el.querySelector('.trow .chips .pill')).not.toBeNull();
  });

  it('the board draws three columns with 2 to 4 cards each', () => {
    const el = render('board');

    const columns = [...el.querySelectorAll('.column')];
    expect(columns.length).toBe(3);
    for (const column of columns) {
      const cards = column.querySelectorAll('.kcard').length;
      expect(cards).toBeGreaterThanOrEqual(2);
      expect(cards).toBeLessThanOrEqual(4);
    }
  });

  it('the mosaic draws ghost tiles, the first two big', () => {
    const el = render('mosaic');

    expect(el.querySelectorAll('.mosaic .grid-card').length).toBeGreaterThanOrEqual(4);
    expect(el.querySelectorAll('.mosaic .big').length).toBe(2);
  });

  it.each(['mosaic', 'grid', 'table', 'board'] as const)(
    'en %s los bloques son decorativos y un aviso de estado lo anuncia',
    (variant) => {
      const el = render(variant);

      expect(el.querySelector('[role="status"]')?.textContent).toBe('Cargando algo…');
      expect(el.querySelector('[role="status"]')?.classList).toContain('sr-only');
      expect(el.querySelector('[aria-hidden="true"] .skeleton')).not.toBeNull();
      // Nothing in the skeleton is exposed outside a hidden container.
      for (const block of el.querySelectorAll('.skeleton')) {
        expect(block.closest('[aria-hidden="true"]')).not.toBeNull();
      }
    },
  );
});

describe('ListsPage: loading', () => {
  let lists$: Subject<List[]>;
  let layout: ListTile[];
  let saved: ListTile[][];

  function render() {
    const api = {
      lists: () => lists$,
      items: () => new Subject<Item[]>(),
      events: () => of([]),
      listsLayout: () => of({ tiles: layout }),
      saveListsLayout: (next: ListsLayout) => {
        saved.push(next.tiles);
        return of(next);
      },
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ApiClient, useValue: api }],
    });
    signIn();
    const fixture = TestBed.createComponent(ListsPage);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    lists$ = new Subject<List[]>();
    layout = [];
    saved = [];
  });

  /** The tiles on screen, in order, as «name columns x rows». */
  const tiles = (el: HTMLElement) =>
    [...el.querySelectorAll<HTMLElement>('app-tile-grid .cell')].map((cell) => {
      const name = cell.querySelector('h2 a')!.textContent!.trim();
      const span = (value: string) => value.split('span ')[1];
      return `${name} ${span(cell.style.gridColumn)}x${span(cell.style.getPropertyValue('--row'))}`;
    });

  const press = (cell: HTMLElement, key: string, shiftKey = false) =>
    cell.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true }));

  it('shows the grid skeleton while lists arrive, without the empty state', () => {
    const { el } = render();

    expect(el.querySelector('app-lists-skeleton .grid-card')).not.toBeNull();
    expect(el.textContent).not.toContain('Todavía no hay listas');
  });

  it('with data it replaces the skeleton with the real cards', () => {
    const { fixture, el } = render();

    lists$.next([list('Peliculas'), list('Series')]);
    fixture.detectChanges();

    expect(el.querySelector('app-lists-skeleton')).toBeNull();
    expect(el.querySelectorAll('app-list-tile').length).toBe(2);
    // The calendar's events list is always there, locked: no archive button.
    const locked = el.querySelector('app-events-tile')!;
    expect(locked.textContent).toContain('Eventos');
    expect(locked.querySelector('.archive')).toBeNull();
  });

  it('without a saved arrangement the first two lists are big and the calendar follows them', () => {
    const { fixture, el } = render();
    lists$.next([list('Uno'), list('Dos'), list('Tres')]);
    fixture.detectChanges();

    expect(tiles(el)).toEqual(['Uno 2x2', 'Dos 2x2', 'Eventos 1x1', 'Tres 1x1']);
  });

  it('shows the saved arrangement: its order and the size of each tile', () => {
    layout = [
      { id: list('Tres').id, w: 2, h: 1 },
      { id: 'eventos', w: 1, h: 2 },
      { id: list('Uno').id, w: 1, h: 1 },
    ];
    const { fixture, el } = render();
    lists$.next([list('Uno'), list('Dos'), list('Tres')]);
    fixture.detectChanges();

    // A list the arrangement does not know yet goes last, small.
    expect(tiles(el)).toEqual(['Tres 2x1', 'Eventos 1x2', 'Uno 1x1', 'Dos 1x1']);
  });

  it('the tiles are only arranged in edit mode, with the keyboard too, and each change is saved', async () => {
    const { fixture, el } = render();
    lists$.next([list('Uno'), list('Dos'), list('Tres')]);
    fixture.detectChanges();
    const cell = (name: string) =>
      [...el.querySelectorAll<HTMLElement>('app-tile-grid .cell')].find((c) =>
        c.textContent!.includes(name),
      )!;

    // Outside edit mode a tile is a link: the keys do nothing.
    press(cell('Tres'), 'ArrowLeft');
    fixture.detectChanges();
    expect(saved).toEqual([]);
    expect(cell('Tres').getAttribute('tabindex')).toBeNull();

    el.querySelector<HTMLElement>('.arrange')!.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Arrastra una tarjeta');
    expect(el.querySelector('app-tile-grid .grid')!.classList).toContain('editing');
    expect(cell('Tres').querySelector('.resize')).not.toBeNull();

    // An arrow moves the tile one place; Shift and an arrow resize it.
    press(cell('Tres'), 'ArrowLeft');
    fixture.detectChanges();
    expect(tiles(el)).toEqual(['Uno 2x2', 'Dos 2x2', 'Tres 1x1', 'Eventos 1x1']);
    press(cell('Tres'), 'ArrowRight', true);
    press(cell('Uno'), 'ArrowUp', true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(tiles(el)).toEqual(['Uno 2x1', 'Dos 2x2', 'Tres 2x1', 'Eventos 1x1']);
    expect(saved.length).toBe(3);
    expect(saved.at(-1)!.map((tile) => `${tile.w}x${tile.h}`)).toEqual([
      '2x1',
      '2x2',
      '2x1',
      '1x1',
    ]);

    // Two keys before the screen is drawn again both count.
    press(cell('Dos'), 'ArrowLeft', true);
    press(cell('Dos'), 'ArrowUp', true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(tiles(el)).toContain('Dos 1x1');

    // «Restablecer» forgets the arrangement; «Hecho» leaves edit mode.
    const button = (text: string) =>
      [...el.querySelectorAll<HTMLElement>('app-page-header button')].find((b) =>
        b.textContent!.includes(text),
      )!;
    button('Restablecer').click();
    fixture.detectChanges();
    expect(saved.at(-1)).toEqual([]);
    expect(tiles(el)).toEqual(['Uno 2x2', 'Dos 2x2', 'Eventos 1x1', 'Tres 1x1']);
    button('Hecho').click();
    fixture.detectChanges();
    expect(el.querySelector('app-tile-grid .grid')!.classList).not.toContain('editing');
  });

  it('empty is not loading: with no lists the notice shows and not the skeleton', () => {
    const { fixture, el } = render();

    lists$.next([]);
    fixture.detectChanges();

    expect(el.querySelector('app-lists-skeleton')).toBeNull();
    expect(el.textContent).toContain('Todavía no hay listas');
  });
});

describe('ListDetailPage: loading', () => {
  let lists$: Subject<List[]>;
  let items$: Subject<Item[]>;

  function render() {
    const api = { lists: () => lists$, items: () => items$ };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ApiClient, useValue: api }],
    });
    signIn();
    const fixture = TestBed.createComponent(ListDetailPage);
    fixture.componentRef.setInput('slug', 'peliculas');
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    lists$ = new Subject<List[]>();
    items$ = new Subject<Item[]>();
  });

  it('without knowing the list yet it shows the default table skeleton', () => {
    const { el } = render();

    expect(el.querySelector('app-lists-skeleton .trow')).not.toBeNull();
    expect(el.querySelector('app-lists-skeleton .board')).toBeNull();
  });

  it('a list without a board waits for its items with ghost rows under the real header', () => {
    const { fixture, el } = render();

    lists$.next([list('Peliculas')]);
    fixture.detectChanges();

    expect(el.querySelector('h1')?.textContent).toContain('Peliculas');
    expect(el.querySelector('app-lists-skeleton .trow')).not.toBeNull();
    expect(el.querySelector('app-list-table')).toBeNull();
    expect(el.textContent).not.toContain('Esta lista está vacía');

    items$.next([]);
    fixture.detectChanges();

    expect(el.querySelector('app-lists-skeleton')).toBeNull();
    expect(el.textContent).toContain('Esta lista está vacía');
  });

  it('a board list waits for its items with ghost columns', () => {
    const { fixture, el } = render();

    lists$.next([
      list('Peliculas', {
        board: {
          columns: [
            { key: 'a', label: 'A' },
            { key: 'b', label: 'B' },
          ],
        },
      }),
    ]);
    fixture.detectChanges();

    expect(el.querySelectorAll('app-lists-skeleton .column').length).toBe(3);
    expect(el.querySelector('app-lists-skeleton .trow')).toBeNull();

    items$.next([]);
    fixture.detectChanges();

    expect(el.querySelector('app-lists-skeleton')).toBeNull();
    expect(el.querySelector('app-list-board')).not.toBeNull();
  });
});

describe('ListsPage: creating', () => {
  function render() {
    const api = {
      lists: () => of([]),
      items: () => of([] as Item[]),
      events: () => of([]),
      listsLayout: () => of({ tiles: [] }),
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ApiClient, useValue: api }],
    });
    signIn();
    const fixture = TestBed.createComponent(ListsPage);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('keeps the Listas header without the add button, and both ways back return to the lists', async () => {
    const { fixture, el } = render();
    el.querySelector<HTMLElement>('app-add-button button')!.click();
    fixture.detectChanges();
    // The form is a deferred block: it arrives a moment after the click.
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('app-list-create')).not.toBeNull();
    expect(el.querySelector('app-page-header h1')!.textContent).toContain('Listas');
    expect(el.querySelector('.page-eyebrow')).not.toBeNull();
    expect(el.querySelector('app-add-button')).toBeNull();

    // The gray back button of the first step.
    el.querySelector<HTMLElement>('app-list-create .back')!.click();
    fixture.detectChanges();
    expect(el.querySelector('app-list-create')).toBeNull();
    expect(el.querySelector('app-add-button')).not.toBeNull();

    // The clickable title.
    el.querySelector<HTMLElement>('app-add-button button')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLElement>('app-page-header h1 button')!.click();
    fixture.detectChanges();
    expect(el.querySelector('app-list-create')).toBeNull();
  });
});
