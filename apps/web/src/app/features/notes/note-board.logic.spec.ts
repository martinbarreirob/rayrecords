import { DONE_VISIBLE_MS, type NoteCard } from '@rayrecords/shared';
import {
  KEY_STEP,
  arrowMove,
  contains,
  deleteGroupQuestion,
  formatNoteDate,
  idsTouchedBy,
  mergeFinished,
  noteTitle,
  rectBetween,
  removedNotice,
  selectionLabel,
} from './note-board.logic';

const stamp = '2026-11-04T09:00:00.000Z';
const NOW = Date.parse('2026-11-04T12:00:00.000Z');

function card(id: string, doneAt: string | null): NoteCard {
  return {
    id,
    text: id,
    x: 0,
    y: 0,
    w: 280,
    groupId: null,
    doneAt,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

describe('selection marquee', () => {
  it('rectBetween orders the corners even when dragging up and to the left', () => {
    expect(rectBetween({ x: 100, y: 80 }, { x: 40, y: 20 })).toEqual({
      x: 40,
      y: 20,
      w: 60,
      h: 60,
    });
  });

  it('a point on the border is inside', () => {
    const box = { x: 10, y: 10, w: 20, h: 20 };
    expect(contains(box, { x: 30, y: 10 })).toBe(true);
    expect(contains(box, { x: 31, y: 10 })).toBe(false);
  });

  it('idsTouchedBy adds what the marquee touches to what was already selected', () => {
    const items = [
      { id: 'a', rect: { x: 0, y: 0, w: 50, h: 50 } },
      { id: 'b', rect: { x: 300, y: 300, w: 50, h: 50 } },
      { id: 'c', rect: { x: 40, y: 40, w: 50, h: 50 } },
    ];
    const frame = { x: 20, y: 20, w: 40, h: 40 };

    expect([...idsTouchedBy(frame, items)]).toEqual(['a', 'c']);
    expect([...idsTouchedBy(frame, items, new Set(['b']))].sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('mergeFinished', () => {
  const old = new Date(NOW - DONE_VISIBLE_MS - 60_000).toISOString();
  const older = new Date(NOW - DONE_VISIBLE_MS - 3_600_000).toISOString();
  const recent = new Date(NOW - 60_000).toISOString();

  it('merges the server ones with those that just expired, without repeats', () => {
    const fromServer = [card('s1', older), card('s2', old)];
    const inMemory = [
      card('s2', old),
      card('m1', old),
      card('visible', recent),
      card('open', null),
    ];

    const result = mergeFinished(inMemory, fromServer, NOW).map((c) => c.id);

    expect(result.sort()).toEqual(['m1', 's1', 's2']);
  });

  it('sorts from most recent to oldest', () => {
    const result = mergeFinished([], [card('viejo', older), card('nuevo', old)], NOW);

    expect(result.map((c) => c.id)).toEqual(['nuevo', 'viejo']);
  });

  it('with no server response only counts what expired in memory', () => {
    expect(mergeFinished([card('m1', old), card('v', recent)], null, NOW)).toHaveLength(1);
  });
});

describe('texts', () => {
  const listed = { ...card('l', null), listId: 'L', itemId: 'I' };

  it('a note goes by its first line', () => {
    expect(noteTitle({ text: 'Comprar pan\nIntegral' })).toBe('Comprar pan');
    expect(noteTitle({ text: ' ' })).toBe('Nota vacía');
  });

  it('deleting a note that belongs to a list says it is still there', () => {
    const name = () => 'Series';
    expect(removedNotice([card('a', null)], name)).toBe('Nota borrada');
    expect(removedNotice([listed], name)).toBe('Nota borrada; sigue en la lista «Series»');
    expect(removedNotice([listed, card('a', null)], name)).toBe(
      '2 notas borradas; una sigue en su lista',
    );
  });

  it('asks before deleting a group, with what goes with it', () => {
    expect(deleteGroupQuestion('', [])).toBe('Se borrará el grupo, que no tiene notas.');
    expect(deleteGroupQuestion('Casa', [card('a', null)])).toBe(
      'Se borrarán el grupo «Casa» y su nota.',
    );
    expect(deleteGroupQuestion('Casa', [card('a', null), listed])).toBe(
      'Se borrarán el grupo «Casa» y sus 2 notas. Lo que está en una lista sigue en ella.',
    );
  });

  it('agrees the number in «seleccionada(s)»', () => {
    expect(selectionLabel(1)).toBe('1 seleccionada');
    expect(selectionLabel(3)).toBe('3 seleccionadas');
  });

  it('gives the date with a capital initial', () => {
    expect(formatNoteDate(new Date(2026, 10, 4))).toBe('Miércoles, 4 de noviembre');
  });
});

describe('arrowMove', () => {
  const base = { shiftKey: true, altKey: false, ctrlKey: false, metaKey: false };

  it('Shift+arrow moves one step in the arrow direction', () => {
    expect(arrowMove({ ...base, key: 'ArrowLeft' })).toEqual({ x: -KEY_STEP, y: 0 });
    expect(arrowMove({ ...base, key: 'ArrowRight' })).toEqual({ x: KEY_STEP, y: 0 });
    expect(arrowMove({ ...base, key: 'ArrowUp' })).toEqual({ x: 0, y: -KEY_STEP });
    expect(arrowMove({ ...base, key: 'ArrowDown' })).toEqual({ x: 0, y: KEY_STEP });
  });

  it('a bare arrow moves nothing (it scrolls the page)', () => {
    expect(arrowMove({ ...base, shiftKey: false, key: 'ArrowLeft' })).toBeNull();
  });

  it('Alt+arrow belongs to global navigation: not touched, not even with Shift', () => {
    expect(arrowMove({ ...base, shiftKey: false, altKey: true, key: 'ArrowRight' })).toBeNull();
    expect(arrowMove({ ...base, altKey: true, key: 'ArrowLeft' })).toBeNull();
  });

  it('with Ctrl or Meta neither, and other keys are ignored', () => {
    expect(arrowMove({ ...base, ctrlKey: true, key: 'ArrowUp' })).toBeNull();
    expect(arrowMove({ ...base, metaKey: true, key: 'ArrowDown' })).toBeNull();
    expect(arrowMove({ ...base, key: 'a' })).toBeNull();
  });
});
