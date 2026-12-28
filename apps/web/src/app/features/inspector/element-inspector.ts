import {
  Component,
  ElementRef,
  Injector,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ITEM_TEXT_MAX, ITEM_TITLE_MAX, type Item } from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { InspectorService } from '../../core/inspector/inspector.service';
import { RefreshBus } from '../../core/refresh';
import { readStored, writeStored } from '../../core/storage';
import { COPY_FAILED, copyText } from '../../core/text-export';
import { Dropdown } from '../../core/ui/dropdown';
import { Icon } from '../../core/ui/icon';
import { createRequest, defaultColumn, draftCard } from '../lists/board-logic';
import { ListsStore } from '../lists/lists.store';
import {
  appendToTask,
  describeElement,
  selectorOf,
  suggestedTitle,
  summaryRows,
  summaryToText,
  type ElementSummary,
} from './inspect-logic';

/** The list the last task went to, remembered in this browser. */
const LIST_KEY = 'rr.inspector.list';
const NEW_TASK = 'Nueva tarea';

/** The box drawn over the element under the pointer. */
interface Outline {
  top: number;
  left: number;
  width: number;
  height: number;
  name: string;
}

/** One of the choices of where the element goes: the list, or the task in it. */
interface Choice {
  label: string;
  selected: string;
  options: { id: string; name: string; create?: boolean }[];
  pick: (id: string) => void;
}

/**
 * Development tool for admins: an entry of the user menu that lets you pick any element of the app (as
 * a browser's inspector does), with a floating button to stop meanwhile. The pick opens a
 * dialog with a summary of the element, the size of the window it was seen in
 * and a note; from there it is copied as text, turned into a new task or added to an existing one.
 * The selection can be changed from the dialog: it steps aside, another element is picked and what
 * was written stays.
 *
 * While picking, the page does not react: the pointer and the click are taken before they reach it.
 * The dialog is its own markup, not a PrimeNG one: PrimeNG is set up by the routes that use it and
 * this lives in the shell, over any of them.
 * The shell only loads this for users with the `admin` role.
 */
