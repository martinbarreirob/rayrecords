import { Component, input } from '@angular/core';
import { AUTO_LARGE, TILE_ROW } from './tile-logic';

/** Shape of the content being awaited: lists mosaic, archived grid, items table or Kanban board. */
export type ListsSkeletonVariant = 'mosaic' | 'grid' | 'table' | 'board';

/**
 * Loading skeleton of the lists screens. It mirrors the measures of the real content (cards, table
 * rows, board columns) so there are no jumps when data arrives. The blocks are decorative
 * (`aria-hidden`) and a screen-reader-only `role="status"` announces the load.
 * What is projected goes over it and appears with it.
 */
@Component({
  selector: 'app-lists-skeleton',
  styles: `
    @use '../../core/ui/breakpoints' as bp;
    @use '../../core/ui/skeleton';
    @use '../../core/ui/tile-grid/mosaic-grid';
    @use './board';

    :host {
      display: block;
      container-type: inline-size;
      @include skeleton.reveal;
    }

    /* Widths of the ghost text and chip blocks. */
    .w-xs {
      width: 38px;
    }

    .w-sm {
      width: 52px;
    }

    .w-md {
      width: 64px;
    }

    .w-lg {
      width: 76px;
    }

    /* Lists mosaic: the grid of the real one, with its big tiles first. */
    .mosaic {
      @include mosaic-grid.grid;
    }

    .mosaic .grid-card {
      min-height: 0;
    }

    .mosaic .big {
      grid-column: span 2;
      grid-row: span 2;
    }

    @include bp.below(tablet) {
      .mosaic .big {
        grid-column: span 1;
      }
    }

    /* Archived lists grid: same columns, gap and card as the real one. */
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
      gap: var(--gap);
    }

    .grid-card {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      min-height: 128px;
    }

    .grid-card .title {
      width: 55%;
      height: 24px;
    }

    .grid-card .chips {
      display: flex;
      gap: var(--space-2);
    }

    .grid-card .chips .pill {
      height: 20px;
    }

    .grid-card .foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: auto;
    }

    .grid-card .foot .line {
      width: 84px;
    }

    .grid-card .foot .btn-ghost {
      width: 72px;
      height: var(--control-height-sm);
      border-radius: var(--radius-pill);
    }

    /* Items table: the labels over a group of rows as tall as the real ones. */
    .wrap {
      overflow: hidden;
      border-radius: 0 0 var(--radius-container) var(--radius-container);
    }

    .trow {
      display: grid;
      grid-template-columns: 44px minmax(0, 1fr) 150px 80px 36px;
      align-items: center;
      gap: var(--space-3);
      min-height: 52px;
      padding: 0 var(--space-4);
      border-top: 1px solid var(--line);
      background: var(--surface);
    }

    .trow.head {
      min-height: 36px;
      border-top: 0;
      background: none;

      + .trow {
        border-top: 0;
        border-radius: var(--radius-container) var(--radius-container) 0 0;
      }
    }

    .trow .check {
      width: 22px;
      height: 22px;
      border-radius: 7px;
    }

    .trow .chips {
      display: flex;
      gap: var(--space-1);
    }

    .trow .chips .pill {
      height: 18px;
    }

    .trow .actions {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-1);
    }

    .trow .actions .skeleton {
      width: 20px;
      height: 20px;
    }

    /* Board: lanes in a card, with their header and cards like the real ones. */
    .board {
      @include board.lanes;

      overflow: hidden;
    }

    .column {
      @include board.lane;
    }

    .col-head {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      height: var(--control-height-sm);
      padding: 0 var(--space-2);
    }

    .col-head .line {
      width: 90px;
    }

    .col-head .pill {
      width: 24px;
      height: 18px;
    }

    .cards {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .kcard {
      @include board.lane-card;
    }

    .kcard .title {
      width: 70%;
      height: 16px;
    }

    .kcard .meta {
      display: flex;
      gap: var(--space-2);
    }

    .kcard .meta .pill {
      height: 18px;
    }

    @include bp.below(tablet) {
      .grid {
        grid-template-columns: 1fr;
      }

      .trow {
        grid-template-columns: var(--touch-target) minmax(0, 1fr) var(--touch-target);
        min-height: 64px;
      }

      .trow .col-opt {
        display: none;
      }
    }
  `,
  template: `
    <span class="sr-only" role="status">{{ message() }}</span>
    <ng-content />

    @switch (variant()) {
      @case ('mosaic') {
        <div class="mosaic" aria-hidden="true" [style.--tile-row]="tileRow">
          @for (n of cards; track n) {
            <div class="card grid-card" [class.big]="n < bigTiles">
              <span class="skeleton title"></span>
              <div class="foot">
                <span class="skeleton line"></span>
              </div>
            </div>
          }
        </div>
      }
      @case ('grid') {
        <div class="grid" aria-hidden="true">
          @for (n of cards; track n) {
            <div class="card grid-card">
              <span class="skeleton title"></span>
              <div class="chips">
                <span class="skeleton pill w-lg"></span>
                @if (n % 2 === 0) {
                  <span class="skeleton pill w-xs"></span>
                }
              </div>
              <div class="foot">
                <span class="skeleton line"></span>
                <span class="skeleton btn-ghost"></span>
              </div>
            </div>
          }
        </div>
      }
      @case ('table') {
        <div class="wrap" aria-hidden="true">
          <div class="trow head">
            <span></span>
            <span class="skeleton line w-sm"></span>
            <span class="col-opt skeleton line w-md"></span>
            <span class="col-opt skeleton line w-sm"></span>
            <span></span>
          </div>
          @for (width of titleWidths; track $index) {
            <div class="trow">
              <span class="skeleton check"></span>
              <span class="skeleton line" [style.width.%]="width"></span>
              <span class="col-opt chips">
                <span class="skeleton pill w-sm"></span>
                @if ($index % 2 === 0) {
                  <span class="skeleton pill w-xs"></span>
                }
              </span>
              <span class="col-opt skeleton line w-sm"></span>
              <span class="actions">
                <span class="skeleton circle"></span>
              </span>
            </div>
          }
        </div>
      }
      @case ('board') {
        <div class="board" aria-hidden="true">
          @for (count of columnCards; track $index) {
            <section class="column">
              <div class="col-head">
                <span class="skeleton line"></span>
                <span class="skeleton pill"></span>
              </div>
              <div class="cards">
                @for (n of range(count); track n) {
                  <div class="kcard">
                    <span class="skeleton title" [style.width.%]="n % 2 === 0 ? 55 : 75"></span>
                    @if (n % 2 === 1) {
                      <span class="skeleton line"></span>
                    }
                    <span class="meta">
                      <span class="skeleton pill w-sm"></span>
                      <span class="skeleton pill w-xs"></span>
                    </span>
                  </div>
                }
              </div>
            </section>
          }
        </div>
      }
    }
  `,
})
export class ListsSkeleton {
  readonly variant = input<ListsSkeletonVariant>('table');
  /** Screen-reader text. */
  readonly message = input('Cargando…');

  protected readonly cards = [0, 1, 2, 3, 4, 5];
  /** The measures of the real mosaic, so nothing jumps when the lists arrive. */
  protected readonly tileRow = `${TILE_ROW}px`;
  protected readonly bigTiles = AUTO_LARGE;
  protected readonly titleWidths = [48, 62, 40, 55, 70, 45];
  /** Ghost cards per column (2 to 4). */
  protected readonly columnCards = [3, 2, 4];

  protected range(count: number): number[] {
    return Array.from({ length: count }, (_, i) => i);
  }
}
