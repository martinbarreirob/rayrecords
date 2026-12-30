import { gone, modalSave } from '../../core/ui/modal.testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Item, List, UpdateList } from '@rayrecords/shared';
import { of, throwError } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { moveItem } from '../../core/move-item';
import { ListSettings } from './list-settings';

const stamp = '2026-11-04T09:00:00.000Z';

function base(over: Partial<List>): List {
  return {
    id: 'a'.repeat(24),
    name: 'Mi lista',
    slug: 'mi-lista',
    kind: 'free',
    fieldDefs: [],
    order: 1,
    archived: false,
    createdAt: stamp,
    updatedAt: stamp,
    ...over,
  };
}

const kanban = base({
  kind: 'board',
  board: {
    columns: [
      { key: 'todo', label: 'Por hacer', color: 'blue' },
      { key: 'doing', label: 'En curso', color: 'amber' },
      { key: 'done', label: 'Hecho', color: 'green' },
    ],
  },
});

const table = base({
  fieldDefs: [
    { key: 'nombre', label: 'Nombre', type: 'text' },
    { key: 'estado', label: 'Estado', type: 'select', options: ['A', 'B'] },
    { key: 'precio', label: 'Precio', type: 'money' },
  ],
});

const simple = base({ name: 'Ideas', captureAlias: 'idea', icon: 'star' });

