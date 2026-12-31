import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import type {
  BoardColumn,
  CreateItem,
  Item,
  List,
  ListLabel,
  UpdateItem,
} from '@rayrecords/shared';
import { of } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { PHONE_QUERY } from '../../core/ui/viewport';
import { MarkdownEditor } from '../../core/ui/markdown-editor';
import { draftCard } from './board-logic';
import { ItemSidebar } from './item-sidebar';

const stamp = '2026-11-04T09:00:00.000Z';
const item = {
  id: 'a'.repeat(24),
  listId: 'b'.repeat(24),
  title: 'Reserva online',
  text: 'Probar con el calendario',
  tags: [],
  extra: {},
  column: 'enCurso',
  order: 1,
  source: 'manual',
  createdAt: stamp,
  updatedAt: stamp,
} as Item;
const columns: BoardColumn[] = [
  { key: 'porHacer', label: 'Por hacer', color: 'blue' },
  { key: 'enCurso', label: 'En curso', color: 'amber' },
  { key: 'hecho', label: 'Hecho', color: 'green' },
];

describe('ItemSidebar', () => {
  let updates: { id: string; input: UpdateItem }[];
  let creates: CreateItem[];
  let labels: ListLabel[];

  function setup(shown: Item = item, attached = false): ComponentFixture<ItemSidebar> {
    updates = [];
    creates = [];
    labels = [];
    const api = {
      createItem: (input: CreateItem) => {
        creates.push(input);
        return of({ ...item, ...input, id: 'c'.repeat(24) } as unknown as Item);
      },
      saveListLabel: (_id: string, label: ListLabel) => {
        labels.push(label);
        return of({} as List);
      },
      updateItem: (id: string, input: UpdateItem) => {
        updates.push({ id, input });
        return of({ ...item, ...input } as unknown as Item);
      },
    };
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: api }] });
    const fixture = TestBed.createComponent(ItemSidebar);
    // Only an element in the document can take the focus.
    if (attached) document.body.append(fixture.nativeElement as HTMLElement);
    fixture.componentRef.setInput('item', shown);
    fixture.componentRef.setInput('columns', columns);
    fixture.detectChanges();
    return fixture;
  }

  const el = (fixture: ComponentFixture<ItemSidebar>) => fixture.nativeElement as HTMLElement;

  /** The description: what it shows, and typing in it or leaving it as its editor reports them. */
  function description(fixture: ComponentFixture<ItemSidebar>) {
    const editor = fixture.debugElement.query(By.directive(MarkdownEditor))
      .componentInstance as MarkdownEditor;
    return {
      value: () => editor.value(),
      type: (text: string) => {
        editor.valueChange.emit(text);
        fixture.detectChanges();
      },
      leave: () => editor.blurred.emit(),
    };
  }

  it('is a modal with the title, its properties and buttons under it, and then the description', () => {
    const fixture = setup();
    const panel = el(fixture).querySelector('.panel')!;
    const blocks = [...panel.querySelector('.content')!.children];
    expect(blocks.map((block) => block.classList[0])).toEqual(['head', 'props', 'description']);
    expect(panel.querySelector<HTMLTextAreaElement>('textarea.title')!.value).toBe(
      'Reserva online',
    );
    expect(description(fixture).value()).toBe('Probar con el calendario');
    const props = panel.querySelector('.props')!;
    // When it was created, state, priority and labels, in this order.
    const meta = [...props.querySelector('.meta')!.children];
    expect(meta.map((one) => one.textContent!.trim())).toEqual([
      '4 nov 2026',
      'En curso',
      'Sin prioridad',
      '',
    ]);
    expect(meta[3]!.getAttribute('aria-label')).toBe('Etiquetas');
    // The delete button is the last thing of the properties.
    expect(props.lastElementChild!.textContent!.trim()).toBe('Eliminar');
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.getAttribute('aria-modal')).toBe('true');
    expect(panel.querySelector('button.close[aria-label="Cerrar"]')).not.toBeNull();
  });

  it('on a phone the bar of the sheet has the name and the cross', () => {
    vi.stubGlobal('matchMedia', (media: string) => ({ matches: media === PHONE_QUERY }));
    try {
      const root = el(setup());
      expect(root.querySelector('.sheet-bar h2')!.textContent).toBe('Editar tarjeta');
      expect(root.querySelectorAll('.sheet-bar [aria-label="Cerrar"]')).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows the state and the priority as chips that open a menu with the options', () => {
    const fixture = setup();
    const root = el(fixture);
    const chips = root.querySelectorAll<HTMLElement>('app-dropdown .trigger');
    expect(chips[0]!.textContent).toContain('En curso');
    expect(chips[0]!.querySelector('app-status-icon')).not.toBeNull();
    expect(chips[1]!.textContent).toContain('Sin prioridad');
    expect(document.body.querySelector('.dd-menu')).toBeNull();

    chips[0]!.click();
    fixture.detectChanges();
    const options = document.body.querySelectorAll<HTMLElement>('.dd-menu .dd-opt');
    expect([...options].map((o) => o.textContent!.trim())).toEqual([
      'Por hacer',
      'En curso',
      'Hecho',
    ]);
    expect(options[1]!.getAttribute('aria-selected')).toBe('true');

    const moved: string[] = [];
    fixture.componentInstance.moveTo.subscribe((key) => moved.push(key));
    options[2]!.click();
    fixture.detectChanges();
    expect(moved).toEqual(['hecho']);
    expect(document.body.querySelector('.dd-menu')).toBeNull();
  });

  it('saves the priority in extra and clears it with null', () => {
    const fixture = setup();
    const sidebar = fixture.componentInstance as unknown as { setPriority(v: string | null): void };
    sidebar.setPriority('high');
    sidebar.setPriority(null);
    expect(updates.map((u) => u.input)).toEqual([
      { extra: { priority: 'high' } },
      { extra: { priority: null } },
    ]);
  });

  it('a press on empty space of the panel takes the focus out of the text', () => {
    const fixture = setup();
    document.body.append(el(fixture));
    const title = el(fixture).querySelector<HTMLTextAreaElement>('textarea.title')!;
    title.focus();
    expect(document.activeElement).toBe(title);
    el(fixture)
      .querySelector('.props .created')!
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(document.activeElement).not.toBe(title);
    el(fixture).remove();
  });

  it('saves the title and the description when they lose the focus, and only if they changed', () => {
    const fixture = setup();
    const text = description(fixture);
    text.leave();
    expect(updates).toHaveLength(0);

    text.type('Nueva descripción');
    text.leave();
    expect(updates).toEqual([
      { id: item.id, input: { title: 'Reserva online', text: 'Nueva descripción' } },
    ]);

    // Saved already: leaving it does not save the same again.
    text.leave();
    expect(updates).toHaveLength(1);
  });

  it('clears the description with null and keeps the old title when it is left empty', () => {
    const fixture = setup();
    const title = el(fixture).querySelector<HTMLTextAreaElement>('textarea.title')!;
    title.value = '  ';
    title.dispatchEvent(new Event('input'));
    title.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(updates).toHaveLength(0);
    expect(title.value).toBe('Reserva online');

    description(fixture).type('');
    description(fixture).leave();
    expect(updates[0]!.input).toEqual({ title: 'Reserva online', text: null });
  });

  it('keeps the title on one wrapping line: a pasted line break becomes a space', () => {
    const fixture = setup();
    const title = el(fixture).querySelector<HTMLTextAreaElement>('textarea.title')!;
    expect(title.rows).toBe(1);
    title.value = 'Reserva\n  online\r\nnueva';
    title.dispatchEvent(new Event('input'));
    expect(title.value).toBe('Reserva online nueva');
    title.dispatchEvent(new Event('blur'));
    expect(updates[0]!.input.title).toBe('Reserva online nueva');
  });

  describe('labels', () => {
    const list = {
      id: item.listId,
      name: 'Web',
      fieldDefs: [],
      board: { columns },
      labels: [{ name: 'urgente', color: 'red' }],
    } as unknown as List;

    function open(tags: string[] = ['web']) {
      const fixture = setup({ ...item, tags }, true);
      fixture.componentRef.setInput('list', list);
      fixture.componentRef.setInput('usedTags', ['web', 'api']);
      fixture.detectChanges();
      // «L» opens the menu.
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true }));
      fixture.detectChanges();
      const input = document.querySelector<HTMLInputElement>('.menu input')!;
      return {
        fixture,
        rows: () =>
          [...document.querySelectorAll<HTMLElement>('.menu .row')].map((row) =>
            row.querySelector('.name')!.textContent!.trim(),
          ),
        row: (name: string) =>
          [...document.querySelectorAll<HTMLElement>('.menu .row')].find((row) =>
            row.textContent!.includes(name),
          )!,
        type: (text: string) => {
          input.value = text;
          input.dispatchEvent(new Event('input'));
          fixture.detectChanges();
        },
        press: (key: string) => {
          input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
          fixture.detectChanges();
        },
        chips: () =>
          [...el(fixture).querySelectorAll('.tags .tag-chip')].map((c) => c.textContent!.trim()),
      };
    }

    afterEach(() => document.body.replaceChildren());

    it('offers the ones of the card first and then the rest of the list, each with its colour', () => {
      const menu = open();
      expect(menu.rows()).toEqual(['web', 'api', 'urgente']);
      expect(menu.row('web').getAttribute('aria-selected')).toBe('true');
      expect(menu.row('urgente').querySelector('.label-dot')!.classList).toContain('label-red');
      expect(menu.row('api').querySelector('.label-dot')!.classList).toContain('label-grey');
    });

    it('ticks several on and off without closing, each saved over the one before', () => {
      const menu = open();
      menu.row('urgente').click();
      menu.fixture.detectChanges();
      menu.row('web').click();
      menu.fixture.detectChanges();
      // They keep their place while the menu is open.
      expect(menu.rows()).toEqual(['web', 'api', 'urgente']);
      expect(updates.map((u) => u.input.tags)).toEqual([['web', 'urgente'], ['urgente']]);
      expect(menu.chips()).toEqual(['urgente']);
    });

    it('creates what was typed after asking for its colour, and puts it on the card', () => {
      const menu = open();
      menu.type(' Diseño ');
      expect(menu.rows()).toEqual(['Crear etiqueta: «diseño»']);
      menu.press('Enter');
      expect(menu.rows()).toHaveLength(9);
      expect(labels).toEqual([]);
      menu.type('naran');
      menu.press('Enter');
      expect(labels).toEqual([{ name: 'diseño', color: 'orange' }]);
      expect(updates.map((u) => u.input)).toEqual([{ tags: ['web', 'diseño'] }]);
      expect(document.querySelector('.menu .row')).toBeNull();
    });

    it('goes back from the colours with Escape, and out with another, the card still open', () => {
      const menu = open();
      menu.type('nueva');
      menu.press('Enter');
      menu.press('Escape');
      expect(menu.rows()).toEqual(['web', 'api', 'urgente']);
      menu.press('Escape');
      expect(document.querySelector('.menu .row')).toBeNull();
      expect(el(menu.fixture).querySelector('.backdrop')!.classList).not.toContain('leaving');
    });

    it('changes the colour of a label without touching the card', () => {
      const menu = open();
      menu.row('api').querySelector<HTMLElement>('.recolor')!.click();
      menu.fixture.detectChanges();
      menu.row('Verde').click();
      menu.fixture.detectChanges();
      expect(labels).toEqual([{ name: 'api', color: 'green' }]);
      expect(updates).toEqual([]);
      expect(menu.rows()).toEqual(['web', 'api', 'urgente']);
    });

    it('does not open with an L typed in the title', () => {
      const fixture = setup(item, true);
      el(fixture)
        .querySelector('textarea.title')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true }));
      fixture.detectChanges();
      expect(document.querySelector('app-dropdown [aria-expanded="true"]')).toBeNull();
    });
  });

  describe('a new card', () => {
    const draft = draftCard(item.listId, 'porHacer');

    it('opens empty, in its column, with no priority, no delete button and the cursor in the title', () => {
      const fixture = setup(draft, true);
      const root = el(fixture);
      const title = root.querySelector<HTMLTextAreaElement>('textarea.title')!;
      expect(title.value).toBe('');
      expect(document.activeElement).toBe(title);
      const chips = root.querySelectorAll<HTMLElement>('app-dropdown .trigger');
      expect(chips[0]!.textContent).toContain('Por hacer');
      expect(chips[1]!.textContent).toContain('Sin prioridad');
      expect(root.querySelector('.props .btn.danger')).toBeNull();
      expect(root.querySelector('.created')).toBeNull();
      root.remove();
    });

    it('saves nothing while it has no title, and keeps what is chosen in the draft', () => {
      const fixture = setup(draft);
      const changes: Item[] = [];
      fixture.componentInstance.draftChange.subscribe((next) => changes.push(next));
      const sidebar = fixture.componentInstance as unknown as { setPriority(v: string): void };
      sidebar.setPriority('high');
      el(fixture).querySelector('textarea.title')!.dispatchEvent(new Event('blur'));
      expect(creates).toHaveLength(0);
      expect(updates).toHaveLength(0);
      expect(changes).toEqual([{ ...draft, extra: { priority: 'high' } }]);
    });

    it('is created once with its title, column and what was chosen, and goes on as that card', () => {
      const fixture = setup({ ...draft, tags: ['web'], extra: { priority: 'low' } });
      const created: Item[] = [];
      fixture.componentInstance.created.subscribe((card) => created.push(card));
      const title = el(fixture).querySelector<HTMLTextAreaElement>('textarea.title')!;
      title.value = ' Nueva tarea ';
      title.dispatchEvent(new Event('input'));
      title.dispatchEvent(new Event('blur'));
      expect(creates).toEqual([
        {
          listId: item.listId,
          title: 'Nueva tarea',
          tags: ['web'],
          extra: { priority: 'low' },
          source: 'manual',
          column: 'porHacer',
        },
      ]);
      expect(created).toHaveLength(1);

      // The owner swaps the draft for the card: what is being typed stays and is saved to it.
      const text = description(fixture);
      text.type('Detalles');
      fixture.componentRef.setInput('item', { ...created[0]!, text: undefined });
      fixture.detectChanges();
      expect(text.value()).toBe('Detalles');
      text.leave();
      expect(creates).toHaveLength(1);
      expect(updates).toEqual([
        { id: created[0]!.id, input: { title: 'Nueva tarea', text: 'Detalles' } },
      ]);
    });
  });

  it('fades out and then closes with its X button, Escape or a click outside', async () => {
    for (const close of [
      (root: HTMLElement) => root.querySelector<HTMLElement>('button.close')!.click(),
      (root: HTMLElement) =>
        root
          .querySelector('.panel')!
          .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
      // With the focus lost to the page (what had it was removed) Escape still closes it.
      () =>
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
      (root: HTMLElement) => {
        const backdrop = root.querySelector<HTMLElement>('.backdrop')!;
        backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        backdrop.click();
      },
    ]) {
      TestBed.resetTestingModule();
      document.body.replaceChildren();
      const fixture = setup(item, true);
      let closed = 0;
      fixture.componentInstance.closed.subscribe(() => closed++);
      close(el(fixture));
      fixture.detectChanges();
      expect(el(fixture).querySelector('.backdrop')!.classList).toContain('leaving');
      expect(closed).toBe(0);
      await new Promise((resolve) => setTimeout(resolve, 220));
      expect(closed).toBe(1);
    }
    document.body.replaceChildren();
  });

  it('never cancels a press inside it, which would keep the cursor out of its fields', () => {
    const fixture = setup(item, true);
    const inside = ['.title', 'app-markdown-editor .body', '.panel'];
    for (const selector of inside) {
      for (const type of ['mousedown', 'click']) {
        const event = new MouseEvent(type, { bubbles: true, cancelable: true });
        el(fixture).querySelector(selector)!.dispatchEvent(event);
        expect(event.defaultPrevented, `${type} on ${selector}`).toBe(false);
      }
    }
    expect(el(fixture).querySelector('.backdrop')!.classList).not.toContain('leaving');
    fixture.nativeElement.remove();
  });

  it('stays open when a selection dragged out of it ends on the backdrop, or Escape is elsewhere', () => {
    const fixture = setup(item, true);
    const outside = document.createElement('input');
    document.body.append(outside);
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    el(fixture)
      .querySelector('textarea.title')!
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    el(fixture).querySelector<HTMLElement>('.backdrop')!.click();
    outside.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(el(fixture).querySelector('.backdrop')!.classList).not.toContain('leaving');
    expect(closed).toBe(0);
    document.body.replaceChildren();
  });

  it('Tab goes round the modal instead of leaving it', () => {
    const fixture = setup(item, true);
    const panel = el(fixture).querySelector<HTMLElement>('.panel')!;
    const tab = (shiftKey: boolean) => {
      const event = new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey,
        bubbles: true,
        cancelable: true,
      });
      document.activeElement!.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const stops = [
      ...panel.querySelectorAll<HTMLElement>('button:not([disabled]), textarea'),
    ].filter((element) => !element.closest('[hidden]'));
    const first = stops[0]!;
    const last = stops[stops.length - 1]!;

    last.focus();
    expect(tab(false)).toBe(true);
    expect(document.activeElement).toBe(first);
    expect(tab(true)).toBe(true);
    expect(document.activeElement).toBe(last);
    // In the middle Tab is left to the browser.
    first.focus();
    expect(tab(false)).toBe(false);
    document.body.replaceChildren();
  });

  it('keeps the cursor after what was pasted when a line break is taken out of the title', () => {
    const fixture = setup();
    const title = el(fixture).querySelector<HTMLTextAreaElement>('textarea.title')!;
    title.value = 'Reserva\nnueva online';
    title.setSelectionRange(13, 13);
    title.dispatchEvent(new Event('input'));
    expect(title.value).toBe('Reserva nueva online');
    expect(title.selectionStart).toBe(13);
  });
  it('takes the focus on opening, keeps it on a press inside and gives it back on closing', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const fixture = setup(item, true);
    const panel = el(fixture).querySelector<HTMLElement>('.panel')!;
    expect(document.activeElement).toBe(panel);

    // A press on the modal itself is not a press outside.
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    panel.click();
    expect(el(fixture).querySelector('.backdrop')!.classList).not.toContain('leaving');
    el(fixture)
      .querySelector('.props .created')!
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(document.activeElement).not.toBe(opener);
    expect(closed).toBe(0);

    fixture.destroy();
    expect(document.activeElement).toBe(opener);
    document.body.replaceChildren();
  });

  it('copies the card as text, with what is being written, once it knows its list', async () => {
    const fixture = setup();
    expect(el(fixture).querySelector('[data-copy]')).toBeNull();

    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (text: string) => Promise.resolve(void copied.push(text)) },
    });
    fixture.componentRef.setInput('list', {
      name: 'Web',
      fieldDefs: [],
      board: { columns },
    } as unknown as List);
    description(fixture).type('Con el calendario nuevo');
    el(fixture).querySelector<HTMLButtonElement>('[data-copy]')!.click();
    await fixture.whenStable();
    Reflect.deleteProperty(navigator, 'clipboard');

    expect(copied).toEqual([
      '# Reserva online\n\n- Lista: Web\n- Estado: En curso\n\nCon el calendario nuevo\n',
    ]);
    expect(el(fixture).querySelector('[data-copy]')?.textContent).toContain('Copiado');
  });
});
