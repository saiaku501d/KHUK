/**
 * The order of categories on the categories page, the home page and in a channel's list of categories, as the owner
 * set it: animation, 3D, art and authors' own work first, then the rest from the most unique content to the least
 * (writing, cosplay, private photos and videos, games, translations, merch, communities, reposts of others' content).
 * A category missing here goes after these, the larger first: a new category of the form is placed here on purpose.
 */
export const categoryOrder = [
  'Анімації',
  '3D моделі та анімації',
  'Арт',
  'Авторське',
  'Проза',
  'Косплей',
  'Приватне',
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

/**
 * A channel's own categories in the order of categoryOrder, unknown ones after by name: the order they are stored and
 * shown in (validate-data checks it), so a channel has no «main» category and the categories page counts it in each.
 */
export function sortCategories(categories: readonly string[]) {
  return [...categories].sort(compareCategories(new Map()));
}
