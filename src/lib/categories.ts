// The categories and their order live with their meanings in classification.ts (a closed list).
import { categoryOrder } from './classification.ts';

export { categoryOrder };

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
