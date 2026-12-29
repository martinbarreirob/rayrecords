/** "Películas de 2024!" -> "peliculas-de-2024". Used for list slugs. */
export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}

/** An id out of a name that is not `taken`: with a number when it is, and `fallback` without letters. */
export function freeSlug(name: string, fallback: string, taken: (id: string) => boolean): string {
  const base = slugify(name).slice(0, 50) || fallback;
  let id = base;
  for (let n = 2; taken(id); n++) id = `${base}-${n}`;
  return id;
}
