import { Component, booleanAttribute, computed, input } from '@angular/core';
import type { NoteCard, Point } from '@rayrecords/shared';
import { noteTitle } from './note-board.logic';
import { NoteBody } from './note-body';

/**
 * Note on the canvas. Loose, it is placed at `at`; in a group (no `at`) it takes the width and the
 * place the stack gives it. The canvas decides what a press on it means and moves it while dragged.
 */
@Component({
  selector: 'app-note-card',
  imports: [NoteBody],
  host: {
    tabindex: '0',
    role: 'button',
    'aria-haspopup': 'dialog',
    '[attr.aria-label]': 'label()',
    '[attr.data-note-id]': 'card().id',
    '[class.selected]': 'selected()',
    '[class.held]': 'held()',
    '[class.stacked]': '!at()',
    '[style.left.px]': 'at()?.x',
    '[style.top.px]': 'at()?.y',
    '[style.width.px]': 'at() ? card().w : null',
  },
  styles: `
    :host {
      position: absolute;
      display: block;
      padding: 14px var(--space-4);
      border-radius: var(--radius-lg);
      background: var(--note);
      color: var(--text);
      cursor: pointer;
      user-select: none;
      touch-action: none;
      transition:
        background-color var(--motion-fast),
        scale var(--motion) var(--ease);
    }

    :host(.stacked) {
      position: relative;
      /* Concentric with the corners of the group: its radius less its padding. */
      border-radius: var(--group-inner-radius);
    }

    :host(.selected) {
      background: var(--accent-soft);
    }

    /* The focus of the keyboard is a ring inside the note, so it never changes size. */
    :host(:focus-visible) {
      outline: 2px solid var(--accent-text);
      outline-offset: -2px;
    }

    /* In the hand: over everything, in a layer of its own so following the pointer paints nothing. */
    :host(.held) {
      z-index: 1;
      outline: 2px solid var(--accent);
      outline-offset: 0;
      scale: 1.015;
      will-change: translate;
    }
  `,
  template: `<app-note-body [card]="card()" />`,
})
export class NoteCardComponent {
  readonly card = input.required<NoteCard>();
  readonly at = input<Point>();
  readonly selected = input(false, { transform: booleanAttribute });
  readonly held = input(false, { transform: booleanAttribute });

  protected readonly label = computed(
    () => `${this.card().doneAt ? 'Hecha: ' : ''}${noteTitle(this.card())}`,
  );
}
