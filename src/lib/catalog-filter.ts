// Filters and sorting of the catalog page. The same functions run in the browser (the page's script) and in tests.
import { normalizeSearch, parseSearch, searchRank, type SearchIndex } from './catalog-search.ts';

/**
 * Facets of the catalog. A value goes round off → ✓ include → ✕ exclude → off (as in the KKHUI catalog). Within one
 * facet the ✓ values widen (any of them) and every ✕ value is left out; the facets apply together.
 */
export const facetNames = [
  // What a visitor chooses by: who it is, what is there, how explicit, about what.
  'category', 'kind', 'style', 'level', 'depicted', 'tag',
  // To make it more exact.
  'activity', 'interactions', 'origin', 'platform', 'maxlevel', 'explicitness', 'paywall', 'status',
  // Rarely needed.
  'trait', 'sources', 'subscribers', 'privacy', 'author',
] as const;
export type FacetName = typeof facetNames[number];
/** The groups of the catalog's column that are open from the start; the rest unfold when asked or when something in them is chosen. */
export const openFacets: readonly FacetName[] = ['category', 'kind', 'style', 'level', 'depicted', 'tag'];

export const facetTitles: Record<FacetName, string> = {
  category: 'Категорія',
  kind: 'Вид вмісту',
  origin: 'Походження',
  sources: 'Джерела чужого',
  style: 'Стиль',
  activity: 'Діяльність',
  trait: 'Особливості',
  tag: 'Теги',
  platform: 'Платформа',
  subscribers: 'Підписників',
  level: 'Рівень відвертості',
  maxlevel: 'Найвідвертіше',
  depicted: 'Хто зображений',
  interactions: 'Взаємодії',
  explicitness: 'Частка відвертого',
  paywall: 'Платний доступ',
  privacy: 'Приватність',
  status: 'Стан',
  author: 'Автор',
};

export type CardFacets = Record<FacetName, string[]>;
export type FilterState = '' | 'include' | 'exclude';
export const filterStates: FilterState[] = ['', 'include', 'exclude'];
/** The state after a click on a value. */
export const nextState = (state: FilterState): FilterState => filterStates[(filterStates.indexOf(state) + 1) % filterStates.length];

export type Selection = {
  include: Partial<Record<FacetName, string[]>>;
  exclude: Partial<Record<FacetName, string[]>>;
};
export const emptySelection = (): Selection => ({ include: {}, exclude: {} });

export type CatalogItem = {
  facets: CardFacets;
  /** What the search looks through (searchIndex of catalog-search.ts); read only when something is searched. */
  search: SearchIndex;
  name: string;
  updated: string;
  subscribers: number;
};

export const sortOptions = {
  updated: 'Спершу нові',
  name: 'За назвою',
  'subscribers-desc': 'Спершу більші',
  'subscribers-asc': 'Спершу менші',
} as const;
export type SortKey = keyof typeof sortOptions;
export const defaultSort: SortKey = 'updated';
/** What the default order is called while something is searched. */
export const foundSortLabel = 'Спершу збіг у назві';

/** A name for sorting: by its first letter or digit, not by an emoji or a quote before it. */
export const sortName = (name: string) => normalizeSearch(name).replace(/^[^\p{L}\p{N}]+(?=.*[\p{L}\p{N}])/u, '');

/** Whether an item passes the chosen facets. */
export function matches(item: Pick<CatalogItem, 'facets'>, selection: Selection) {
  for (const name of facetNames) {
    const own = item.facets[name];
    const wanted = selection.include[name];
    if (wanted?.length && !wanted.some(value => own.includes(value))) return false;
    if (selection.exclude[name]?.some(value => own.includes(value))) return false;
  }
  return true;
}

/**
 * The items that pass the facets and the search, in the chosen order. In the default order a search puts the projects
 * found by their names first; an order chosen by the visitor is kept as it is.
 */
export function findItems<T extends CatalogItem>(items: readonly T[], selection: Selection, query: string, sort: SortKey): T[] {
  const terms = parseSearch(query);
  const compare = compareItems(sort);
  return items.filter(item => matches(item, selection))
    .map(item => ({ item, rank: terms.length ? searchRank(item.search, terms) : 0 }))
    .filter((found): found is { item: T; rank: number } => found.rank !== null)
    .sort((a, b) => (sort === defaultSort ? a.rank - b.rank : 0) || compare(a.item, b.item))
    .map(found => found.item);
}

