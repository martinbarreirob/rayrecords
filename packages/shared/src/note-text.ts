/** A note is one text: its first line is the title and the rest, the description. */

export function splitNoteText(text: string): { title: string; body: string } {
  const trimmed = text.trim();
  const end = trimmed.indexOf('\n');
  if (end === -1) return { title: trimmed, body: '' };
  return { title: trimmed.slice(0, end).trim(), body: trimmed.slice(end + 1).trim() };
}

export function joinNoteText(title: string, body = ''): string {
  return `${title.trim()}\n${body.trim()}`.trim();
}
