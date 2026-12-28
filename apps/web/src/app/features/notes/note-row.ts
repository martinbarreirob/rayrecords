import { Component, booleanAttribute, input } from '@angular/core';
import type { NoteCard } from '@rayrecords/shared';
import { NoteBody } from './note-body';

/** Note in the list of a phone: a button that opens it, in a card of its own or in that of its group. */
@Component({
  selector: 'button[app-note-row]',
  imports: [NoteBody],
  host: { type: 'button', '[class.grouped]': 'grouped()' },
  styles: `
    @use '../../core/ui/surface';

    :host {
      @include surface.card($pad: 14px var(--space-4));

      display: block;
      width: 100%;
      min-height: var(--touch-target);
      margin-bottom: var(--space-2);
      border-radius: var(--radius-lg);
      color: var(--text);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }

    :host(.grouped) {
      margin: 0;
      border-top: 1px solid var(--line);
      border-radius: 0;
      background: none;
    }

    :host(:focus-visible) {
      border-radius: var(--radius-lg);
      outline: 2px solid var(--accent-text);
      outline-offset: -2px;
    }
  `,
  template: `<app-note-body [card]="card()" />`,
})
export class NoteRow {
  readonly card = input.required<NoteCard>();
  readonly grouped = input(false, { transform: booleanAttribute });
}