describe('ListSettings', () => {
  let updates: UpdateList[];
  let deleted: string[];
  let fail = false;

  function setup(list: List, items: Partial<Item>[] = []): ComponentFixture<ListSettings> {
    updates = [];
    deleted = [];
    fail = false;
    const api = {
      lists: () => of([list]),
      updateList: (_id: string, input: UpdateList) => {
        if (fail) return throwError(() => new Error('boom'));
        updates.push(input);
        return of({ ...list, ...input } as List);
      },
      deleteList: (id: string) => {
        if (fail) return throwError(() => new Error('boom'));
        deleted.push(id);
        return of(undefined);
      },
    };
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: api }] });
    const fixture = TestBed.createComponent(ListSettings);
    fixture.componentRef.setInput('list', list);
    fixture.componentRef.setInput('items', items as Item[]);
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    return fixture;
  }

  // The dialog renders in the document body, not inside the fixture.
  const q = (selector: string) => document.querySelector<HTMLElement>(selector)!;
  const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];

  async function settle(fixture: ComponentFixture<ListSettings>) {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function type(fixture: ComponentFixture<ListSettings>, el: HTMLInputElement, v: string) {
    el.value = v;
    el.dispatchEvent(new Event('input'));
    await settle(fixture);
  }

  async function save(fixture: ComponentFixture<ListSettings>) {
    modalSave().click();
    await settle(fixture);
  }

  async function go(fixture: ComponentFixture<ListSettings>, section: string) {
    q('[data-section="' + section + '"]').click();
    await settle(fixture);
  }

  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it('a kanban shows its columns with handle, colour circles and no table fields', async () => {
    const fixture = setup(kanban);
    await settle(fixture);
    await go(fixture, 'columns');
    const rows = all('.rows .row');
    expect(rows.map((r) => r.querySelector<HTMLInputElement>('input.name')!.value)).toEqual([
      'Por hacer',
      'En curso',
      'Hecho',
    ]);
    for (const row of rows) {
      expect(row.querySelector('.grip')).not.toBeNull();
      expect(row.querySelectorAll('app-column-style .trigger')).toHaveLength(2);
    }
    expect(all('.kind')).toHaveLength(0);
  });

  it('disables Save until something changes', async () => {
    const fixture = setup(kanban);
    await settle(fixture);
    expect(modalSave().disabled).toBe(true);
  });

  it('saves a renamed column with its key, a new colour and a new column, keeping fieldDefs', async () => {
    const fixture = setup(kanban);
    await settle(fixture);
    await go(fixture, 'columns');
    await type(fixture, all('.rows .row input.name')[0] as HTMLInputElement, 'Pendiente');
    all('.rows .row')[0]!.querySelectorAll<HTMLElement>('.trigger')[1]!.click();
    await settle(fixture);
    document.body.querySelectorAll<HTMLElement>('.preset')[3]!.click();
    await settle(fixture);
    fixture.componentInstance['addColumn']();
    await settle(fixture);
    await save(fixture);
    expect(updates).toHaveLength(1);
    const update = updates[0]!;
    expect(update.fieldDefs).toEqual([]);
    expect(update.board!.columns[0]).toEqual({ key: 'todo', label: 'Pendiente', color: 'rose' });
    expect(update.board!.columns).toHaveLength(4);
    expect(update.board!.columns[3]!.key).toBe('nuevaColumna');
  });

  it('a column holding cards cannot be deleted; an empty one can', async () => {
    const fixture = setup(kanban, [{ column: 'todo' }, { column: 'todo' }, { column: 'doing' }]);
    await settle(fixture);
    await go(fixture, 'columns');
    const buttons = all('.rows .row button[aria-label="Quitar la columna"]') as HTMLButtonElement[];
    expect(buttons.map((b) => b.disabled)).toEqual([true, true, false]);
    expect(buttons[0]!.title).toContain('2 tarjetas');
    buttons[2]!.click();
    await settle(fixture);
    expect(all('.rows .row')).toHaveLength(2);
  });

  it('reorders columns and keeps their keys', async () => {
    const fixture = setup(kanban);
    await settle(fixture);
    await go(fixture, 'columns');
    const columns = fixture.componentInstance['columns']();
    fixture.componentInstance['setColumns'](moveItem(columns, 0, 2));
    await settle(fixture);
    await save(fixture);
    expect(updates[0]!.board!.columns.map((c) => c.key)).toEqual(['doing', 'done', 'todo']);
  });

  it('a table shows kinds (including unpickable ones) and options, and saves with keys', async () => {
    const fixture = setup(table);
    await settle(fixture);
    await go(fixture, 'columns');
    expect(all('.kind').map((k) => k.textContent!.trim())).toEqual(['Texto', 'Opciones', 'Dinero']);
    expect(all('.option')).toHaveLength(2);
    all('.option')[0]!.click();
    await settle(fixture);
    const input = q('.new-option') as HTMLInputElement;
    input.value = 'C';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    await settle(fixture);
    await save(fixture);
    const defs = updates[0]!.fieldDefs!;
    expect(defs.map((d) => d.key)).toEqual(['nombre', 'estado', 'precio']);
    expect(defs[1]!.options).toEqual(['B', 'C']);
    expect(defs[2]!.type).toBe('money');
  });

  it('a deleted table column is dropped and a new one never reuses its key', async () => {
    const fixture = setup(table);
    await settle(fixture);
    await go(fixture, 'columns');
    (all('.row button[aria-label="Quitar la columna"]')[0] as HTMLElement).click();
    await settle(fixture);
    fixture.componentInstance['addField']();
    await settle(fixture);
    const names = all('.rows .row input.name') as HTMLInputElement[];
    await type(fixture, names[names.length - 1]!, 'Nombre');
    await save(fixture);
    expect(updates[0]!.fieldDefs!.map((d) => d.key)).toEqual(['estado', 'precio', 'nombre2']);
  });

  it('shows the API error inside the dialog and stays open', async () => {
    const fixture = setup(table);
    await settle(fixture);
    fail = true;
    await type(fixture, q('.form input.input') as HTMLInputElement, 'Otro nombre');
    await save(fixture);
    expect(q('footer .alert').textContent).toBeTruthy();
    expect(modalSave()).not.toBeNull();
  });

  it('emits closed on Cancel and reports unsaved changes', async () => {
    const fixture = setup(kanban);
    await settle(fixture);
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    await type(fixture, q('.form input.input') as HTMLInputElement, 'Otro');
    expect(fixture.componentInstance['dirty']()).toBe(true);
    (all('footer .btn').find((b) => b.textContent!.includes('Cancelar')) as HTMLElement).click();
    await gone(fixture);
    expect(closed).toBe(1);
  });

  it('lists the sections: general, columns for boards and tables, and the danger zone', async () => {
    const sections = () => all('[data-section]').map((b) => b.dataset['section']);
    const board = setup(kanban);
    await settle(board);
    expect(sections()).toEqual(['general', 'columns', 'danger']);
    TestBed.resetTestingModule();
    document.body.innerHTML = '';

    const plain = setup(simple);
    await settle(plain);
    expect(sections()).toEqual(['general', 'danger']);
  });

  it('saves the name, the alias and the icon of a simple list, nothing else', async () => {
    const fixture = setup(simple);
    await settle(fixture);
    await type(fixture, q('.form input.input') as HTMLInputElement, 'Ideas 2');
    await type(fixture, q('.alias') as HTMLInputElement, ' Ocurr ');
    q('[aria-label="Icono heart"]').click();
    await settle(fixture);
    await save(fixture);
    expect(updates).toEqual([{ name: 'Ideas 2', captureAlias: 'ocurr', icon: 'heart' }]);
  });

  it('an emptied alias is sent as null and an unchanged one is not sent', async () => {
    const fixture = setup(simple);
    await settle(fixture);
    await type(fixture, q('.alias') as HTMLInputElement, '');
    await save(fixture);
    expect(updates).toEqual([{ name: 'Ideas', captureAlias: null }]);
  });

  it('an invalid alias blocks Save and explains why', async () => {
    const fixture = setup(simple);
    await settle(fixture);
    await type(fixture, q('.alias') as HTMLInputElement, '1abc');
    expect(q('.field-error').textContent).toContain('Debe empezar por una letra');
    expect(modalSave().disabled).toBe(true);
    await save(fixture);
    expect(updates).toEqual([]);
  });

  it('an alias in use shows the API message and goes back to General', async () => {
    const fixture = setup(kanban);
    await settle(fixture);
    await go(fixture, 'columns');
    fixture.componentInstance['alias'].set('compra');
    await settle(fixture);
    fail = true;
    await save(fixture);
    expect(q('footer .alert')).not.toBeNull();
    expect(q('.alias')).not.toBeNull();
  });

  it('archives from the danger zone', async () => {
    const fixture = setup(simple);
    await settle(fixture);
    const archived: List[] = [];
    fixture.componentInstance.archived.subscribe((l) => archived.push(l));
    await go(fixture, 'danger');
    q('.archive').click();
    await settle(fixture);
    expect(updates).toEqual([{ archived: true }]);
    expect(archived).toHaveLength(1);
  });

  it('deleting asks first and says how many items go with the list', async () => {
    const fixture = setup(simple, [{}, {}, {}]);
    await settle(fixture);
    const removed: List[] = [];
    fixture.componentInstance.removed.subscribe((l) => removed.push(l));
    await go(fixture, 'danger');
    expect(q('.warning').textContent).toContain('3 elementos');

    q('.ask-delete').click();
    await settle(fixture);
    expect(deleted).toEqual([]);
    q('.confirm-delete').click();
    await settle(fixture);
    expect(deleted).toEqual([simple.id]);
    expect(removed).toHaveLength(1);
  });

  it('declining the confirmation deletes nothing', async () => {
    const fixture = setup(simple);
    await settle(fixture);
    await go(fixture, 'danger');
    q('.ask-delete').click();
    await settle(fixture);
    const decline = all('.zone-actions .btn').find((b) => b.textContent!.includes('conservarla'));
    decline!.click();
    await settle(fixture);
    expect(q('.ask-delete')).not.toBeNull();
    expect(deleted).toEqual([]);
  });

  it('a failed delete shows the error and keeps the dialog', async () => {
    const fixture = setup(simple);
    await settle(fixture);
    await go(fixture, 'danger');
    q('.ask-delete').click();
    await settle(fixture);
    fail = true;
    q('.confirm-delete').click();
    await settle(fixture);
    expect(q('footer .alert')).not.toBeNull();
  });
});