export function getSort(value: string | null | undefined): SortKey {
  return value && Object.hasOwn(sortOptions, value) ? value as SortKey : defaultSort;
}

/** Comparator of the chosen order; ties go by name, so the order never jumps. */
type Sorted = Pick<CatalogItem, 'name' | 'updated' | 'subscribers'>;
export function compareItems(sort: SortKey) {
  const byName = (a: Sorted, b: Sorted) => a.name.localeCompare(b.name, 'uk');
  return (a: Sorted, b: Sorted) => {
    switch (sort) {
      case 'name': return byName(a, b);
      // Channels without a known size go last in both directions.
      case 'subscribers-desc': return (b.subscribers || -1) - (a.subscribers || -1) || byName(a, b);
      case 'subscribers-asc': return (a.subscribers || Infinity) - (b.subscribers || Infinity) || byName(a, b);
      default: return b.updated.localeCompare(a.updated) || byName(a, b);
    }
  };
}

/** Cards on one page: whole rows on a desktop (5 in a row at full width) and on a phone (2). */
export const pageSize = 30;
export const pageCount = (found: number) => Math.max(1, Math.ceil(found / pageSize));

/** The page numbers to show, always in as many places, so the buttons stay under the pointer; null — «…» for the skipped ones. */
export function pageNumbers(page: number, pages: number): (number | null)[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, index) => index + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, null, pages];
  if (page > pages - 4) return [1, null, pages - 4, pages - 3, pages - 2, pages - 1, pages];
  return [1, null, page - 1, page, page + 1, null, pages];
}

/**
 * The selection and search in the page address: «name=value» for ✓, «not-name=value» for ✕, e.g.
 * «?category=Арт&not-platform=instagram&q=фурі&sort=name&page=2». `usual` — what a list leaves out until asked otherwise: the
 * address does not repeat it, and says «all=1» when the visitor has taken it back.
 */
export function readQuery(params: URLSearchParams, usual: Selection['exclude'] = {}) {
  const selection = emptySelection();
  for (const name of facetNames) {
    const include = params.getAll(name).filter(Boolean);
    const left = params.has('all') ? [] : usual[name] ?? [];
    const exclude = [...new Set([...params.getAll(`not-${name}`), ...left])].filter(value => value && !include.includes(value));
    if (include.length) selection.include[name] = include;
    if (exclude.length) selection.exclude[name] = exclude;
  }
  return { selection, query: params.get('q') ?? '', sort: getSort(params.get('sort')), page: Math.max(1, Math.trunc(Number(params.get('page'))) || 1) };
}

export function writeQuery(selection: Selection, query: string, sort: SortKey, page = 1, usual: Selection['exclude'] = {}) {
  const params = new URLSearchParams();
  const asUsual = facetNames.every(name => (usual[name] ?? []).every(value => selection.exclude[name]?.includes(value) || selection.include[name]?.includes(value)));
  if (query.trim()) params.set('q', query.trim());
  for (const name of facetNames) {
    for (const value of selection.include[name] ?? []) params.append(name, value);
    for (const value of selection.exclude[name] ?? []) if (!asUsual || !usual[name]?.includes(value)) params.append(`not-${name}`, value);
  }
  if (!asUsual) params.set('all', '1');
  if (sort !== defaultSort) params.set('sort', sort);
  if (page > 1) params.set('page', String(page));
  return params;
}

/**
 * The query as people read it: Ukrainian letters stay letters («?category=Арт&tag=Фурі»), only the characters that
 * would break the address are encoded. Browsers and messengers open such a link as is. The address bar's own copy
 * turns every letter into %D0%…, hence the catalog's «Скопіювати посилання».
 */
export function readableQuery(params: URLSearchParams) {
  const encode = (text: string) => text.replace(/[%&=#+?\s]/g, ch => encodeURIComponent(ch));
  return [...params].map(([key, value]) => `${encode(key)}=${encode(value)}`).join('&');
}
