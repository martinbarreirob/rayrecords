import type { NoteCard } from '@rayrecords/shared';
import { stackMoves, type PlacedCard } from './note-drag';

function placed(id: string, y: number, groupId: string | null = null, at = y): PlacedCard {
  const card = { id, x: 0, y: at, w: 280, groupId } as NoteCard;
  return { card, rect: { x: 0, y, w: 280, h: 50 } };
}

describe('stackMoves', () => {
  const members = [placed('a', 100, 'g', 0), placed('b', 160, 'g', 10)];

  it('a note goes in by the height of its middle, and the ones under it go down', () => {
    expect(stackMoves('g', members, [placed('new', 400)], 150)).toEqual([
      { id: 'new', x: 0, y: 10, groupId: 'g' },
      { id: 'b', x: 0, y: 20, groupId: 'g' },
    ]);
  });

  it('several go in together, in the order they were read', () => {
    const moves = stackMoves('g', members, [placed('low', 500), placed('high', 300)], 999);
    expect(moves.map(({ id, y }) => [id, y])).toEqual([
      ['high', 20],
      ['low', 30],
    ]);
  });

  it('left where it was, nothing is sent', () => {
    expect(stackMoves('g', [members[0]!], [members[1]!], 185)).toEqual([]);
  });
});
