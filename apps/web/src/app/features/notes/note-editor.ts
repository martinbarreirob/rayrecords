import { Component, computed, input, linkedSignal, output, viewChild } from '@angular/core';
import { joinNoteText, splitNoteText, type List, type NoteCard } from '@rayrecords/shared';
import { CardModal } from '../../core/ui/card-modal';
import { Dropdown } from '../../core/ui/dropdown';
import { Icon } from '../../core/ui/icon';
import { MarkdownEditor } from '../../core/ui/markdown-editor';
import { injectIsPhone } from '../../core/ui/viewport';
import { tileIcon } from '../lists/tile-logic';

/** What the editor was left with. */
export interface NoteDraft {
  text: string;
  done: boolean;
  listId: string | null;
}

/**
 * A note opened to be written: its title, the list it belongs to, whether it is done and its
 * description, in the same frame as a card of a board. Everything is saved at once when it closes
 * (`saved`), so a new note closed with nothing written leaves nothing behind.
 */
@Component({
  selector: 'app-note-editor',
  imports: [CardModal, Dropdown, Icon, MarkdownEditor],
  styles: `
    @use '../../core/ui/title-field' as *;
    @use '../../core/ui/breakpoints' as bp;

    app-card-modal {
      --modal-height: 560px;
    }

    .content {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      height: 100%;
      padding: 28px 28px var(--space-4);
    }

    .head,
    .props {
      display: flex;
      flex: none;
      align-items: flex-start;
      gap: var(--space-2);
    }

    .title {
      @include title-field;

      margin-right: var(--space-2);
    }

    .props {
      align-items: center;
      justify-content: space-between;
      padding-bottom: var(--space-3);
      border-bottom: 1px solid var(--line);
    }

    /* Its text starts where the title does. */
    .props app-dropdown {
      min-width: 0;
      margin-left: calc(-1 * var(--space-4));
    }

    .choice {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      font-weight: 500;
    }

    .choice.none {
      color: var(--muted);
    }

    .description {
      --editor-bleed: 28px;

      flex: 1 1 auto;
      min-height: 0;
    }

    @include bp.below(tablet) {
      .content {
        height: auto;
        padding: 0;
      }

      .title {
        min-height: var(--touch-target);
      }

      .description {
        min-height: 220px;
      }
    }
  `,
  template: `
    <app-card-modal
      [label]="name()"
      [heading]="phone() ? name() : ''"
      [guarded]="false"
      (closing)="saved.emit(draft())"
      (closed)="closed.emit()"
    >
      <div class="content">
        <div class="head">
          <textarea
            class="title"
            rows="1"
            autocomplete="off"
            aria-label="Título"
            placeholder="Título de la nota"
            [attr.data-autofocus]="blank() ? '' : null"
            [value]="title()"
            (input)="typeTitle($event)"
            (keydown.enter)="description.focus(); $event.preventDefault()"
          ></textarea>
          @if (!blank()) {
            <app-dropdown align="end" buttonClass="btn ghost icon sm" label="Opciones de la nota">
              <app-icon trigger name="dots" />
              <div panel class="dd-menu" role="menu" aria-label="Opciones de la nota">
                <button
                  type="button"
                  data-pick
                  role="menuitem"
                  class="dd-opt danger"
                  (click)="removed.emit()"
                >
                  Borrar <app-icon name="trash" />
                </button>
              </div>
            </app-dropdown>
          }
          @if (!phone()) {
            <button
              type="button"
              class="btn ghost icon sm"
              aria-label="Cerrar"
              title="Cerrar (Esc)"
              (click)="modal().close()"
            >
              <app-icon name="x" />
            </button>
          }
        </div>

        @if (lists().length > 0 || !blank()) {
          <div class="props">
            @if (lists().length > 0) {
              <app-dropdown label="Lista de la nota">
                <span trigger class="choice" [class.none]="!list()">
                  <app-icon [name]="list() ? icon(list()!) : 'list'" />
                  {{ list()?.name ?? 'Sin lista' }}
                </span>
                <div panel class="dd-menu" role="listbox" aria-label="Lista">
                  <button
                    type="button"
                    data-pick
                    role="option"
                    class="dd-opt"
                    [attr.aria-selected]="!list()"
                    (click)="listId.set(null)"
                  >
                    Sin lista
                  </button>
                  @for (option of lists(); track option.id) {
                    <button
                      type="button"
                      data-pick
                      role="option"
                      class="dd-opt"
                      [attr.aria-selected]="option.id === listId()"
                      (click)="listId.set(option.id)"
                    >
                      <app-icon [name]="icon(option)" />{{ option.name }}
                    </button>
                  }
                </div>
              </app-dropdown>
            }
            @if (!blank()) {
              <button type="button" class="btn sm" (click)="toggleDone()">
                <app-icon [name]="done() ? 'arrow-back-up' : 'check'" />
                {{ done() ? 'Reabrir' : 'Hecha' }}
              </button>
            }
          </div>
        }

        <app-markdown-editor
          #description
          class="description"
          label="Descripción"
          placeholder="Añade una descripción si hace falta…"
          [scrolls]="!phone()"
          [value]="body()"
          (valueChange)="body.set($event)"
        />
      </div>
    </app-card-modal>
  `,
})
export class NoteEditor {
  /** The note as it was when it was opened; `null` for a new one. */
  readonly card = input<NoteCard | null>(null);
  readonly lists = input<readonly List[]>([]);
  /** What a new note starts with (one that could not be saved, open again). */
  readonly start = input<NoteDraft | null>(null);

  /** It starts to close: this is what has to be saved. */
  readonly saved = output<NoteDraft>();
  readonly closed = output<void>();
  readonly removed = output<void>();

  protected readonly phone = injectIsPhone();
  protected readonly modal = viewChild.required(CardModal);
  protected readonly icon = tileIcon;
  protected readonly name = computed(() => (this.card() ? 'Editar nota' : 'Nueva nota'));

  private readonly parts = computed(() =>
    splitNoteText(this.card()?.text ?? this.start()?.text ?? ''),
  );
  protected readonly title = linkedSignal(() => this.parts().title);
  protected readonly body = linkedSignal(() => this.parts().body);
  protected readonly done = linkedSignal(() => !!this.card()?.doneAt);
  protected readonly listId = linkedSignal(() => (this.card() ?? this.start())?.listId ?? null);

  protected readonly list = computed(() => this.lists().find((list) => list.id === this.listId()));
  /** Nothing saved yet: there is nothing to finish or delete. */
  protected readonly blank = computed(() => !this.card()?.text);
  protected readonly draft = computed<NoteDraft>(() => ({
    text: joinNoteText(this.title(), this.body()),
    done: this.done(),
    listId: this.listId(),
  }));

  /** The title is one line that wraps: a line break pasted into it becomes a space. */
  protected typeTitle(event: Event): void {
    const field = event.target as HTMLTextAreaElement;
    if (/[\r\n]/.test(field.value)) field.value = field.value.replace(/\s*[\r\n]+\s*/g, ' ');
    this.title.set(field.value);
  }

  /** Finishing a note is the last thing done with it: it closes too. */
  protected toggleDone(): void {
    this.done.update((done) => !done);
    this.modal().close();
  }
}
