import { Component, computed, input, output, signal } from '@angular/core';
import { selectionLabel } from './note-board.logic';
import { readHintsOpen, writeHintsOpen } from './notes-prefs';

/** The shortcuts, by how much they are worth: the last ones are the first to go when space runs out. */
const HINTS: readonly { keys: string; text: string; moves?: boolean }[] = [
  { keys: 'Mayús+clic', text: 'elige varias' },
  { keys: 'Ctrl G', text: 'agrupa' },
  { keys: 'X', text: 'hecha' },
  { keys: 'Supr', text: 'borra' },
  { keys: 'Ctrl Z', text: 'deshace' },
  { keys: 'Mayús+flechas', text: 'mueve', moves: true },
];

/**
 * Bar under the canvas. With notes chosen it holds what can be done with them; otherwise, the
 * shortcuts on one line (only the whole ones that fit) and the button that hides or shows them,
 * which is remembered.
 */
@Component({
  selector: 'app-notes-hints',
  host: { role: 'note' },
  styles: `
    /* A pill under the canvas, never over it: the notes always keep their distance. */
    :host {
      display: flex;
      flex: none;
      align-items: center;
      gap: var(--space-2);
      min-height: var(--control-height);
      margin: 0 var(--space-2) var(--space-2);
      padding: 0 6px 0 20px;
      border-radius: var(--radius-pill);
      background: var(--canvas-bar);
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .label {
      flex: 1;
      color: var(--text);
      font-weight: 500;
    }

    /* One line tall: a shortcut that does not fit wraps under it, out of sight. */
    .list {
      display: flex;
      flex: 1;
      flex-wrap: wrap;
      gap: 0 20px;
      height: 24px;
      min-width: 0;
      overflow: hidden;
      line-height: 24px;
      white-space: nowrap;
    }

    .kbd {
      margin-right: var(--space-1);
    }

    .btn {
      --control-height-sm: 32px;

      font-size: var(--text-sm);
    }

    .toggle {
      margin-left: auto;
    }

    @media (hover: none) {
      .btn {
        --control-height-sm: var(--touch-target);
      }
    }
  `,
  template: `
    @if (selectedCount() > 0) {
      <span class="label" role="status">{{ label() }}</span>
      <button type="button" class="btn sm" (click)="grouped.emit()">Agrupar</button>
      <button type="button" class="btn sm" (click)="toggled.emit()">
        {{ allDone() ? 'Reabrir' : selectedCount() === 1 ? 'Hecha' : 'Hechas' }}
      </button>
      <button type="button" class="btn sm danger" (click)="removed.emit()">Borrar</button>
    } @else {
      @if (open()) {
        <div class="list">
          @for (hint of hints(); track hint.keys) {
            <span
              ><span class="kbd">{{ hint.keys }}</span> {{ hint.text }}</span
            >
          }
        </div>
      }
      <button
        type="button"
        class="btn ghost sm toggle"
        [attr.aria-expanded]="open()"
        [attr.title]="open() ? 'Ocultar los atajos' : 'Mostrar los atajos'"
        (click)="setOpen(!open())"
      >
        {{ open() ? 'Ocultar' : 'Atajos' }}
      </button>
    }
  `,
})
export class NotesHints {
  readonly selectedCount = input(0);
  readonly allDone = input(false);
  /** With the layout locked, moving is not offered. */
  readonly locked = input(false);

  readonly grouped = output<void>();
  readonly toggled = output<void>();
  readonly removed = output<void>();

  protected readonly label = computed(() => selectionLabel(this.selectedCount()));
  protected readonly hints = computed(() => HINTS.filter((hint) => !hint.moves || !this.locked()));
  protected readonly open = signal(readHintsOpen());

  protected setOpen(value: boolean): void {
    this.open.set(value);
    writeHintsOpen(value);
  }
}