@Component({
  selector: 'app-element-inspector',
  imports: [Dropdown, Icon, RouterLink],
  styles: `
    @use '../../core/ui/breakpoints' as bp;
    @use '../../core/ui/modal';

    /* Bottom left, past the side bar: the right corner is where the side panels keep their buttons. */
    .fab {
      position: fixed;
      left: max(var(--rail-width), var(--page-gutter));
      bottom: calc(var(--space-4) + env(safe-area-inset-bottom, 0px));
      z-index: var(--z-inspector-top);
    }

    .outline {
      position: fixed;
      z-index: var(--z-inspector-top);
      box-sizing: border-box;
      border: 2px solid var(--accent);
      border-radius: var(--radius-sm);
      background: color-mix(in srgb, var(--accent) 12%, transparent);
      pointer-events: none;
    }

    .outline-name {
      position: absolute;
      bottom: 100%;
      left: -2px;
      max-width: 60vw;
      padding: 1px var(--space-2);
      border-radius: var(--radius-pill);
      background: var(--accent);
      color: var(--on-accent);
      font-size: var(--text-xs);
    }

    .backdrop {
      @include modal.backdrop(var(--z-inspector));
      align-items: center;
      padding: var(--space-4);
    }

    .panel {
      @include modal.panel(580px);
      gap: var(--space-4);
      /* The small viewport: what is left with the bars of a phone's browser on screen. */
      max-height: calc(100svh - 2 * var(--space-4));
      padding: var(--space-5);
      overflow: auto;
    }

    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);

      h2 {
        font-size: var(--text-xl);
        font-weight: 700;
      }
    }

    .summary {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: 6px var(--space-4);
      margin: 0;
    }

    dt {
      color: var(--muted);
    }

    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }

    .target {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-3);
    }

    .wide {
      grid-column: 1 / -1;
    }

    /* The menus are moved to the end of the page: they keep these styles, not the dialog's width. */
    .options {
      max-width: min(420px, calc(100vw - 2 * var(--space-4)));
    }

    .reselect {
      margin-right: auto;
    }

    @include bp.below(tablet) {
      /* At the top: the keyboard of a phone takes the lower half of the window. */
      .backdrop {
        align-items: flex-start;
      }

      .target {
        grid-template-columns: minmax(0, 1fr);
      }

      /* Each on its own row rather than squeezed: the three do not fit side by side. */
      .dialog-foot .btn {
        flex: 1 1 100%;
      }
    }
  `,
  template: `
    @if (picking() && !dialog()) {
      <button
        type="button"
        class="btn primary icon sm fab"
        aria-label="Dejar de seleccionar"
        title="Dejar de seleccionar (Esc)"
        (click)="picking.set(false)"
      >
        <app-icon name="x" />
      </button>
    }

    @if (outline(); as box) {
      <div
        class="outline"
        aria-hidden="true"
        [style.top.px]="box.top"
        [style.left.px]="box.left"
        [style.width.px]="box.width"
        [style.height.px]="box.height"
      >
        <span class="outline-name truncate">{{ box.name }}</span>
      </div>
    }

    @if (dialog()) {
      <div class="backdrop" (mousedown)="backdropPressed($event)" (keydown.escape)="escape($event)">
        <div class="panel" role="dialog" aria-modal="true" aria-labelledby="inspector-title">
          <header class="head">
            <h2 id="inspector-title">Elemento seleccionado</h2>
            <button type="button" class="btn icon sm" aria-label="Cerrar" (click)="close()">
              <app-icon name="x" />
            </button>
          </header>

          <dl class="summary">
            @for (row of rows(); track row.label) {
              <dt>{{ row.label }}</dt>
              <dd>{{ row.value }}</dd>
            }
          </dl>

          <label class="field">
            <span>Nota</span>
            <textarea
              #noteInput
              class="textarea"
              rows="3"
              [maxLength]="textMax"
              placeholder="Qué habría que cambiar o mejorar"
              [value]="note()"
              (input)="note.set(noteInput.value)"
            ></textarea>
          </label>

          @if (list()) {
            <div class="target">
              @for (choice of choices(); track choice.label) {
                <div class="field">
                  <span>{{ choice.label }}</span>
                  <app-dropdown block [label]="choice.label + ': ' + nameOf(choice)">
                    <span trigger class="truncate">{{ nameOf(choice) }}</span>
                    <div
                      panel
                      class="dd-menu options"
                      role="listbox"
                      [attr.aria-label]="choice.label"
                    >
                      @for (option of choice.options; track option.id) {
                        <button
                          type="button"
                          data-pick
                          role="option"
                          class="dd-opt"
                          [attr.aria-selected]="option.id === choice.selected"
                          (click)="choice.pick(option.id)"
                        >
                          @if (option.create) {
                            <app-icon name="plus" />
                          }
                          <span class="truncate">{{ option.name }}</span>
                        </button>
                      }
                    </div>
                  </app-dropdown>
                </div>
              }
              @if (!task()) {
                <label class="field wide">
                  <span>Título de la tarea</span>
                  <input
                    #titleInput
                    class="input"
                    type="text"
                    autocomplete="off"
                    [maxLength]="titleMax"
                    [value]="title()"
                    (input)="title.set(titleInput.value)"
                  />
                </label>
              }
            </div>
          }

          @if (status(); as result) {
            <p class="alert" [class.success]="result.ok" role="status">
              {{ result.message }}
              @if (result.slug) {
                <a [routerLink]="['/listas', result.slug]" (click)="close()">Abrir la lista</a>
              }
            </p>
          }

          <footer class="dialog-foot">
            <button type="button" class="btn ghost reselect" (click)="picking.set(true)">
              <app-icon name="pointer" /> Cambiar selección
            </button>
            <button type="button" class="btn" (click)="copy()">
              <app-icon name="copy" /> Copiar como texto
            </button>
            @if (list()) {
              <button
                type="button"
                class="btn primary"
                [disabled]="busy() || saved()"
                (click)="save()"
              >
                <app-icon [name]="task() ? 'plus' : 'check'" />
                {{ task() ? 'Añadir a la tarea' : 'Crear tarea' }}
              </button>
            }
          </footer>
        </div>
      </div>
    }
  `,
})
export class ElementInspector {
  private readonly api = inject(ApiClient);
  private readonly bus = inject(RefreshBus);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  /** Asked for on the first pick: the lists are not loaded just because an admin is signed in. */
  private readonly store = signal<ListsStore | null>(null);
  protected readonly lists = computed(() => this.store()?.lists() ?? []);
  protected readonly titleMax = ITEM_TITLE_MAX;
  protected readonly textMax = ITEM_TEXT_MAX;

