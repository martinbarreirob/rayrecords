import { holdPageZoom } from './page-zoom';

describe('holdPageZoom', () => {
  const page = (content?: string) => {
    const doc = document.implementation.createHTMLDocument();
    if (content) doc.head.innerHTML = `<meta name="viewport" content="${content}">`;
    return doc;
  };
  const viewport = (doc: Document) =>
    doc.querySelector<HTMLMetaElement>('meta[name="viewport"]')?.content;

  it('holds the zoom once, however many times it is asked, and gives it back', () => {
    const doc = page('width=device-width, initial-scale=1');
    holdPageZoom(doc, true);
    holdPageZoom(doc, true);
    expect(viewport(doc)).toBe('width=device-width, initial-scale=1, maximum-scale=1');
    expect(doc.documentElement.classList).toContain('zoom-held');

    holdPageZoom(doc, false);
    expect(viewport(doc)).toBe('width=device-width, initial-scale=1');
    expect(doc.documentElement.classList).not.toContain('zoom-held');
  });

  it('does without a viewport', () => {
    const doc = page();
    holdPageZoom(doc, true);
    expect(viewport(doc)).toBeUndefined();
  });
});
