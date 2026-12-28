import { TestBed, type ComponentFixture } from '@angular/core/testing';
import {
  NOTE_GAP,
  type List,
  type NoteBoard,
  type NoteCard,
  type NoteGroup,
} from '@rayrecords/shared';
import { Subject, of, throwError } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { PHONE_QUERY } from '../../core/ui/viewport';
import { NotesPage } from './notes-page';

const stamp = '2026-11-04T09:00:00.000Z';
const id = (n: number) => n.toString(16).padStart(24, '0');

function card(n: number, extra: Partial<NoteCard> = {}): NoteCard {
  return {
    id: id(n),
    text: `nota ${n}`,
    x: 24,
    y: 24 + 200 * (n - 1),
    w: 280,
    groupId: null,
    doneAt: null,
    createdAt: stamp,
    updatedAt: stamp,
    ...extra,
  };
}

const group: NoteGroup = {
  id: id(900),
  title: 'Reforma',
  x: 400,
  y: 24,
  w: 296,
  h: 200,
  createdAt: stamp,
  updatedAt: stamp,
};

describe('NotesPage', () => {
  let board$: Subject<NoteBoard>;
  let mobile: boolean;
  let sent: unknown[][];
  let animated: boolean;
  let offline: boolean;
  const originalMatchMedia = window.matchMedia;

  function render(board?: NoteBoard): { fixture: ComponentFixture<NotesPage>; el: HTMLElement } {
    window.matchMedia = ((query: string) => ({
      // No animations unless asked for: what is closed is gone at once.
      matches: (!animated && query.includes('reduced-motion')) || (mobile && query === PHONE_QUERY),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    const call =
      (name: string, result: (...args: never[]) => unknown) =>
      (...args: unknown[]) => {
        sent.push([name, ...args]);
        if (offline) return throwError(() => new Error('offline'));
        return of(result(...(args as never[])));
      };
    const api = {
      noteBoard: () => board$,
      doneNoteCards: () => new Subject(),
      lists: () => of([{ id: 'L', name: 'Series', fieldDefs: [] } as unknown as List]),
      createNoteCard: call('create', (input: Partial<NoteCard>) => card(77, input)),
      updateNoteCard: call('update', (cardId: string) => card(parseInt(cardId, 16))),
      deleteNoteCard: call('delete', () => undefined),
      deleteNoteGroup: call('deleteGroup', () => []),
      updateNoteGroup: call('updateGroup', (_: string, patch: object) => ({ ...group, ...patch })),
      moveNoteCards: call('move', () => []),
    };
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: api }] });
    const fixture = TestBed.createComponent(NotesPage);
    document.body.append(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();
    if (board) {
      board$.next(board);
      fixture.detectChanges();
    }
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    board$ = new Subject<NoteBoard>();
    mobile = false;
    sent = [];
    animated = false;
    offline = false;
    localStorage.clear();
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100);
  });

  afterEach(() => {
    vi.useRealTimers();
    window.matchMedia = originalMatchMedia;
    vi.restoreAllMocks();
  });

  const button = (el: ParentNode, name: string) =>
    [...el.querySelectorAll('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim() === name,
    )!;

  const headerButtons = (el: HTMLElement) =>
    [...el.querySelectorAll('header .page-actions button')].map((b) =>
      (b.getAttribute('aria-label') ?? b.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );

  const pointer = (target: EventTarget, type: string, x = 0, y = 0, init: MouseEventInit = {}) =>
    target.dispatchEvent(
      Object.assign(
        new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y, ...init }),
        { isPrimary: true, pointerType: 'mouse', pointerId: 1 },
      ),
    );

  /** Presses a note of the canvas and leaves its editor open. */
  function open(fixture: ComponentFixture<NotesPage>, n: number): HTMLElement {
    const el = fixture.nativeElement as HTMLElement;
    pointer(el.querySelector(`[data-note-id="${id(n)}"]`)!, 'pointerdown');
    pointer(document, 'pointerup');
    fixture.detectChanges();
    return el.querySelector<HTMLElement>('app-note-editor')!;
  }

  function write(field: HTMLTextAreaElement, text: string): void {
    field.value = text;
    field.dispatchEvent(new Event('input'));
  }

  describe('loading', () => {
    it('on desktop shows the skeleton in the place of the canvas and not the empty state', () => {
      const { el } = render();

      expect(el.querySelector('.canvas[aria-busy="true"] app-notes-skeleton')).not.toBeNull();
      expect(el.querySelector('[role="status"]')?.textContent).toContain('Cargando notas');
      expect(el.textContent).not.toContain('Un folio en blanco');
    });

    it('on a phone shows ghost rows', () => {
      mobile = true;
      const { el } = render();

      expect(el.querySelectorAll('app-notes-skeleton .ghost-row').length).toBeGreaterThan(4);
      expect(el.querySelector('.board')).toBeNull();
    });

    it('with the notes the skeleton goes; with none, the empty state comes', () => {
      const { fixture, el } = render({ cards: [card(1), card(2)], groups: [] });
      expect(el.querySelector('app-notes-skeleton')).toBeNull();
      expect(el.querySelectorAll('app-note-card').length).toBe(2);

      board$.next({ cards: [], groups: [] });
      fixture.detectChanges();
      expect(el.textContent).toContain('Un folio en blanco');
    });
  });

  it('the header: the lock, Ordenar, Terminadas and Nueva nota; on a phone only Terminadas', () => {
    expect(headerButtons(render().el)).toEqual([
      'Bloquear la disposición',
      'Ordenar notas',
      'Terminadas (0)',
      'Nueva nota Alt N',
    ]);

    TestBed.resetTestingModule();
    mobile = true;
    expect(headerButtons(render().el)).toEqual(['Terminadas (0)']);
  });

  describe('editor', () => {
    it('pressing a note opens it; closing it saves only what changed, in one request', () => {
      const { fixture } = render({ cards: [card(1, { text: 'Pan\nIntegral' })], groups: [] });
      const editor = open(fixture, 1);
      const title = editor.querySelector<HTMLTextAreaElement>('.title')!;
      expect(title.value).toBe('Pan');

      write(title, 'Pan de molde');
      button(editor, 'Cerrar').click();
      fixture.detectChanges();

      expect(sent).toEqual([['update', id(1), { text: 'Pan de molde\nIntegral' }]]);
      expect(fixture.nativeElement.querySelector('app-note-editor')).toBeNull();
    });

    it('closing with nothing changed, or with the title emptied, saves nothing', () => {
      const { fixture } = render({ cards: [card(1)], groups: [] });
      button(open(fixture, 1), 'Cerrar').click();
      fixture.detectChanges();

      const editor = open(fixture, 1);
      write(editor.querySelector('.title')!, '');
      button(editor, 'Cerrar').click();

      expect(sent).toEqual([]);
    });

    it('a blank line under the title is no change', () => {
      const { fixture } = render({ cards: [card(1, { text: 'Compra\n\nleche' })], groups: [] });
      button(open(fixture, 1), 'Cerrar').click();
      fixture.detectChanges();
      button(open(fixture, 1), 'Hecha').click();

      expect(sent).toEqual([['update', id(1), { done: true }]]);
    });

    it('«Hecha» finishes the note and closes', () => {
      const { fixture } = render({ cards: [card(1)], groups: [] });
      button(open(fixture, 1), 'Hecha').click();
      fixture.detectChanges();

      expect(sent).toEqual([['update', id(1), { done: true }]]);
      expect(fixture.nativeElement.querySelector('app-note-editor')).toBeNull();
    });

    it('a note is put in a list', () => {
      const { fixture } = render({ cards: [card(1)], groups: [] });
      const editor = open(fixture, 1);
      button(editor, 'Lista de la nota').click();
      fixture.detectChanges();
      button(document.querySelector('[role="listbox"]')!, 'Series').click();
      fixture.detectChanges();
      button(editor, 'Cerrar').click();

      expect(sent).toEqual([['update', id(1), { listId: 'L' }]]);
    });

    it('a new note is created when it closes, and a blank one is not', () => {
      const { fixture, el } = render({ cards: [], groups: [] });
      const create = () => {
        el.querySelector<HTMLElement>('app-add-button button')!.click();
        fixture.detectChanges();
        return el.querySelector<HTMLElement>('app-note-editor')!;
      };
      button(create(), 'Cerrar').click();
      fixture.detectChanges();
      expect(sent).toEqual([]);

      const editor = create();
      write(editor.querySelector('.title')!, 'Leche');
      button(editor, 'Cerrar').click();
      expect(sent).toEqual([['create', { text: 'Leche', x: 24, y: 24 }]]);
    });

    it.each([true, false])(
      'a new note that could not be saved opens again as it was (animated: %s)',
      (motion) => {
        vi.useFakeTimers();
        animated = motion;
        offline = true;
        const { fixture, el } = render({ cards: [], groups: [] });
        el.querySelector<HTMLElement>('app-add-button button')!.click();
        fixture.detectChanges();
        const editor = el.querySelector<HTMLElement>('app-note-editor')!;
        write(editor.querySelector('.title')!, 'Leche');
        button(editor, 'Lista de la nota').click();
        fixture.detectChanges();
        button(document.querySelector('[role="listbox"]')!, 'Series').click();
        fixture.detectChanges();
        button(editor, 'Cerrar').click();
        vi.advanceTimersByTime(1000);
        fixture.detectChanges();

        const again = el.querySelector<HTMLElement>('app-note-editor')!;
        expect(again).not.toBe(editor);
        expect(again.querySelector<HTMLTextAreaElement>('.title')!.value).toBe('Leche');
        expect(button(again, 'Lista de la nota').textContent).toContain('Series');

        offline = false;
        button(again, 'Cerrar').click();
        vi.advanceTimersByTime(1000);
        fixture.detectChanges();
        expect(sent.at(-1)).toEqual(['create', { text: 'Leche', x: 24, y: 24, listId: 'L' }]);
        expect(el.querySelector('app-note-editor')).toBeNull();
      },
    );
  });

  describe('groups', () => {
    const board: NoteBoard = { cards: [card(1), card(2, { groupId: group.id })], groups: [group] };

    function choose(fixture: ComponentFixture<NotesPage>, option: string): void {
      const el = fixture.nativeElement as HTMLElement;
      button(el, 'Opciones del grupo Reforma').click();
      fixture.detectChanges();
      button(document.querySelector('[role="menu"]')!, option).click();
      fixture.detectChanges();
    }

    it('at rest has its title and one button', () => {
      const { el } = render(board);
      const header = el.querySelector('app-note-group-header')!;
      expect(header.querySelectorAll('button').length).toBe(1);
      expect(header.querySelector('input')).toBeNull();
      expect(header.textContent?.trim()).toBe('Reforma');
    });

    it('«Renombrar»: Enter saves and Escape does not', () => {
      const { fixture, el } = render(board);
      const rename = (text: string, key: string) => {
        choose(fixture, 'Renombrar');
        const field = el.querySelector<HTMLInputElement>('app-note-group-header input')!;
        field.value = text;
        field.dispatchEvent(new Event('input'));
        field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        fixture.detectChanges();
        expect(el.querySelector('app-note-group-header input')).toBeNull();
      };
      rename('Otra', 'Escape');
      expect(sent).toEqual([]);
      rename('Cocina', 'Enter');
      expect(sent).toEqual([['updateGroup', group.id, { title: 'Cocina' }]]);
    });

    it('«Borrar grupo y notas» asks first', () => {
      const { fixture, el } = render(board);
      choose(fixture, 'Borrar grupo y notas');
      const question = el.querySelector<HTMLElement>('[role="alertdialog"]')!;
      expect(question.textContent).toContain('Se borrarán el grupo «Reforma» y su nota.');
      expect(sent).toEqual([]);

      button(question, 'Borrar').click();
      fixture.detectChanges();
      expect(sent).toEqual([['deleteGroup', group.id, true]]);
      expect(el.querySelector('[role="alertdialog"]')).toBeNull();
      expect(el.querySelectorAll('app-note-card').length).toBe(1);
    });
  });

  describe('dragging', () => {
    const board: NoteBoard = { cards: [card(1), card(2)], groups: [] };

    function drag(el: HTMLElement, n: number, dx: number, dy: number): void {
      pointer(el.querySelector(`[data-note-id="${id(n)}"]`)!, 'pointerdown', 50, 50);
      pointer(document, 'pointermove', 50 + dx, 50 + dy);
      pointer(document, 'pointerup', 50 + dx, 50 + dy);
    }

    it('locked, nothing moves and the notice offers to unlock', () => {
      const { fixture, el } = render(board);
      drag(el, 2, 200, 0);
      fixture.detectChanges();

      expect(sent).toEqual([]);
      expect(el.querySelector('app-toast')?.textContent).toContain('Disposición bloqueada');
    });

    it('left on another note, it stays beside it', () => {
      const { fixture, el } = render(board);
      button(el, 'Bloquear la disposición').click();
      fixture.detectChanges();
      drag(el, 2, 0, -190);

      const [, input] = sent[0] as [string, { moves: { id: string; y: number }[] }];
      expect(input.moves.map((move) => move.id)).toEqual([id(2)]);
      expect(input.moves[0]!.y).toBe(24 + 100 + NOTE_GAP);
    });
  });

  it('X finishes the selection and Ctrl+Z reopens it; not with the editor open', () => {
    const { fixture, el } = render({ cards: [card(1), card(2)], groups: [] });
    const press = (key: string, init: KeyboardEventInit = {}) =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));
    pointer(el.querySelector(`[data-note-id="${id(1)}"]`)!, 'pointerdown', 0, 0, {
      shiftKey: true,
    });
    press('x');
    press('z', { ctrlKey: true });
    expect(sent).toEqual([
      ['update', id(1), { done: true }],
      ['update', id(1), { done: false }],
    ]);

    open(fixture, 2);
    press('n');
    press('Delete');
    expect(sent).toHaveLength(2);
  });
});
