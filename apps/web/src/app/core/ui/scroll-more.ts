import { Component, booleanAttribute, input } from '@angular/core';
import { Icon } from './icon';
import { ScrollFade } from './scroll-fade';

/**
 * A strip with three dots under a scrolling box: there is more below, and a press goes down almost
 * a screenful, as many times as it takes to reach the end. The strip always keeps its height, so
 * the text never reaches the edge of what holds it nor jumps when the dots go away at the end.
 * It takes the box's `appScrollFade` (`#fade="scrollFade"`).
 */
@Component({
  selector: 'app-scroll-more',
  imports: [Icon],
  styles: `
    @use './breakpoints' as bp;

    :host {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: center;
      min-height: var(--space-7);
    }

    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 56px;
      height: 28px;
      padding: 0;
      border: 0;
      border-radius: var(--radius-pill);
      background: var(--control);
      color: var(--text);
      font-size: 18px;
      cursor: pointer;

      &:hover {
        background: var(--control-hover);
      }

      &:disabled {
        visibility: hidden;
      }

      @include bp.below(tablet) {
        width: 72px;
        height: var(--touch-target);
      }
    }
  `,
  template: `
    <button
      type="button"
      aria-label="Bajar para ver más"
      title="Hay más contenido: bajar"
      [disabled]="over() ? !of().far() : !of().bottom()"
      (mousedown)="$event.preventDefault()"
      (click)="of().down()"
    >
      <app-icon name="dots" />
    </button>
  `,
})
export class ScrollMore {
  /** The box it moves. */
  readonly of = input.required<ScrollFade>();
  /** It is drawn over the end of the box: only when it hides nothing that cannot be scrolled. */
  readonly over = input(false, { transform: booleanAttribute });
}
