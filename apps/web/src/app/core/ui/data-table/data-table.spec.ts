import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHONE_QUERY } from '../viewport';
import { DATA_TABLE } from './data-table';
import { pageWindow } from './pager';
import { TableColumns } from './table-columns';
import { createTable } from './table-model';

interface Item {
  id: string;
  name: string;
  units: number;
}

const KEY = 'rayrecords.table.test';

@Component({
  imports: [DATA_TABLE, TableColumns],
  template: `
    <app-table-columns [table]="table" />
    <app-data-table
      label="Cosas"
      loadingText="Cargando cosas…"
      pressable
      [table]="table"
      [rows]="rows()"
      [loading]="loading()"
      [selected]="selected()"
      [paged]="paged()"
      [resetOn]="filter()"
      (rowPress)="pressed($event.id)"
    >
      <ng-template [appCell]="table" column="name" let-row>
        <button type="button" class="row-key">{{ row.name }}</button>
      </ng-template>
      <ng-template [appCell]="table" column="units" let-row>{{ drawn(row) }}</ng-template>
      <ng-template [appCell]="table" column="link" let-row>
        <a href="#x">Ir a {{ row.id }}</a>
      </ng-template>
      <ng-template [appRowActions]="table" let-row>
        <button type="button" class="menu">Opciones: {{ row.name }}</button>
      </ng-template>
      <ng-template [appPhoneRow]="table" let-row>
        <b>{{ row.name }}</b> <button type="button" class="inner">Llamar</button>
      </ng-template>
      <ng-template appTableEmpty>No hay cosas.</ng-template>
    </app-data-table>
  `,
})
class Host {
  readonly table = createTable<Item>({
    id: 'test',
    sort: { id: 'name', direction: 'asc' },
    resizable: true,
    columns: [
      { id: 'name', label: 'Nombre', width: 200, hideable: false, sort: (row) => row.name },
      { id: 'units', label: 'Unidades', width: 150, numeric: true, sort: (row) => row.units },
      { id: 'link', label: 'Enlace' },
    ],
  });
  readonly rows = signal<Item[]>([
    { id: 'p', name: 'Pan', units: 4 },
    { id: 'a', name: 'Agua', units: 9 },
  ]);
  readonly loading = signal(false);
  readonly selected = signal<string | null>(null);
  readonly paged = signal(false);
  readonly filter = signal('');
  readonly pressed = vi.fn<(id: string) => void>();
  readonly drawn = vi.fn((row: Item) => row.units);
}

