import {
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  type Signal,
  type WritableSignal,
} from '@angular/core';
import { QUERIES } from './breakpoints';

/** The phone layout, with the same breakpoint as the style files. */
export const PHONE_QUERY = QUERIES.phone;

/**
 * Whether the window matches a media query, kept up to date while the component lives. It is
 * `false` where `matchMedia` does not exist (jsdom). Call it in an injection context, as a field
 * initializer.
 */
export function injectMediaQuery(media: string): Signal<boolean> {
  const matches = signal(false);
  if (typeof matchMedia === 'function') {
    const query = matchMedia(media);
    const sync = () => matches.set(!!query?.matches);
    sync();
    query?.addEventListener?.('change', sync);
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => query?.removeEventListener?.('change', sync));
  }
  return matches;
}

/** Whether the window is a phone's. */
export function injectIsPhone(): Signal<boolean> {
  return injectMediaQuery(PHONE_QUERY);
}

/** Width of the content of the component's own element, 0 until it is known (always in jsdom). */
export function injectHostWidth(): Signal<number> {
  const width = signal(0);
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(([entry]) => width.set(entry!.contentRect.width));
    observer.observe(host);
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }
  return width;
}

/**
 * Whether a table draws its rows whole, with no columns: on a phone, and where the element is
 * narrower than the `least` its columns need.
 */
export function injectStacked(least: () => number): Signal<boolean> {
  const phone = injectIsPhone();
  const width = injectHostWidth();
  return computed(() => phone() || (width() > 0 && width() < least()));
}

/** Closes what only a phone has when the window is, or grows, larger than one. */
export function closeOffPhone(phone: Signal<boolean>, close: () => void): void {
  effect(() => {
    if (!phone()) untracked(close);
  });
}

/**
 * Whether the sheet with the picked row of a list is open, on a phone. It closes by itself off a
 * phone and when that row leaves the list (`listed`).
 */
export function injectDetailSheet(
  phone: Signal<boolean>,
  pickedId: Signal<string | null>,
  listed: Signal<readonly { id: string }[]>,
): WritableSignal<boolean> {
  const open = signal(false);
  closeOffPhone(phone, () => open.set(false));
  effect(() => {
    const picked = pickedId();
    if (picked && open() && !listed().some(({ id }) => id === picked)) open.set(false);
  });
  return open;
}

/** The user asked for less motion: animations are skipped or made instant. */
export function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia === 'function' && !!matchMedia('(prefers-reduced-motion: reduce)')?.matches
  );
}
