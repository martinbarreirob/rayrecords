import { Component, computed, inject, input } from '@angular/core';
import { splitNoteText, type NoteCard } from '@rayrecords/shared';
import { Icon } from '../../core/ui/icon';
import { tileIcon } from '../lists/tile-logic';
import { doneCaption } from './note-board.logic';
import { NoteBoardStore } from './note-board.store';

/** What a note shows, on the canvas and on a phone: title, a few lines of its description and its list. */
@Component({
  selector: 'app-note-body',
  imports: [Icon],
  host: { '[class.done]': '!!card().doneAt' },
  styles: `
    :host {
      display: grid;
      gap: var(--space-1);
      font-size: var(--text-md);
      line-height: 24px;
    }

    .title,
    .rest {
      overflow-wrap: anywhere;
    }

    .rest,
    .list,
    .caption {
      color: var(--muted);
      font-size: 14px;
      line-height: 20px;
    }

    .rest {
      display: -webkit-box;
      overflow: hidden;
      white-space: pre-line;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
    }

    .list {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    .list span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .placeholder {
      color: var(--muted);
    }

    :host(.done) .title {
      color: var(--muted);
      text-decoration: line-through;
    }
  `,
  template: `
    <span class="title" [class.placeholder]="!parts().title">{{
      parts().title || 'Nota vacía'
    }}</span>
    @if (parts().body) {
      <span class="rest">{{ parts().body }}</span>
    }
    @if (list(); as list) {
      <span class="list"
        ><app-icon [name]="icon(list)" /><span>{{ list.name }}</span></span
      >
    }
    @if (caption()) {
      <span class="caption">{{ caption() }}</span>
    }
  `,
})
export class NoteBody {
  private readonly store = inject(NoteBoardStore);
  readonly card = input.required<NoteCard>();

  protected readonly icon = tileIcon;
  protected readonly parts = computed(() => splitNoteText(this.card().text));
  protected readonly list = computed(() => this.store.listOf(this.card()));
  protected readonly caption = computed(() => {
    const { doneAt } = this.card();
    return doneAt ? doneCaption(doneAt, this.store.now()) : '';
  });
}
