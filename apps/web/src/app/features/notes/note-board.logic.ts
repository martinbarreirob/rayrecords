import {
  closer,
  formatDuration,
  isVisible,
  remainingMs,
  splitNoteText,
  type NoteCard,
  type Point,
  type Rect,
} from '@rayrecords/shared';
import { capital } from '../../core/day-labels';
import { countLabel } from '../../core/format';

/** Pure logic of the notes screen (no DOM or Angular), so it can be tested on its own. */

/** What a note is called where only one line fits. */
export function noteTitle(card: Pick<NoteCard, 'text'>): string {
  return splitNoteText(card.text).title || 'Nota vacía';
}

/** «Hecha · se oculta en 21 h», on a done note that is still shown. */
export function doneCaption(doneAt: string, now: number): string {
  return `Hecha · se oculta en ${formatDuration(remainingMs(doneAt, now))}`;
}

/** What deleting notes says: the ones that belong to a list are still there. */
export function removedNotice(
  cards: readonly NoteCard[],
  listName: (card: NoteCard) => string | undefined,
): string {
  const kept = cards.filter((card) => card.itemId !== undefined);
  const [first] = kept;
  if (cards.length === 1) {
    if (!first) return 'Nota borrada';
    const name = listName(first);
    return `Nota borrada; sigue en ${name ? `la lista «${name}»` : 'su lista'}`;
  }
  const text = `${cards.length} notas borradas`;
  if (!first) return text;
  return `${text}; ${kept.length === 1 ? 'una sigue en su lista' : `${kept.length} siguen en su lista`}`;
}

/** Is the point in the rectangle, its border included? */
export function contains(r: Rect, { x, y }: Point): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

/** Rectangle between two points, whichever order they come in (for the selection marquee). */
export function rectBetween(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
}

/** Ids of the rectangles the marquee touches, added to those already selected. */
export function idsTouchedBy(
  frame: Rect,
  items: readonly { id: string; rect: Rect }[],
  base: ReadonlySet<string> = new Set(),
): Set<string> {
  const result = new Set(base);
  for (const item of items) if (closer(frame, item.rect, 0, 0)) result.add(item.id);
  return result;
}

/**
 * "Finished" cards: those no longer shown on the canvas (done more than 24 h ago). Merges those
 * requested from the server with those that just expired in memory, without repeats, most recent first.
 */
export function mergeFinished(
  cards: readonly NoteCard[],
  fromServer: readonly NoteCard[] | null,
  now: number,
): NoteCard[] {
  const byId = new Map<string, NoteCard>();
  for (const card of fromServer ?? []) byId.set(card.id, card);
  for (const card of cards) {
    if (card.doneAt !== null && !isVisible(card.doneAt, now)) byId.set(card.id, card);
  }
  return [...byId.values()].sort((a, b) => Date.parse(b.doneAt ?? '') - Date.parse(a.doneAt ?? ''));
}

export function selectionLabel(count: number): string {
  return countLabel(count, 'seleccionada', 'seleccionadas');
}

const dayFormat = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/** «Miércoles, 4 de noviembre». */
export function formatNoteDate(date: Date): string {
  const text = dayFormat.format(date);
  return capital(text);
}

const stampFormat = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/** «3 nov, 10:42». */
export function formatStamp(iso: string): string {
  return stampFormat.format(new Date(iso));
}

/** Keyboard move step, in px. */
export const KEY_STEP = 16;

/**
 * Offset for an arrow key press that moves the selected cards: only Shift+arrow. Alt+arrow is global
 * navigation between sections and Ctrl/Meta+Shift+arrow selects text, so with either nothing moves
 * (and the screen must not cancel the key press).
 */
export function arrowMove(event: {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}): Point | null {
  if (!event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return null;
  switch (event.key) {
    case 'ArrowLeft':
      return { x: -KEY_STEP, y: 0 };
    case 'ArrowRight':
      return { x: KEY_STEP, y: 0 };
    case 'ArrowUp':
      return { x: 0, y: -KEY_STEP };
    case 'ArrowDown':
      return { x: 0, y: KEY_STEP };
    default:
      return null;
  }
}

/** What is asked before deleting a group with its notes. */
export function deleteGroupQuestion(title: string, cards: readonly NoteCard[]): string {
  const name = title ? `el grupo «${title}»` : 'el grupo';
  if (cards.length === 0) return `Se borrará ${name}, que no tiene notas.`;
  const notes = cards.length === 1 ? 'su nota' : `sus ${cards.length} notas`;
  const listed = cards.some((card) => card.itemId !== undefined);
  return `Se borrarán ${name} y ${notes}.${listed ? ' Lo que está en una lista sigue en ella.' : ''}`;
}
