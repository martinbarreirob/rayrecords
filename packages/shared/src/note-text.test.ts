import { describe, expect, it } from 'vitest';
import { joinNoteText, splitNoteText } from './note-text';

describe('the text of a note', () => {
  it('the first line with text is the title and the rest the description', () => {
    expect(splitNoteText('Compra\nleche\npan')).toEqual({ title: 'Compra', body: 'leche\npan' });
    expect(splitNoteText('\n  \n Título \n\n cuerpo ')).toEqual({
      title: 'Título',
      body: 'cuerpo',
    });
    expect(splitNoteText('solo título')).toEqual({ title: 'solo título', body: '' });
    expect(splitNoteText('  ')).toEqual({ title: '', body: '' });
  });

  it('joins them back with nothing left over', () => {
    expect(joinNoteText(' Compra ', 'leche\n')).toBe('Compra\nleche');
    expect(joinNoteText('Compra')).toBe('Compra');
    expect(joinNoteText('', 'sin título')).toBe('sin título');
    expect(joinNoteText(' ', ' ')).toBe('');
  });
});
