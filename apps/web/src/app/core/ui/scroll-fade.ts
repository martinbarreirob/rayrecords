import {
  DestroyRef,
  Directive,
  ElementRef,
  afterNextRender,
  inject,
  input,
  signal,
} from '@angular/core';

/** Scrolled distances under this many pixels count as being at the edge. */
const EDGE = 2;
/** From here on there is more than the button over it would cover. */
const FAR = 72;
/** How much of what is in sight `down` moves: the last lines stay, to keep the place. */
const STEP = 0.8;

/**
 * Fades the top and bottom edges of a scrolling box while there is more content that way, so
 * rows are not cut clean by the edge. At the start only the bottom fades, at the end only the
 * top, and a box that does not scroll has no fade at all. The look is the global `.scroll-fade`
 * class; this only says which edges are on. `appScrollFade="x"` does the same with the left and right
 * edges of a row that scrolls sideways.
 */
@Directive({
  selector: '[appScrollFade]',
  exportAs: 'scrollFade',
  host: {
    '[class.scroll-fade]': '!appScrollFade()',
    '[class.scroll-fade-x]': '!!appScrollFade()',
    '[class.fade-top]': '!appScrollFade() && top()',
    '[class.fade-bottom]': '!appScrollFade() && bottom()',
    '[class.fade-start]': '!!appScrollFade() && top()',
    '[class.fade-end]': '!!appScrollFade() && bottom()',
  },
})
export class ScrollFade {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** Which way the box scrolls: down unless it says `x`. */
  readonly appScrollFade = input<'' | 'x'>('');

  /** There is more above (or on the left). */
  protected readonly top = signal(false);
  /** There is more below (or on the right). */
  readonly bottom = signal(false);
  /** And enough of it to give up some room to a button that says so. */
  readonly far = signal(false);

  constructor() {
    const destroyRef = inject(DestroyRef);
    // Not a host listener: that one checks the whole screen again at every event of a scroll, and an
    // edge changes twice in all of it. The signals tell when there is something to draw.
    const update = () => this.update();
    this.element.addEventListener('scroll', update, { passive: true });
    destroyRef.onDestroy(() => this.element.removeEventListener('scroll', update));
    afterNextRender(() => {
      this.update();
      // The box or what it holds can change size without any scrolling (a filter, the window).
      if (typeof ResizeObserver !== 'undefined') {
        const resize = new ResizeObserver(() => this.update());
        resize.observe(this.element);
        destroyRef.onDestroy(() => resize.disconnect());
      }
      if (typeof MutationObserver !== 'undefined') {
        const mutation = new MutationObserver(() => this.update());
        mutation.observe(this.element, { childList: true, subtree: true });
        destroyRef.onDestroy(() => mutation.disconnect());
      }
    });
  }

  /** Goes down almost a screenful, or to the end when less is left. */
  down(): void {
    const still =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.element.scrollBy({
      top: Math.round(this.element.clientHeight * STEP),
      behavior: still ? 'auto' : 'smooth',
    });
  }

  update(): void {
    const box = this.element;
    const [gone, all, seen] = this.appScrollFade()
      ? [box.scrollLeft, box.scrollWidth, box.clientWidth]
      : [box.scrollTop, box.scrollHeight, box.clientHeight];
    this.top.set(gone > EDGE);
    this.bottom.set(all - seen - gone > EDGE);
    this.far.set(all - seen - gone > FAR);
  }
}
