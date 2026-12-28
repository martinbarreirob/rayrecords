import { Component, booleanAttribute, input } from '@angular/core';
import { NOTE_CARD_WIDTH } from '@rayrecords/shared';

/** Ghost card of the canvas: position and width of the text lines (in % of the body). */
interface GhostCard {
  x: number;
  y: number;
  lines: number[];
}

/** Ghost group with its cards (coordinates relative to the box, like the real ones). */
interface GhostGroup {
  x: number;
  y: number;
  w: number;
  h: number;
  cards: GhostCard[];
}

/**
 * Loading skeleton for Notes. On desktop it draws cards and a group at plausible canvas positions
 * (placed inside the canvas box, which clips it); on mobile, rows like the list ones.
 * The blocks are decorative (`aria-hidden`) and a screen-reader-only `role="status"` announces
 * the load. It appears after a CSS delay (no timers): a fast load does not show it.
 */
@Component({
  selector: 'app-notes-skeleton',
  host: { '[class.compact]': 'compact()' },
  styles: `
    :host {
      display: block;
      animation: fade-in var(--motion) var(--ease) 0.15s backwards;
    }

    /* Desktop: fills the canvas box, without receiving clicks. */
    :host(:not(.compact)) {
      position: absolute;
      inset: 0;
      overflow: hidden;
      pointer-events: none;
    }

    /* Same measures as app-note-card. */
    .ghost-card {
      position: absolute;
      padding: 14px var(--space-4);
      border-radius: var(--radius-lg);
      background: var(--note);
    }

    .body {
      display: grid;
      gap: var(--space-2);
      padding-block: 4px;
    }

    /* Same measures as app-note-group: box with header and the cards inside. */
    .ghost-group {
      position: absolute;
      border-radius: var(--radius-container);
      background: var(--canvas-group);
    }

    .group-head {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      height: 48px;
      padding-left: 24px;
    }

    .group-head .title {
      width: 120px;
    }

    /* Mobile: rows like those of the notes list (one or two lines). */
    .ghost-row {
      min-height: var(--touch-target);
      margin-bottom: var(--space-2);
      padding: 14px var(--space-4);
      border-radius: var(--radius-lg);
      background: var(--surface);
    }
  `,
  template: `
    <span class="sr-only" role="status">Cargando notas…</span>

    @if (compact()) {
      <div aria-hidden="true">
        @for (lines of rows; track $index) {
          <div class="ghost-row">
            <div class="body">
              @for (width of lines; track $index) {
                <span class="skeleton line" [style.width.%]="width"></span>
              }
            </div>
          </div>
        }
      </div>
    } @else {
      <div aria-hidden="true">
        @for (card of cards; track $index) {
          <div
            class="ghost-card"
            [style.left.px]="card.x"
            [style.top.px]="card.y"
            [style.width.px]="width"
          >
            <div class="body">
              @for (line of card.lines; track $index) {
                <span class="skeleton line" [style.width.%]="line"></span>
              }
            </div>
          </div>
        }

        <div
          class="ghost-group"
          [style.left.px]="group.x"
          [style.top.px]="group.y"
          [style.width.px]="group.w"
          [style.height.px]="group.h"
        >
          <div class="group-head">
            <span class="skeleton title"></span>
          </div>
          @for (card of group.cards; track $index) {
            <div
              class="ghost-card"
              [style.left.px]="card.x"
              [style.top.px]="card.y"
              [style.width.px]="width"
            >
              <div class="body">
                @for (line of card.lines; track $index) {
                  <span class="skeleton line" [style.width.%]="line"></span>
                }
              </div>
            </div>
          }
        </div>
      </div>
    }
  `,
})
export class NotesSkeleton {
  /** List of rows (mobile) instead of canvas (desktop). */
  readonly compact = input(false, { transform: booleanAttribute });

  protected readonly width = NOTE_CARD_WIDTH;
  protected readonly cards: GhostCard[] = [
    { x: 24, y: 24, lines: [70, 100, 60] },
    { x: 320, y: 24, lines: [55, 90] },
    { x: 616, y: 24, lines: [80, 100, 45] },
  ];
  protected readonly group: GhostGroup = {
    x: 24,
    y: 144,
    w: 296,
    h: 216,
    cards: [
      { x: 8, y: 48, lines: [65, 100, 85] },
      { x: 8, y: 134, lines: [50, 90] },
    ],
  };
  /** Lines of each ghost row on mobile (one or two). */
  protected readonly rows = [[70], [85, 55], [60], [90, 40], [75], [50, 80]];
}
