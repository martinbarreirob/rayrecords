import { DestroyRef, Directive, ElementRef, afterNextRender, inject } from '@angular/core';
import { pageScrollTop } from './page-scroll';

/**
 * Tells a screen how much of the window sits above it, as `--fit-top` on its host. With the
 * `fit-viewport` mixin (`_fit-viewport.scss`) the screen then takes exactly what is left of the
 * window under the shell's header, so it never makes the page scroll: the parts that can grow
 * (a list, a column of cards) scroll inside their own box instead.
 *
 * Measured after the first render, whenever the window changes size and whenever what is above the
 * screen changes height (an alert appears, a row of filters wraps): the parent is watched for that.
 */
@Directive({
  selector: '[appFitViewport]',
  host: { '(window:resize)': 'measure()' },
})
export class FitViewport {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private top = -1;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.measure();
      const parent = this.host.parentElement;
      if (!parent || typeof ResizeObserver !== 'function') return;
      // In the next frame: measuring changes the height of the parent, which is what is being watched.
      const observer = new ResizeObserver(() => requestAnimationFrame(() => this.measure()));
      observer.observe(parent);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  measure(): void {
    // Rounded up: with a zoomed window (devicePixelRatio 1.25, 1.5) the header ends at a fraction of
    // a pixel, and rounding down left the screen that fraction taller than the window, which scrolled.
    const top = Math.max(0, Math.ceil(this.host.getBoundingClientRect().top + pageScrollTop()));
    if (top === this.top) return;
    this.top = top;
    this.host.style.setProperty('--fit-top', `${top}px`);
  }
}
