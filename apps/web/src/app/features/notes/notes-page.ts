import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  joinNoteText,
  splitNoteText,
  type NoteCard,
  type NoteGroup,
  type UpdateNoteCard,
} from '@rayrecords/shared';
import { PaletteService } from '../../core/palette/palette.service';
import { RefreshBus } from '../../core/refresh';
import { AddButton } from '../../core/ui/add-button';
import { CardModal } from '../../core/ui/card-modal';
import { FitViewport } from '../../core/ui/fit-viewport';
import { Icon } from '../../core/ui/icon';
import { PageHeader } from '../../core/ui/page-header';
import { Toast } from '../../core/ui/toast';
import { injectIsPhone } from '../../core/ui/viewport';
import { deleteGroupQuestion, formatNoteDate } from './note-board.logic';
import { NoteBoardStore } from './note-board.store';
import { NoteEditor, type NoteDraft } from './note-editor';
import { NotesCanvas, type NewNotePlace } from './notes-canvas';
import { NotesFinished } from './notes-finished';
import { NotesMobileList } from './notes-mobile-list';
import { readLayoutLocked, writeLayoutLocked } from './notes-prefs';
import { NotesSkeleton } from './notes-skeleton';

/** What is open in the editor: a note, or a new one with the place it was asked for. */
interface Editing {
  card: NoteCard | null;
  place?: NewNotePlace | undefined;
  /** What was written in a new note that could not be saved. */
  draft?: NoteDraft;
}

/**
 * Notes as cards on a canvas, loose or in groups; done ones disappear 24 h later. A press opens a
 * note in its editor, where it is written, finished, deleted or put in a list. On a narrow screen
 * the canvas is a list. This page holds what is around the canvas: header, editor and notices.
 */
@Component({
  selector: 'app-notes-page',
  imports: [
    AddButton,
    CardModal,
    Icon,
    NoteEditor,
    NotesCanvas,
    NotesFinished,
    NotesMobileList,
    NotesSkeleton,
    PageHeader,
    Toast,
  ],
  providers: [NoteBoardStore],
  hostDirectives: [FitViewport],
  host: { class: 'page' },
  styleUrl: './notes-page.scss',
  template: `
    <app-page-header title="Notas" [eyebrow]="today">
      <div class="actions">
        @if (!phone()) {
          <button
            type="button"
            class="btn icon"
            aria-label="Bloquear la disposición"
            [attr.aria-pressed]="locked()"
            [attr.title]="lockTitle()"
            (click)="setLocked(!locked())"
          >
            <app-icon [name]="locked() ? 'lock' : 'lock-open'" />
          </button>
          <button
            type="button"
            class="btn"
            aria-label="Ordenar notas"
            title="Ordenar: coloca las notas en una rejilla limpia (se puede deshacer)"
            (click)="canvas()?.arrange()"
          >
            <app-icon name="layout-grid" />
            Ordenar
          </button>
        }
        <button
          type="button"
          class="btn"
          aria-controls="notes-finished"
          aria-describedby="notes-finished-help"
          title="Las notas hechas se ocultan del lienzo a las 24 h; aquí puedes recuperarlas."
          [attr.aria-expanded]="showDone()"
          (click)="toggleDonePanel()"
        >
          Terminadas ({{ store.finished().length }})
        </button>
        <span id="notes-finished-help" class="sr-only">
          Las notas hechas se ocultan del lienzo a las 24 horas; en este panel se recuperan.
        </span>
      </div>
      @if (!phone()) {
        <app-add-button label="Nueva nota" (pressed)="newNote()" />
      }
    </app-page-header>

    @if (store.error(); as message) {
      <p class="alert" role="alert">
        <span>{{ message }}</span>
        <button type="button" class="btn sm" (click)="store.error.set('')">Cerrar</button>
      </p>
    }

    @if (showDone()) {
      <app-notes-finished [cards]="store.finished()" (recovered)="store.recover($event)" />
    }

    @if (phone()) {
      @if (store.loading()) {
        <app-notes-skeleton compact />
      } @else {
        <app-notes-mobile-list
          (opened)="editing.set({ card: $event })"
          (created)="newNote()"
          (dissolved)="store.dissolveGroup($event.id)"
          (groupRemoved)="removing.set($event)"
        />
      }
    } @else if (store.loading()) {
      <div class="canvas" aria-busy="true"><app-notes-skeleton /></div>
    } @else {
      <app-notes-canvas
        class="canvas"
        [locked]="locked()"
        [paused]="paused()"
        (opened)="editing.set({ card: $event })"
        (created)="newNote($event)"
        (refused)="lockNotice.set(true)"
        (groupRemoved)="removing.set($event)"
      />
    }

    <!-- An editor of its own for each note opened, never one handed over to the next. -->
    @for (open of [editing()]; track open) {
      @if (open) {
        <app-note-editor
          [card]="open.card"
          [start]="open.draft ?? null"
          [lists]="store.lists()"
          (saved)="save(open, $event)"
          (closed)="leaveEditor()"
          (removed)="leaveEditor(); store.removeCards([open.card!.id])"
        />
      }
    }

    @if (removing(); as group) {
      <app-card-modal
        #confirm
        class="confirm"
        label="Borrar grupo"
        role="alertdialog"
        (closed)="removing.set(null)"
      >
        <div class="confirm-body">
          <h2>Borrar grupo</h2>
          <p>{{ question(group) }}</p>
          <div class="confirm-actions">
            <button type="button" class="btn" data-autofocus (click)="confirm.close()">
              Cancelar
            </button>
            <button
              type="button"
              class="btn danger"
              (click)="store.removeGroup(group); confirm.close()"
            >
              Borrar
            </button>
          </div>
        </div>
      </app-card-modal>
    }

    <app-toast
      [notice]="lockNotice() || store.undoNotice()"
      [icon]="lockNotice() ? 'lock' : 'check'"
      (closed)="lockNotice.set(false); store.undoNotice.set(null)"
    >
      @if (lockNotice()) {
        <span>Disposición bloqueada · Desbloquea para mover</span>
        <button type="button" class="toast-action" (click)="setLocked(false)">Desbloquear</button>
      } @else {
        <span>{{ store.undoNotice() }}</span>
        <button type="button" class="toast-action" (click)="store.undo()">Deshacer</button>
      }
    </app-toast>
  `,
})
export class NotesPage {
  protected readonly store = inject(NoteBoardStore);
  private readonly bus = inject(RefreshBus);
  private readonly palette = inject(PaletteService);
  protected readonly canvas = viewChild(NotesCanvas);

