import { DestroyRef, Directive, ElementRef, effect, inject, input } from '@angular/core';
import { prefersReducedMotion } from './viewport';

/** How long a figure takes to settle. */
const DURATION = 900;
/** How sharply it slows down: the figure halves what is left this many times on its way. */
const HALVINGS = 7;

/** Fast at first and slower and slower: four fifths of the way in a third of the time (0 to 1). */
export function settle(t: number): number {
  return (1 - 2 ** (-HALVINGS * Math.min(Math.max(t, 0), 1))) / (1 - 2 ** -HALVINGS);
}

/**
 * Writes a figure in its element and makes it count up to its value, slowing down until it stops on
 * it; when the value changes it goes on from the one on screen. The figure is written straight away
 * for whoever asked for less motion. Give the element digits of one width (`num`) and room for the
 * final figure: `<p class="num" [appCountUp]="cents" [format]="formatCents"></p>`.
 */
@Directive({ selector: '[appCountUp]' })
export class CountUp {
  readonly value = input.required<number>({ alias: 'appCountUp' });
  /** The figure as text; it gets whole numbers. */
  readonly format = input.required<(value: number) => string>();

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let shown = 0;
    let frame = 0;
    const stop = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };
    inject(DestroyRef).onDestroy(stop);

    // Written by hand: a figure in motion must not make Angular check the page sixty times a second.
    effect(() => {
      const to = this.value();
      const format = this.format();
      const write = (value: number) => {
        shown = value;
        const text = format(value);
        if (element.textContent !== text) element.textContent = text;
      };
      stop();
      const from = shown;
      if (from === to || typeof matchMedia !== 'function' || prefersReducedMotion()) {
        write(to);
        return;
      }
      write(from);
      let start: number | undefined;
      const step = (now: number) => {
        start ??= now;
        const t = (now - start) / DURATION;
        write(t < 1 ? Math.round(from + (to - from) * settle(t)) : to);
        frame = t < 1 ? requestAnimationFrame(step) : 0;
      };
      frame = requestAnimationFrame(step);
    });
  }
}