describe('DataTable', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  let root: HTMLElement;

  beforeEach(() => localStorage.removeItem(KEY));
  afterEach(() => {
    localStorage.removeItem(KEY);
    vi.unstubAllGlobals();
  });

  function setup(change?: (host: Host) => void): void {
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    root = fixture.nativeElement as HTMLElement;
    change?.(host);
    fixture.detectChanges();
  }

  const names = () => [...root.querySelectorAll('.row-key')].map((node) => node.textContent);
  const header = (id: string) => root.querySelector<HTMLElement>(`th.c-${id}`)!;
  const grip = (id: string) => header(id).querySelector<HTMLElement>('[role="separator"]')!;
  const cols = () => [...root.querySelectorAll<HTMLElement>('col')].map((col) => col.style.width);
  const click = (node: HTMLElement) => {
    node.click();
    fixture.detectChanges();
  };
  const pointer = (type: string, target: EventTarget, clientX: number) => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, button: 0 }));
    fixture.detectChanges();
  };

  it('sorts with a press on a header, and says so on it', () => {
    setup();
    expect(names()).toEqual(['Agua', 'Pan']);
    expect(header('name').getAttribute('aria-sort')).toBe('ascending');
    expect(header('units').hasAttribute('aria-sort')).toBe(false);

    click(header('units').querySelector('button')!);
    expect(header('units').getAttribute('aria-sort')).toBe('descending');
    expect(header('name').hasAttribute('aria-sort')).toBe(false);
    click(header('units').querySelector('button')!);
    expect(header('units').getAttribute('aria-sort')).toBe('ascending');
    expect(names()).toEqual(['Pan', 'Agua']);
    // Nothing to sort by: plain text.
    expect(header('link').querySelector('button')).toBeNull();
  });

  it('hides and shows a column from the menu, which stays open, and puts all back', () => {
    setup();
    click(root.querySelector<HTMLElement>('app-table-columns button')!);
    const options = () => [...document.querySelectorAll<HTMLButtonElement>('.dd-menu .dd-opt')];
    // The name cannot go, so it is not offered.
    expect(options().map((node) => node.textContent?.trim())).toEqual([
      'Unidades',
      'Enlace',
      'Restablecer',
    ]);
    expect(options()[2]!.disabled).toBe(true);
    click(options()[0]!);
    expect(options()[0]!.getAttribute('aria-checked')).toBe('false');
    expect(header('units')).toBeNull();
    expect(root.querySelector('td.c-units')).toBeNull();
    expect(cols()).toHaveLength(3);

    click(options()[2]!);
    expect(header('units')).not.toBeNull();
    expect(options()).toHaveLength(0);
  });

  it('marks the chosen row', () => {
    setup((page) => page.selected.set('p'));
    const rows = [...root.querySelectorAll('tbody tr')];
    expect(rows.map((row) => row.getAttribute('aria-selected'))).toEqual(['false', 'true']);
    host.selected.set(null);
    fixture.detectChanges();
    expect(rows[1]!.hasAttribute('aria-selected')).toBe(false);
  });

  it('tells which row was pressed, once, and leaves the controls inside it alone', () => {
    setup();
    click(root.querySelector<HTMLElement>('td.c-units')!);
    expect(host.pressed.mock.calls).toEqual([['a']]);
    click(root.querySelector<HTMLElement>('.row-key')!);
    expect(host.pressed.mock.calls).toEqual([['a'], ['a']]);
    click(root.querySelector<HTMLElement>('td.c-link a')!);
    click(root.querySelector<HTMLElement>('.menu')!);
    expect(host.pressed).toHaveBeenCalledTimes(2);
  });

  /** Widths on screen, which jsdom does not work out. */
  const onScreen = (widths: Record<string, number>) => {
    for (const [id, width] of Object.entries(widths)) {
      vi.spyOn(header(id), 'getBoundingClientRect').mockReturnValue({ width } as DOMRect);
    }
  };

  it('changes a width with the arrow keys and gives it back with a double click', () => {
    setup();
    onScreen({ name: 260, units: 170, link: 100 });
    const edge = grip('name');
    expect(edge.getAttribute('role')).toBe('separator');
    edge.dispatchEvent(new FocusEvent('focus'));
    fixture.detectChanges();
    expect(edge.getAttribute('aria-valuenow')).toBe('260');
    const press = (key: string) => {
      edge.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      fixture.detectChanges();
    };
    press('ArrowRight');
    expect(host.table.widths()).toEqual({ name: 276, units: 154, link: 100 });
    press('ArrowLeft');
    expect(host.table.widths()).toEqual({ name: 244, units: 186, link: 100 });

    edge.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    fixture.detectChanges();
    expect(host.table.widths()).toEqual({ units: 186, link: 100 });
    // The edge of the last column is the edge of the table.
    expect(grip('link')).toBeNull();
  });

  it('drags the edge of a column without sorting nor drawing the rows again', () => {
    setup();
    onScreen({ name: 260, units: 150, link: 200 });
    pointer('pointerdown', grip('units'), 500);
    TestBed.tick();
    host.drawn.mockClear();
    for (const clientX of [520, 540]) {
      document.dispatchEvent(new MouseEvent('pointermove', { clientX }));
      TestBed.tick();
    }
    expect(host.drawn).not.toHaveBeenCalled();
    expect(host.table.widths()['units']).toBe(190);
    expect(localStorage.getItem(KEY)).toBeNull();
    pointer('pointerup', document, 540);
    click(grip('units'));

    expect(host.table.widths()).toEqual({ name: 260, units: 190, link: 160 });
    expect(localStorage.getItem(KEY)).toContain('190');
    expect(host.table.sort()?.id).toBe('name');
    // Released, it no longer follows.
    pointer('pointermove', document, 700);
    expect(host.table.widths()).toEqual({ name: 260, units: 190, link: 160 });
  });

  it('leaves the widths as they were when a drag is given up with Escape', () => {
    setup();
    onScreen({ name: 260, units: 170, link: 100 });
    pointer('pointerdown', grip('units'), 0);
    pointer('pointermove', document, 10);
    expect(host.table.widths()).toEqual({ name: 260, units: 180, link: 90 });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(host.table.widths()).toEqual({});
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('a press on the edge that does not move changes nothing', () => {
    setup();
    pointer('pointerdown', grip('name'), 100);
    pointer('pointerup', document, 100);
    expect(host.table.customised()).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('shows ghosts while the first rows load and what to say when there are none', () => {
    setup((page) => {
      page.rows.set([]);
      page.loading.set(true);
    });
    expect(root.querySelector('[role="status"]')?.textContent).toBe('Cargando cosas…');
    expect(root.querySelectorAll('tbody.ghosts tr').length).toBeGreaterThan(0);
    expect(root.querySelector('.none')).toBeNull();

    host.loading.set(false);
    fixture.detectChanges();
    expect(root.querySelector('[role="status"]')).toBeNull();
    expect(root.querySelector('tbody')).toBeNull();
    expect(root.querySelector('.none')?.textContent).toContain('No hay cosas.');
  });

  it('pages the rows and starts over when the filters or the order change', () => {
    setup((page) => {
      page.paged.set(true);
      page.rows.set(
        Array.from({ length: 45 }, (_, index) => ({
          id: String(index),
          name: `Cosa ${index}`,
          units: index,
        })),
      );
    });
    const current = () => root.querySelector('app-pager [aria-current]')?.textContent?.trim();
    const page = (label: string) =>
      click(root.querySelector<HTMLElement>(`app-pager [aria-label="${label}"]`)!);
    expect(names()).toHaveLength(20);
    page('Última página');
    expect(current()).toBe('3');
    expect(names()).toEqual(['Cosa 40', 'Cosa 41', 'Cosa 42', 'Cosa 43', 'Cosa 44']);

    host.filter.set('otra');
    fixture.detectChanges();
    expect(current()).toBe('1');
    page('Página 2');
    expect(names()[0]).toBe('Cosa 20');
    click(header('name').querySelector('button')!);
    expect(current()).toBe('1');
    expect(names()[0]).toBe('Cosa 44');

    // The page asked for no longer exists: the last one there is.
    page('Página 3');
    host.rows.update((rows) => rows.slice(0, 21));
    fixture.detectChanges();
    expect(current()).toBe('2');
    expect(names()).toHaveLength(1);
  });

  it('draws each row whole on a phone, as a button that keeps its own controls', () => {
    vi.stubGlobal('matchMedia', (media: string) => ({ matches: media === PHONE_QUERY }));
    setup();
    expect(root.querySelector('table')).toBeNull();
    const rows = [...root.querySelectorAll<HTMLElement>('.phone-row')];
    expect(rows.map((row) => row.querySelector('b')?.textContent)).toEqual(['Agua', 'Pan']);
    click(rows[0]!.querySelector('b')!);
    rows[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(host.pressed.mock.calls).toEqual([['a'], ['p']]);

    const inner = rows[0]!.querySelector<HTMLElement>('.inner')!;
    click(inner);
    inner.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(host.pressed).toHaveBeenCalledTimes(2);
  });
});

describe('pageWindow', () => {
  it('keeps the current page in the middle without leaving the ends', () => {
    expect(pageWindow(0, 1, 5)).toEqual([0]);
    expect(pageWindow(0, 9, 5)).toEqual([0, 1, 2, 3, 4]);
    expect(pageWindow(4, 9, 5)).toEqual([2, 3, 4, 5, 6]);
    expect(pageWindow(8, 9, 5)).toEqual([4, 5, 6, 7, 8]);
    expect(pageWindow(2, 3, 5)).toEqual([0, 1, 2]);
  });
});