  protected readonly today = formatNoteDate(new Date());
  protected readonly phone = injectIsPhone();

  protected readonly editing = signal<Editing | null>(null);
  /** New notes the server did not take while the editor was in use: they open again when it closes. */
  private readonly unsaved: Editing[] = [];
  /** The group whose deletion is being confirmed. */
  protected readonly removing = signal<NoteGroup | null>(null);
  protected readonly showDone = signal(false);
  /** Notes and groups cannot be moved or resized. Locked by default. */
  protected readonly locked = signal(readLayoutLocked());
  protected readonly lockNotice = signal(false);

  protected readonly paused = computed(
    () => this.editing() !== null || this.removing() !== null || this.palette.isOpen(),
  );
  protected readonly lockTitle = computed(() =>
    this.locked()
      ? 'Disposición bloqueada: no se pueden mover las notas. Pulsa para desbloquear'
      : 'Disposición desbloqueada: pulsa para bloquearla y evitar mover notas sin querer',
  );

  constructor() {
    this.store.loadLists();
    // An external change (quick capture) reloads the notes.
    effect(() => {
      this.bus.version();
      untracked(() => {
        this.store.load();
        this.store.loadDoneOld();
      });
    });

    // "New note" from the palette (Ctrl+K) creates an empty note and navigates here with its id.
    effect(() => {
      const id = this.palette.newNoteId();
      const card = id !== null && this.store.cards().find((one) => one.id === id);
      if (!card) return;
      untracked(() => {
        this.editing.set({ card });
        this.palette.newNoteId.set(null);
      });
    });

    // Notes done more than 24 h ago hide on their own even if the screen stays open.
    const clock = setInterval(() => this.store.tick(), 30_000);

    inject(DestroyRef).onDestroy(() => clearInterval(clock));
  }

  protected setLocked(value: boolean): void {
    this.locked.set(value);
    writeLayoutLocked(value);
    this.lockNotice.set(false);
  }

  protected toggleDonePanel(): void {
    this.showDone.update((open) => !open);
    if (this.showDone() && this.store.doneOld() === null) this.store.loadDoneOld();
  }

  /** Opens the editor on a new note; with no canvas (a phone) the server finds it a place. */
  protected newNote(place: NewNotePlace | undefined = this.canvas()?.freeSpot()): void {
    if (this.editing() === null) this.editing.set({ card: null, place });
  }

  protected question(group: NoteGroup): string {
    return deleteGroupQuestion(group.title, this.store.cardsIn(group.id));
  }

  protected leaveEditor(): void {
    this.editing.set(this.unsaved.shift() ?? null);
  }

  /** Saves what the editor was left with: only what changed, and nothing for a blank new note. */
  protected save({ card, place }: Editing, draft: NoteDraft): void {
    const { text, done, listId } = draft;
    if (!card) {
      if (!text) return;
      this.store.createCard({ text, ...place, ...(listId && { listId }) }).subscribe({
        error: (error: unknown) => {
          this.store.createFailed(error);
          const again: Editing = { card, place, draft };
          if (this.editing()) this.unsaved.push(again);
          else this.editing.set(again);
        },
      });
      return;
    }
    if (!text && !card.text) {
      this.store.removeCards([card.id], { undoable: false });
      return;
    }
    // As the editor would leave it untouched: a blank line after the title is no change.
    const { title, body } = splitNoteText(card.text);
    const patch: UpdateNoteCard = {
      // An emptied note keeps its text, as the entries of a list do.
      ...(text && text !== joinNoteText(title, body) && { text }),
      ...(listId !== (card.listId ?? null) && { listId }),
      ...(done !== (card.doneAt !== null) && { done }),
    };
    if (Object.keys(patch).length > 0) this.store.edit(card, patch);
  }
}