  protected readonly picking = inject(InspectorService).picking;
  protected readonly outline = signal<Outline | null>(null);
  protected readonly picked = signal<ElementSummary | null>(null);
  /** The dialog steps aside while the selection is being changed, and comes back with it. */
  protected readonly dialog = computed(() => (this.picking() ? null : this.picked()));
  protected readonly rows = computed(() => {
    const summary = this.picked();
    return summary ? summaryRows(summary) : [];
  });

  protected readonly note = signal('');
  protected readonly title = signal('');
  private readonly listId = signal(readStored(LIST_KEY) ?? '');
  /** Where the task goes: the list used last time, else the first board, else the first list. */
  protected readonly list = computed(() => {
    const lists = this.lists();
    return (
      lists.find((list) => list.id === this.listId()) ??
      lists.find((list) => list.board) ??
      lists[0]
    );
  });
  /** By id: the lists are reloaded after each save, and that must not reset the choice. */
  private readonly targetId = computed(() => this.list()?.id);
  /** There is a pick: changing it for another one does not ask for the tasks again. */
  private readonly open = computed(() => !!this.picked());
  /** The items of that list: the tasks the element can be added to. */
  protected readonly tasks = signal<Item[]>([]);
  /** The task to add to; empty for a new one, as it is again whenever the list changes. */
  protected readonly taskId = linkedSignal({ source: this.targetId, computation: () => '' });
  protected readonly task = computed(() => this.tasks().find((item) => item.id === this.taskId()));
  protected readonly choices = computed<Choice[]>(() => [
    {
      label: 'Lista',
      selected: this.targetId() ?? '',
      options: this.lists().map(({ id, name }) => ({ id, name })),
      pick: (id) => this.chooseList(id),
    },
    {
      label: 'Tarea',
      selected: this.task()?.id ?? '',
      options: [
        { id: '', name: NEW_TASK, create: true },
        ...this.tasks().map(({ id, title }) => ({ id, name: title })),
      ],
      pick: (id) => this.taskId.set(id),
    },
  ]);
  protected readonly busy = signal(false);
  /** This pick is already in a task: saving it again would write it twice. */
  protected readonly saved = signal(false);
  private readonly noteField = viewChild<ElementRef<HTMLTextAreaElement>>('noteInput');
  protected readonly status = signal<{ ok: boolean; message: string; slug?: string } | null>(null);

