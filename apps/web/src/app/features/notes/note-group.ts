import { Component, booleanAttribute, input, output } from '@angular/core';
import type { NoteGroup, Rect } from '@rayrecords/shared';
import { NoteGroupHeader } from './note-group-header';

/**
 * Group on the canvas: its header, by which it is dragged, and its notes stacked under it at full
 * width. It is always as tall as what it holds; its right side is dragged to make it wider.
 */
@Component({
  selector: 'app-note-group',
  imports: [NoteGroupHeader],
  host: {
    role: 'group',
    '[attr.aria-label]': 'group().title || "Grupo sin título"',
    '[attr.data-note-id]': 'group().id',
    '[class.held]': 'held()',
    '[class.target]': 'target()',
    '[class.locked]': 'locked()',
    '[style.left.px]': 'at().x',
    '[style.top.px]': 'at().y',
    '[style.width.px]': 'group().w',
  },
  styles: `
    /* The same space on the four sides of the notes, whose corners follow those of the group. */
    :host {
      --group-pad: var(--space-2);
      --group-inner-radius: calc(var(--radius-container) - var(--group-pad));

      position: absolute;
      padding: 0 var(--group-pad) var(--group-pad);
      border-radius: var(--radius-container);
      background: var(--canvas-group);
      outline: 2px solid transparent;
      transition:
        background-color var(--motion) var(--ease),
        outline-color var(--motion) var(--ease);
    }

    :host(.held) {
      z-index: 1;
      outline-color: var(--accent);
      will-change: translate;
    }

    :host(.target) {
      background: var(--accent-soft);
      outline-color: var(--accent);
    }

    header {
      display: flex;
      height: 48px;
      /* The title starts where the text of the notes does. */
      padding-left: var(--space-4);
      cursor: grab;
      user-select: none;
      touch-action: none;
    }

    .stack {
      display: flex;
      flex-direction: column;
      gap: var(--group-pad);
    }

    .none {
      margin: 0;
      padding: 14px var(--space-4);
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .side {
      position: absolute;
      top: var(--radius-container);
      right: -6px;
      bottom: var(--radius-container);
      width: 14px;
      cursor: ew-resize;
      touch-action: none;
    }

    .side::after {
      content: '';
      position: absolute;
      top: 50%;
      right: 8px;
      width: 4px;
      height: min(32px, 60%);
      border-radius: var(--radius-pill);
      background: var(--faint);
      opacity: 0;
      translate: 0 -50%;
      transition: opacity var(--motion) var(--ease);
    }

    :host(:hover) .side::after,
    :host(.held) .side::after {
      opacity: 1;
    }

    /* Without a mouse there is no hover, and a finger needs more to hold. */
    @media (hover: none) {
      .side {
        right: -16px;
        width: 32px;
      }

      .side::after {
        right: 18px;
        opacity: 1;
      }
    }

    :host(.locked) header {
      cursor: default;
    }

    :host(.locked) .side {
      display: none;
    }
  `,
  template: `
    <header (pointerdown)="headerPressed.emit($event)">
      <app-note-group-header
        [group]="group()"
        [fresh]="fresh()"
        (dissolved)="dissolved.emit()"
        (removed)="removed.emit()"
      />
    </header>
    <div class="stack"><ng-content /></div>
    @if (empty()) {
      <p class="none">Arrastra notas aquí</p>
    }
    <span class="side" role="presentation" (pointerdown)="sidePressed.emit($event)"></span>
  `,
})
export class NoteGroupComponent {
  readonly group = input.required<NoteGroup>();
  readonly at = input.required<Pick<Rect, 'x' | 'y'>>();
  readonly empty = input(false, { transform: booleanAttribute });
  readonly fresh = input(false, { transform: booleanAttribute });
  readonly target = input(false, { transform: booleanAttribute });
  readonly held = input(false, { transform: booleanAttribute });
  readonly locked = input(false, { transform: booleanAttribute });

  readonly headerPressed = output<PointerEvent>();
  readonly sidePressed = output<PointerEvent>();
  readonly dissolved = output<void>();
  readonly removed = output<void>();
}
