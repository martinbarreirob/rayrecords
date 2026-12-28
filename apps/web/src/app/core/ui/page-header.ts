import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * Header shared by every main screen: the title with a small line next to it (a date, the month
 * on screen...) and, on the right, whatever the screen projects (usually the add button). Having
 * one component keeps the height and spacing the same everywhere.
 */
@Component({
  selector: 'app-page-header',
  imports: [RouterLink],
  styles: `
    /* The same gap down to the toolbar or content on every screen. */
    :host {
      --control-height: var(--control-height-lg);

      display: block;
      margin-bottom: 20px;
    }

    .page-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3) var(--space-5);
      min-height: var(--control-height);
    }

    .title-block {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0 var(--space-3);
    }

    .title-link {
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      cursor: pointer;

      &:hover {
        color: var(--accent-text);
      }
    }

    .page-eyebrow {
      color: var(--muted);
      font-size: var(--text-base);
    }

    /* The screen this one hangs from, as in Listas / name of the list. */
    .crumb {
      color: var(--muted);
      font-size: var(--text-lg);
    }

    .crumb a {
      color: inherit;
    }

    .page-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
      /* On the right also when they do not fit beside the title and take a row of their own. */
      margin-left: auto;
    }

    /* A tablet leaves the line out too, so the tools fit beside the title with their names. */
    @media (width <= 1023px) {
      .title-block.compact .page-eyebrow {
        display: none;
      }
    }

    /*
     * Phone: title and line on the left, the screen's actions on the right, all on one row
     * (a screen may add a second row with display: contents on .page-actions' children).
     */
    @media (width <= 767px) {
      :host {
        --control-height: var(--touch-target);

        margin-bottom: var(--space-3);
      }

      h1 {
        font-size: var(--text-xl);
      }

      /* No fixed height: with no visible title and no actions the header takes no room at all. */
      .page-header {
        gap: var(--space-2) var(--space-3);
        min-height: 0;
      }

      :host(:has(.page-actions:empty):has(.title-block.compact:not(.with-crumb))) {
        margin-bottom: 0;
      }

      /*
       * The top bar of the shell already names the screen, so the h1 stays only for screen
       * readers (and the eyebrow too when hideEyebrowOnMobile is set). A sub-screen (with a crumb)
       * keeps its title: the bar names only the parent.
       */
      .title-block:not(.with-crumb) h1,
      .title-block.compact:not(.with-crumb),
      .title-block.compact.with-crumb .page-eyebrow {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }

      /* Takes what the actions leave; if the line next to the title does not fit it wraps below. */
      .title-block {
        flex: 1 1 0;
        min-width: 0;
        gap: 0 var(--space-2);
      }

      .page-eyebrow {
        font-size: var(--text-xs);
      }

      .page-actions {
        flex: none;
        flex-wrap: nowrap;
        gap: var(--space-2);
      }

      /* The projected actions become items of the header row, so the screen can order them. */
      .page-actions.split {
        display: contents;
      }

      /* Opt-in: the actions take the whole row, so a flexible child (flex: 1) can fill it. */
      .page-actions.stretch {
        flex: 1 1 0;
        margin-left: 0;
      }
    }
  `,
  template: `
    <header class="page-header">
      <div
        class="title-block"
        [class.compact]="hideEyebrowOnMobile() || !eyebrow()"
        [class.with-crumb]="!!crumb()"
      >
        @if (crumb()) {
          <span class="crumb"
            ><a [routerLink]="crumbLink()">{{ crumb() }}</a> /</span
          >
        }
        <h1>
          @if (titleLink()) {
            <button type="button" class="title-link" (click)="titlePressed.emit()">
              {{ title() }}
            </button>
          } @else {
            {{ title() }}
          }
        </h1>
        @if (eyebrow()) {
          <span class="page-eyebrow" aria-live="polite">{{ eyebrow() }}</span>
        }
      </div>
      <div class="page-actions" [class.split]="split()" [class.stretch]="stretchActions()">
        <ng-content />
      </div>
    </header>
  `,
})
export class PageHeader {
  readonly title = input.required<string>();
  readonly eyebrow = input('');
  /**
   * The screen this one belongs to, shown before the title as a link back ("Tickets / Formato de
   * ticket"). With it the title stays visible on a phone too: the bar names the parent only.
   */
  readonly crumb = input('');
  readonly crumbLink = input('');
  /** Renders the title as a button that emits `titlePressed` (a way back to the section). */
  readonly titleLink = input(false);
  readonly titlePressed = output<void>();
  /** On a phone, lets the screen lay its actions out over several rows (see the calendar). */
  readonly split = input(false);
  /** On a phone, the actions take the full row width (a child with flex: 1 then fills what is left). */
  readonly stretchActions = input(false);
  /** On a phone the eyebrow is hidden too when it only repeats the bar (for example "Gestión"). */
  readonly hideEyebrowOnMobile = input(false);
}
