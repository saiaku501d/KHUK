/**
 * The order of categories on the categories page and the home page: by how unique the content is, not by size.
 * First what the authors make themselves (writing, drawing, animation, 3D, cosplay, their own photos and videos),
 * then work on others' works (translations), then commerce and communities, and reposts of others' content last.
 * A category missing here goes after these, the larger first: a new category of the form is placed here on purpose.
 */
export const categoryOrder = [
  'Проза',
  'Арт',
  'Анімації',
  '3D моделі та анімації',
  'Косплей',
  'Приватне',
  'Авторське',
  'Відео',
  'Ігрова тематика',
  'Переклад',
  'Мерч',
  'Спільнота',
  'Публікація (чужого) контенту',
];

/** Sorts categories by categoryOrder; unknown ones after, by their number of channels, then by name. */
export function compareCategories(counts: ReadonlyMap<string, number>) {
  const rank = (category: string) => {
    const index = categoryOrder.indexOf(category);
    return index < 0 ? categoryOrder.length : index;
  };
  return (a: string, b: string) => rank(a) - rank(b) || (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b, 'uk');
}
