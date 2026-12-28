import {
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  type Signal,
} from '@angular/core';
import { injectIsPhone } from '../viewport';
import { GRID_COLUMNS, columnsFor } from './tile-layout';

/**
 * How many columns a grid of tiles has, kept up to date while the component lives: one on a phone,
 * else what the width of the grid itself has room for. The window does not tell it, because the side
 * bar takes a little of it or a lot. Call it in an injection context, as a field initializer.
 */
export function injectGridColumns(grid: Signal<ElementRef<HTMLElement>>): Signal<number> {
  const injector = inject(Injector);
  const phone = injectIsPhone();
  const fitting = signal(GRID_COLUMNS);
  const measure = (width: number) => {
    // Zero is a grid that is not laid out: it says nothing.
    if (width > 0) fitting.set(columnsFor(width));
  };
  // Before the first paint, so the grid never shows with other columns.
  afterNextRender({ read: () => measure(grid().nativeElement.clientWidth) }, { injector });
  effect((onCleanup) => {
    const el = grid().nativeElement;
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(([entry]) => measure(entry!.contentRect.width));
    observer.observe(el);
    onCleanup(() => observer.disconnect());
  });
  return computed(() => (phone() ? 1 : fitting()));
}
