// The categories and their order live with their meanings in classification.ts (a closed list).
import { categoryDescriptions, categoryOrder } from './classification.ts';

export { categoryDescriptions, categoryOrder };

/**
 * The colour of a category's badge: what the category is about — own work (craft), people in the frame, others' work,
 * or what goes around the content (community). The colours are in src/styles/palettes.css, the same in every palette.
 */
export type CategoryTone = 'craft' | 'people' | 'others' | 'community';
export const categoryTones: Record<string, CategoryTone> = {
  'Анімації': 'craft',
  '3D моделі та анімації': 'craft',
  'Арт': 'craft',
  'Проза': 'craft',
  'Косплей': 'people',
  'Приватне': 'people',
  'Відео': 'people',
  'Огляди': 'craft',
  'Просвіта': 'craft',
  'Переклад': 'others',
  'Новини': 'others',
  'Добірки': 'others',
  'Мерч': 'community',
  'Ініціативи': 'community',
  'Спільнота': 'community',
};
export const categoryTone = (category: string): CategoryTone => categoryTones[category] ?? 'others';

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