  constructor() {
    // The page is listened to (before anything on it) only while picking.
    effect((onCleanup) => {
      if (!this.picking()) return;
      const own = (event: Event) => this.host.nativeElement.contains(event.target as Node);
      const swallow = (event: Event) => {
        if (own(event)) return;
        event.preventDefault();
        event.stopPropagation();
      };
      let hovered: EventTarget | null = null;
      const hover = (event: Event) => {
        const target = event.target;
        // Most moves stay on the same element: nothing to measure or draw again.
        if (target === hovered) return;
        hovered = target;
        if (!(target instanceof Element) || own(event)) return this.outline.set(null);
        const { top, left, width, height } = target.getBoundingClientRect();
        this.outline.set({ top, left, width, height, name: selectorOf(target) });
      };
      const click = (event: Event) => {
        swallow(event);
        if (event.target instanceof Element && !own(event)) this.pick(event.target);
      };
      // Escape stops picking; Enter and Space must not press whatever the page has focused.
      const key = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          this.picking.set(false);
        } else if (event.key === 'Enter' || event.key === ' ') {
          swallow(event);
        }
      };
      // The outline was measured before the scroll: it is drawn again on the next move.
      const scrolled = () => {
        hovered = null;
        this.outline.set(null);
      };
      const pressed = ['pointerdown', 'pointerup', 'mousedown', 'mouseup'] as const;
      const options = { capture: true };
      for (const type of pressed) document.addEventListener(type, swallow, options);
      document.addEventListener('pointermove', hover, options);
      document.addEventListener('click', click, options);
      document.addEventListener('keydown', key, options);
      document.addEventListener('scroll', scrolled, options);
      onCleanup(() => {
        for (const type of pressed) document.removeEventListener(type, swallow, options);
        document.removeEventListener('pointermove', hover, options);
        document.removeEventListener('click', click, options);
        document.removeEventListener('keydown', key, options);
        document.removeEventListener('scroll', scrolled, options);
        this.outline.set(null);
      });
    });

    // The tasks of the target list, asked for while there is a pick. An answer for a list that is
    // no longer the target is dropped; without the tasks (the API failed) the element can still
    // go to a new one.
    effect((onCleanup) => {
      const id = this.targetId();
      if (!this.open() || !id) return;
      this.tasks.set([]);
      const request = this.api.items(id).subscribe({
        next: (items) => this.tasks.set(items),
        error: () => this.tasks.set([]),
      });
      onCleanup(() => request.unsubscribe());
    });

    // The dialog takes the focus: the keys no longer reach whatever had it on the page. Not on a
    // touch screen, where the focus would bring the keyboard up over half of the dialog.
    effect(() => {
      const field = this.noteField()?.nativeElement;
      const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
      if (field && !touch) field.focus();
    });
  }

  protected nameOf(choice: Choice): string {
    return choice.options.find((option) => option.id === choice.selected)?.name ?? '';
  }

  private pick(element: Element): void {
    const summary = describeElement(element, this.router.url, {
      width: window.innerWidth,
      height: window.innerHeight,
    });
    const previous = this.picked();
    this.store.update((store) => store ?? this.injector.get(ListsStore));
    this.picking.set(false);
    // A changed selection keeps the note, the target and a title that was written by hand; a
    // new one starts clean, for a new task.
    if (!previous) {
      this.note.set('');
      this.taskId.set('');
    }
    if (!previous || this.title() === suggestedTitle(previous)) {
      this.title.set(suggestedTitle(summary));
    }
    this.status.set(null);
    this.saved.set(false);
    this.picked.set(summary);
  }

  protected close(): void {
    this.picked.set(null);
  }

  /** Escape closes the dialog and nothing under it (a side panel listens for it too). */
  protected escape(event: Event): void {
    event.stopPropagation();
    this.close();
  }

  /** A press on the dimmed page (not on the dialog) closes it. */
  protected backdropPressed(event: Event): void {
    if (event.target === event.currentTarget) this.close();
  }

  protected chooseList(id: string): void {
    this.listId.set(id);
    writeStored(LIST_KEY, id);
  }

  protected copy(): void {
    const summary = this.picked();
    if (!summary) return;
    void copyText(summaryToText(summary, this.note())).then((ok) =>
      this.status.set({
        ok,
        message: ok ? 'Copiado al portapapeles.' : COPY_FAILED,
      }),
    );
  }

  /** Creates the task, or adds the element to the notes of the chosen one. */
  protected save(): void {
    const summary = this.picked();
    const list = this.list();
    if (!summary || !list || this.busy() || this.saved()) return;
    const text = summaryToText(summary, this.note());
    const task = this.task();
    const title = this.title().trim();
    const notes = task ? appendToTask(task.text, text) : text;
    if (!task && !title) return this.fail('Escribe un título para la tarea.');
    if (notes.length > ITEM_TEXT_MAX) return this.fail('La tarea no admite más texto.');

    const column = defaultColumn(list.board?.columns ?? []);
    const request = task
      ? this.api.updateItem(task.id, { text: notes })
      : this.api.createItem(createRequest(draftCard(list.id, column), title, notes));
    this.busy.set(true);
    request.subscribe({
      next: (saved) => {
        this.busy.set(false);
        this.saved.set(true);
        // The next pick may go to the same task: it must be added to what was just written.
        this.tasks.update((tasks) =>
          task ? tasks.map((item) => (item.id === saved.id ? saved : item)) : [...tasks, saved],
        );
        this.status.set({
          ok: true,
          message: task ? `Añadido a «${saved.title}».` : `Tarea «${saved.title}» creada.`,
          slug: list.slug,
        });
        this.bus.changed();
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.fail(apiErrorMessage(error));
      },
    });
  }

  private fail(message: string): void {
    this.status.set({ ok: false, message });
  }
}
