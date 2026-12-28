import { Component, input } from '@angular/core';

/** The views of the expenses screen that have a skeleton of their own. */
export type SkeletonView = 'movements' | 'review' | 'import' | 'rules';

/**
 * Placeholder shown for a moment when switching between the expenses views. Each view has its
 * own, drawn with the same boxes as the real content (the totals and categories and the table;
 * the review card; the import form; the rules and the categories), so nothing jumps when the
 * real view replaces it. The blocks are decorative and a screen-reader-only status announces
 * the load.
 */
@Component({
  selector: 'app-expenses-skeleton',
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    :host {
      display: block;
    }

    .pill-box {
      height: var(--control-height);
      border-radius: var(--radius-control);
    }

    .skeleton.circle {
      --size: 24px;

      width: var(--size);
      height: var(--size);
    }

    .named .circle {
      --size: 28px;
    }

    .named {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }

    /* Movements: the period and the filter, the figures and the table; the summary beside them. */
    .topline {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin-bottom: var(--gap);
    }

    .topline .fig-btn {
      display: none;
    }

    .layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 304px;
      gap: var(--gap);
      align-items: start;
    }

    .main {
      min-width: 0;
    }

    .side {
      display: flex;
      flex-direction: column;
      gap: var(--gap);
    }

    .side-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      min-height: var(--control-height);
      padding: 0 var(--card-pad);
    }

    .figures {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--gap);
      margin-bottom: var(--gap);
    }

    .fig {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      height: 90px;
    }

    .cats {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: var(--space-2);
    }

    .cats-foot {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      margin: var(--space-3) calc(-1 * var(--space-2)) 0;
      padding: var(--space-3) var(--space-3) var(--space-1);
      border-top: 1px solid var(--line);
    }

    /* A category: its badge on the left across two lines; name and amount over a thin bar. */
    .cat-row {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      grid-template-areas:
        'icon name amount'
        'icon bar bar';
      align-items: center;
      gap: 6px 10px;
      height: 50px;
      padding: 0 var(--space-3);
    }

    .cat-row .circle {
      --size: 32px;

      grid-area: icon;
    }

    .cat-row .name {
      grid-area: name;
    }

    .cat-row .amount {
      grid-area: amount;
      width: 56px;
    }

    .cat-row .bar {
      grid-area: bar;
    }

    .bar,
    .progress {
      height: 5px;
      border-radius: var(--radius-pill);
    }

    .tools {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-2);
    }

    /* The labels stand on the page, over the rounded group of rows. */
    .rows {
      padding-block: var(--rows-pad);
      overflow: hidden;
      border-radius: var(--rows-radius);
      background: var(--rows);
    }

    .row {
      display: grid;
      grid-template-columns: 24px 70px minmax(0, 1fr) 90px 150px 28px;
      align-items: center;
      gap: var(--space-4);
      min-height: 48px;
      padding: 0 var(--space-4);
    }

    .row.head {
      min-height: 40px;
    }

    .row + .row {
      border-top: 1px solid var(--line);
    }

    /* Review: the title, subtitle and progress bar, and the card of the merchant being reviewed. */
    .review {
      display: grid;
      gap: var(--gap);
      max-width: 640px;
      margin-inline: auto;
    }

    .review-head {
      display: grid;
      gap: var(--space-2);
      padding: 0 var(--card-pad);
    }

    .review-card {
      display: grid;
      gap: var(--space-3);
    }

    .chips {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-2);
      margin-top: var(--space-2);
    }

    .review-actions {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin-top: var(--space-2);
      padding-top: var(--space-4);
      border-top: 1px solid var(--line);
    }

    /* Import: the form with its drop zone, and the actions under it. */
    .form {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      max-width: 720px;
      margin-inline: auto;
    }

    .drop {
      display: flex;
      align-items: center;
      gap: var(--space-4);
      padding: var(--space-4);
      border-radius: var(--radius-md);
      background: var(--well);
    }

    .text {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: var(--space-2);
    }

    .actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: var(--space-2);
    }

    /* Rules: the two buttons, then the categories on the left and the rules on the right. */
    .stack {
      display: flex;
      flex-direction: column;
      gap: var(--gap);
    }

    .rules-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }

    .columns {
      display: grid;
      grid-template-columns: minmax(200px, 280px) minmax(0, 1fr);
      align-items: start;
      gap: var(--gap);
    }

    .plain-row {
      height: var(--control-height);
      padding: 0 var(--space-2);
    }

    .rules-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      margin-bottom: var(--space-3);
    }

    .rule {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 9rem 1rem minmax(0, 11rem) 6.5rem auto auto;
      align-items: center;
      gap: var(--space-3);
      min-height: var(--row-height);
    }

    .rule + .rule {
      border-top: 1px solid var(--line);
    }

    @media (width < 1280px) {
      .layout {
        grid-template-columns: minmax(0, 1fr) 264px;
      }

      .rule {
        grid-template-columns: minmax(0, 1fr) 9rem 1rem minmax(0, 9rem) 5.5rem auto auto;
        gap: var(--space-2);
      }
    }

    @include bp.below(tablet) {
      .layout {
        display: flex;
        flex-direction: column;
        gap: 0;
        align-items: stretch;
      }

      .main {
        display: contents;
      }

      .topline {
        order: -2;
      }

      /* The figures are folded behind the "Totales" button on a phone. */
      .figures {
        display: none;
      }

      .topline .fig-btn {
        display: block;
      }

      .side {
        margin-bottom: var(--gap);
      }

      .side-head,
      .tools {
        display: none;
      }

      .cats .cat-row:nth-child(n + 4) {
        display: none;
      }

      .columns {
        grid-template-columns: minmax(0, 1fr);
      }

      .rule {
        grid-template-columns: minmax(0, 1fr) auto auto;
      }

      .row {
        grid-template-columns: 24px minmax(0, 1fr) 80px;
        min-height: 64px;
      }

      .rule .opt,
      .row .opt,
      .row.head {
        display: none;
      }

      .rows {
        border-radius: var(--radius-container);
      }

      .drop {
        flex-direction: column;
        align-items: flex-start;
      }
    }
  `,
  template: `
    <span class="sr-only" role="status">Cargando…</span>
    <div aria-hidden="true">
      @switch (view()) {
        @case ('movements') {
          <div class="layout">
            <div class="main">
              <div class="topline">
                <span class="skeleton pill-box" style="width: 200px"></span>
                <span class="skeleton pill-box" style="width: 180px"></span>
                <span class="skeleton pill-box" style="flex: 1 1 200px"></span>
                <span class="skeleton pill-box fig-btn" style="width: 104px"></span>
              </div>
              <div class="figures">
                @for (item of figures; track $index) {
                  <div class="card fig">
                    <span class="skeleton line" style="width: 56px"></span>
                    <span class="skeleton line" style="width: 110px; height: 20px"></span>
                  </div>
                }
              </div>
              <div class="row head">
                <span class="skeleton circle"></span>
                <span class="skeleton line" style="width: 40px"></span>
                <span class="skeleton line" style="width: 90px"></span>
                <span class="skeleton line" style="width: 60px"></span>
                <span class="skeleton line" style="width: 70px"></span>
              </div>
              <div class="rows">
                @for (width of rowWidths; track $index) {
                  <div class="row">
                    <span class="skeleton circle"></span>
                    <span class="opt skeleton line" style="width: 48px"></span>
                    <span class="skeleton line" [style.width.%]="width"></span>
                    <span class="skeleton line" style="width: 64px"></span>
                    <span class="opt named">
                      <span class="skeleton circle"></span>
                      <span class="skeleton line" style="width: 70px"></span>
                    </span>
                    <span class="opt skeleton circle"></span>
                  </div>
                }
              </div>
            </div>
            <div class="side">
              <div class="side-head">
                <span class="skeleton line" style="width: 70px; height: 18px"></span>
                <span class="skeleton line" style="width: 90px"></span>
              </div>
              <div class="card cats">
                @for (width of categoryWidths; track $index) {
                  <div class="cat-row">
                    <span class="skeleton circle"></span>
                    <span class="skeleton line name" [style.width.%]="width"></span>
                    <span class="skeleton line amount"></span>
                    <span class="skeleton bar" [style.width.%]="width + 20"></span>
                  </div>
                }
                <div class="cats-foot">
                  <span class="skeleton pill-box"></span>
                  <div class="tools">
                    <span class="skeleton pill-box"></span>
                    <span class="skeleton pill-box"></span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        }
        @case ('review') {
          <div class="review">
            <div class="review-head">
              <span class="skeleton line" style="width: 200px; height: 20px"></span>
              <span class="skeleton line" style="width: 150px"></span>
              <span class="skeleton progress"></span>
            </div>
            <div class="card review-card">
              <span class="skeleton line" style="width: 160px"></span>
              <span class="skeleton line amount" style="width: 40%; height: 36px"></span>
              <span class="skeleton line merchant" style="width: 60%; height: 20px"></span>
              <span class="skeleton line" style="width: 85%"></span>
              <span class="skeleton line" style="width: 70%"></span>
              <div class="chips">
                @for (item of chips; track $index) {
                  <span class="skeleton pill-box"></span>
                }
              </div>
              <span class="skeleton line" style="width: 55%"></span>
              <span class="skeleton pill-box search"></span>
              <div class="review-actions">
                <span
                  class="skeleton line"
                  style="width: 180px; max-width: 45%; margin-right: auto"
                ></span>
                <span class="skeleton pill-box" style="width: 84px"></span>
                <span class="skeleton pill-box" style="width: 96px"></span>
              </div>
            </div>
          </div>
        }
        @case ('import') {
          <div class="card form">
            <span class="skeleton line" style="width: 240px; height: 20px"></span>
            <span class="skeleton line" style="width: 90%"></span>
            <span class="skeleton line" style="width: 60%"></span>
            <div class="drop">
              <span class="skeleton circle"></span>
              <div class="text">
                <span class="skeleton line" style="width: 220px"></span>
                <span class="skeleton line" style="width: 320px; max-width: 90%"></span>
              </div>
              <span class="skeleton pill-box" style="width: 132px"></span>
            </div>
            <div class="actions">
              <span class="skeleton line" style="width: 200px; margin-right: auto"></span>
              <span class="skeleton pill-box" style="width: 110px"></span>
              <span class="skeleton pill-box" style="width: 90px"></span>
            </div>
          </div>
        }
        @case ('rules') {
          <div class="stack">
            <div class="rules-actions">
              <span class="skeleton pill-box" style="width: 130px"></span>
              <span class="skeleton pill-box" style="width: 300px; max-width: 100%"></span>
            </div>
            <div class="columns">
              <div class="card">
                <span class="skeleton line" style="width: 90px; height: 20px"></span>
                @for (width of categoryWidths; track $index) {
                  <div class="plain-row named">
                    <span class="skeleton circle"></span>
                    <span class="skeleton line" [style.width.%]="width"></span>
                  </div>
                }
                <span class="skeleton pill-box"></span>
              </div>
              <div class="card">
                <div class="rules-head">
                  <div class="text">
                    <span class="skeleton line" style="width: 220px; height: 20px"></span>
                    <span class="skeleton line" style="width: 90%"></span>
                    <span class="skeleton line" style="width: 60%"></span>
                  </div>
                  <span class="skeleton line" style="width: 20px"></span>
                </div>
                @for (width of ruleWidths; track $index) {
                  <div class="rule">
                    <span class="skeleton line" [style.width.px]="width"></span>
                    <span class="opt skeleton line" style="width: 76px"></span>
                    <span class="opt"></span>
                    <span class="opt named">
                      <span class="skeleton circle"></span>
                      <span class="skeleton line" style="width: 70px"></span>
                    </span>
                    <span class="opt skeleton line" style="width: 70px"></span>
                    <span class="skeleton pill-box" style="width: 56px; height: 28px"></span>
                    <span class="skeleton circle"></span>
                  </div>
                }
              </div>
            </div>
          </div>
        }
      }
    </div>
  `,
})
export class ExpensesSkeleton {
  readonly view = input.required<SkeletonView>();

  protected readonly categoryWidths = [62, 70, 54, 66, 58, 50];
  protected readonly rowWidths = [58, 70, 44, 64, 52, 68, 46, 60];
  protected readonly chips = [1, 2, 3, 4, 5, 6];
  protected readonly ruleWidths = [150, 112, 132, 140, 120, 126];
  protected readonly figures = [1, 2, 3];
}
