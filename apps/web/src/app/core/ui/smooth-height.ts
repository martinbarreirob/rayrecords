import { DestroyRef, Directive, ElementRef, afterNextRender, inject } from '@angular/core';
import { prefersReducedMotion } from './viewport';

/** `--motion-glide` and `--ease-glide`, for what a style cannot move. */
export const GLIDE = { duration: 450, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' };

/**
 * A box that grows and shrinks to what it holds instead of jumping. It goes around a single child,
 * whose size it follows; the padding belongs to the card outside. It moves what comes after it, so it
 * is for a short page, not for a list.
 */
@Directive({ selector: '[appSmoothHeight]' })
export class SmoothHeight {
  constructor() {
    const box = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const content = box.firstElementChild;
      if (!content || typeof ResizeObserver === 'undefined') return;
      let width = 0;
      let height = 0;
      let move: Animation | undefined;
      const observer = new ResizeObserver(([entry]) => {
        const next = entry!.contentRect;
        // Where it is now, which in the middle of a change is neither the old height nor the new one.
        const from = move?.playState === 'running' ? box.offsetHeight : height;
        // A window that changes width moves the text around: that is not a change of content.
        const same = Math.abs(next.width - width) < 1;
        if (height > 0 && same && Math.abs(from - next.height) > 2 && !prefersReducedMotion()) {
          move?.cancel();
          move = box.animate(
            [
              { height: `${from}px`, overflow: 'clip' },
              { height: `${next.height}px`, overflow: 'clip' },
            ],
            GLIDE,
          );
        }
        ({ width, height } = next);
      });
      observer.observe(content);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}
