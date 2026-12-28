import { Component, input, output } from '@angular/core';
import type { NoteCard } from '@rayrecords/shared';
import { formatStamp, noteTitle } from './note-board.logic';

/** «Terminadas» panel: notes done more than 24 h ago, already off the canvas, with «Recuperar». */
@Component({
  selector: 'app-notes-finished',
  host: { id: 'notes-finished', role: 'region', 'aria-label': 'Notas terminadas' },
  styles: `
    @use '../../core/ui/surface';

    :host {
      @include surface.card;

      display: block;
      flex: none;
      margin-bottom: var(--gap);
    }

    strong {
      font-size: var(--text-lg);
      font-weight: 600;
    }

    .about,
    .when {
      color: var(--muted);
      font-size: var(--text-sm);
    }

    ul {
      margin: var(--space-2) 0 -12px;
      padding: 0;
      list-style: none;
    }

    li {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      min-height: var(--row-height);
    }

    li + li {
      border-top: 1px solid var(--line);
    }

    .what {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--muted);
      text-decoration: line-through;
    }
  `,
  template: `
    <strong>Terminadas ({{ cards().length }})</strong>
    <span class="about">
      · Las notas hechas se ocultan del lienzo a las 24 h; aquí puedes recuperarlas.
    </span>
    <ul>
      @for (card of cards(); track card.id) {
        <li>
          <span class="what">{{ title(card) }}</span>
          @if (card.doneAt) {
            <span class="when">{{ stamp(card.doneAt) }}</span>
          }
          <button type="button" class="btn sm" (click)="recovered.emit(card)">Recuperar</button>
        </li>
      } @empty {
        <li class="muted">Todavía no hay notas terminadas ocultas.</li>
      }
    </ul>
  `,
})
export class NotesFinished {
  readonly cards = input.required<readonly NoteCard[]>();
  readonly recovered = output<NoteCard>();

  protected readonly title = noteTitle;

  protected stamp(iso: string): string {
    return formatStamp(iso);
  }
}
