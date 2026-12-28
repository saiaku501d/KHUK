// The old classification of the sheet and of channels.json before 21.12.2026 (one category, a subcategory, formats and
// tags of origin and activity) in the model of src/lib/classification.ts. Used by the migration
// (scripts/migrations/2026-12-21-classification.mjs) and by the import of the sheet, whose form still asks the old way.
import { activities, categoryOrder, kinds, styles, withoutImplied } from '../../src/lib/classification.ts';

/** The form's formats → kinds of content; «Косплей» is a theme, not a kind: photos with the tag. */
export const formatKinds = { 'Фото': ['photo'], 'Фотографії': ['photo'], 'Відео': ['video'], 'Арт': ['drawn'], 'Ґіф': ['gif'], 'Косплей': ['photo'] };
export const formatTags = { 'Косплей': ['Косплей'] };

/** The form's subcategories → styles; «Справжнє життя» and «Аніме та подібне» are the old names, «Суміш» is both. */
export const subcategoryStyles = {
  'Справжнє життя': ['real'], 'Реальне': ['real'], 'Аніме та подібне': ['anime'], 'Стилізоване': ['anime'], 'Суміш': ['real', 'anime'],
};

/** Categories whose name changed: the form's → ours. */
export const renamedCategories = { 'Публікація (чужого) контенту': 'Добірки' };

/** Categories that are gone: «Авторське» says only «own» (the content is marked by kind); «Ігрова тематика» is a theme, «Спільнота» — a chat. */
export const goneCategories = { 'Авторське': { origin: 'own' }, 'Ігрова тематика': { tags: ['Ігри'] }, 'Спільнота': { activities: ['community'] } };

/** Tags that became values of the other axes, and what they bring. */
export const tagMoves = {
  'Із джерелами': { sources: 'with' },
  'Без джерел': { sources: 'without' },
  'ШІ-генерація': { ai: true },
  'Переклади': { activities: ['translations'] },
  'Офіційний канал проєкту': { activities: ['official'] },
  'Чат': { activities: ['community'] },
  'Просвітництво': { activities: ['education'] },
  'Заходи': { activities: ['events'] },
  'Продаж костюмів': { activities: ['merch'], tags: ['Косплей'] },
  'Огляди ігор': { activities: ['reviews'], tags: ['Ігри'] },
  'Огляди аніме': { activities: ['reviews'], tags: ['Аніме й манґа'] },
  'Аніме': { tags: ['Аніме й манґа'] },
  'Новини': { activities: ['news'] },
  'Блог': { activities: ['blog'] },
  'Стріми': { activities: ['streams'] },
};

/**
 * One record of the old model in the new one. `old`: categories (or the sheet's one category), subcategory, format,
 * tags; `dictionary` is the tag names of src/data/tags.json in their order. Unknown formats and subcategories are
 * returned in `unmapped` for the caller to report; values the categories already mean are not stored.
 */
export function fromLegacy({ categories = [], subcategory = null, format = [], tags = [] }, dictionary) {
  const unmapped = [];
  const next = {
    categories: [], kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [], tags: [],
  };
  const addTags = list => next.tags.push(...list);
  for (const name of categories) {
    const category = renamedCategories[name] ?? name;
    if (categoryOrder.includes(category)) next.categories.push(category);
    else if (goneCategories[category]) {
      next.origin ??= goneCategories[category].origin ?? null;
      addTags(goneCategories[category].tags ?? []);
      next.activities.push(...(goneCategories[category].activities ?? []));
    } else unmapped.push(`категорія «${category}»`);
  }
  for (const value of format) {
    if (!formatKinds[value]) { unmapped.push(`формат «${value}»`); continue; }
    next.kinds.push(...formatKinds[value]);
    addTags(formatTags[value] ?? []);
  }
  if (subcategory) {
    if (subcategoryStyles[subcategory]) next.styles = [...subcategoryStyles[subcategory]];
    else unmapped.push(`підкатегорія «${subcategory}»`);
  }
  for (const tag of tags) {
    const move = tagMoves[tag];
    if (!move) { addTags([tag]); continue; }
    if (move.sources) next.sources = move.sources;
    if (move.ai) next.ai = true;
    next.activities.push(...(move.activities ?? []));
    addTags(move.tags ?? []);
  }
  // Stored in the order of their lists, as the check wants them.
  next.kinds = kinds.filter(kind => next.kinds.includes(kind));
  next.styles = styles.filter(style => next.styles.includes(style));
  next.activities = activities.filter(activity => next.activities.includes(activity));
  for (const tag of new Set(next.tags)) if (!dictionary.includes(tag)) unmapped.push(`тег «${tag}»`);
  next.tags = dictionary.filter(tag => next.tags.includes(tag));
  return { ...withoutImplied(next), unmapped };
}
