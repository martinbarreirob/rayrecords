import { stackY, type NoteCard, type Rect } from '@rayrecords/shared';

/** Rules of dropping notes into a group. All pure functions, no DOM. */

export interface CardMove {
  id: string;
  x: number;
  y: number;
  groupId: string;
}

/** A note and where it is on the canvas. */
export interface PlacedCard {
  card: NoteCard;
  rect: Rect;
}

/**
 * Moves that put `dropped` in the stack of a group: together, among the notes already there
 * (`members`, in the order of the stack), by the height of the middle of the one in the hand
 * (`dropY`). Only the notes that change place are in the result.
 */
export function stackMoves(
  groupId: string,
  members: readonly PlacedCard[],
  dropped: readonly PlacedCard[],
  dropY: number,
): CardMove[] {
  const index = members.filter(({ rect }) => rect.y + rect.h / 2 < dropY).length;
  const inOrder = [...dropped].sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
  return [...members.slice(0, index), ...inOrder, ...members.slice(index)].flatMap(
    ({ card }, position) => {
      const y = stackY(position);
      return card.groupId === groupId && card.y === y ? [] : [{ id: card.id, x: 0, y, groupId }];
    },
  );
}
