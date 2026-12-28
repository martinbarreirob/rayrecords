import { Component, computed, inject, output } from '@angular/core';
import { readingOrder, type NoteCard, type NoteGroup } from '@rayrecords/shared';
import { Icon } from '../../core/ui/icon';
import { NoteBoardStore } from './note-board.store';
import { NoteGroupHeader } from './note-group-header';
import { NoteRow } from './note-row';

/**
 * Notes on a narrow screen (< 768 px), where there is no canvas: the groups, which fold, and under
 * them the loose notes, in the order they have on the canvas.
 */
@Component({
  selector: 'app-notes-mobile-list',
  imports: [Icon, NoteGroupHeader, NoteRow],
  styles: `
    @use '../../core/ui/surface';

    .group {
      @include surface.card($pad: 0);

      margin-bottom: var(--gap);
      overflow: hidden;
    }

    summary {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-height: 52px;
      padding: 0 var(--space-2) 0 14px;
      cursor: pointer;
      list-style: none;
    }

    summary::-webkit-details-marker {
      display: none;
    }

    .fold {
      color: var(--muted);
      font-size: 18px;
      rotate: -90deg;
      transition: rotate var(--motion) var(--ease);
    }

    .group[open] .fold {
      rotate: none;
    }

    .none {
      margin: 0;
      padding: 14px var(--space-4);
      border-top: 1px solid var(--line);
      color: var(--muted);
    }

    .eyebrow {
      margin: var(--space-5) 0 var(--space-2);
      color: var(--muted);
      font-size: var(--text-sm);
      font-weight: 500;
    }

    .fab {
      position: fixed;
      right: var(--space-5);
      bottom: calc(var(--space-5) + env(safe-area-inset-bottom, 0px));
      z-index: var(--z-nav);
      width: 56px;
      height: 56px;
      border: 0;
      border-radius: 50%;
      background: var(--accent);
      color: var(--on-accent);
      font-size: 28px;
      cursor: pointer;
    }

    .fab:hover,
    .fab:active {
      background: var(--accent-hover);
    }
  `,
  template: `
    @for (group of store.groups(); track group.id) {
      <details class="group" open>
        <summary>
          <app-icon class="fold" name="chevron-down" />
          <app-note-group-header
            [group]="group"
            (dissolved)="dissolved.emit(group)"
            (removed)="groupRemoved.emit(group)"
          />
        </summary>
        @for (card of store.cardsIn(group.id); track card.id) {
          <button app-note-row grouped [card]="card" (click)="opened.emit(card)"></button>
        } @empty {
          <p class="none">Grupo sin notas</p>
        }
      </details>
    }
    @if (store.groups().length > 0 && loose().length > 0) {
      <h2 class="eyebrow">Sueltas</h2>
    }
    @for (card of loose(); track card.id) {
      <button app-note-row [card]="card" (click)="opened.emit(card)"></button>
    }
    @if (store.empty()) {
      <p class="empty">Un folio en blanco.<br />Pulsa + para crear la primera nota.</p>
    }
    <button type="button" class="fab" aria-label="Nueva nota" (click)="created.emit()">
      <app-icon name="plus" />
    </button>
  `,
})
export class NotesMobileList {
  protected readonly store = inject(NoteBoardStore);

  readonly opened = output<NoteCard>();
  readonly created = output<void>();
  readonly dissolved = output<NoteGroup>();
  readonly groupRemoved = output<NoteGroup>();

  protected readonly loose = computed(() => readingOrder(this.store.looseCards()));
}
