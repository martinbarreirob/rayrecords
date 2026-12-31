/** The class of the page that is not zoomed in; `_base.scss` says which gestures it still takes. */
const HELD = 'zoom-held';

/**
 * Keeps the page at its size on a phone. A pinch, or a double tap, stays when a sheet opens: it is
 * drawn for the whole screen, so it shows cut on one side and moves sideways under the finger.
 * Android listens to the viewport and iOS only to the gestures the page takes; taking the zoom away
 * also puts back a page that was already zoomed in.
 */
export function holdPageZoom(doc: Document, held: boolean): void {
  doc.documentElement.classList.toggle(HELD, held);
  const viewport = doc.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!viewport) return;
  const rest = viewport.content
    .split(/\s*,\s*/)
    .filter((part) => !part.startsWith('maximum-scale'));
  viewport.content = [...rest, ...(held ? ['maximum-scale=1'] : [])].join(', ');
}
