/** Lowercase and accent-free, so "cafe" finds "Café". Zod-free: safe for any module of the web. */
export function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

/** Made once: to make one costs far more than to use it. */
const names = new Intl.Collator('es', { sensitivity: 'base' });

/** Sorts by name the way a person reads a list: accents and capitals do not change the order. */
export function byName(a: { name: string }, b: { name: string }): number {
  return names.compare(a.name, b.name);
}
