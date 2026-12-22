// Filters and sorting of the catalog page. The same functions run in the browser (the page's script) and in tests.

/**
 * Facets of the catalog. A value goes round off → ✓ include → ✕ exclude → off (as in the KKHUI catalog). Within one
 * facet the ✓ values widen (any of them) and every ✕ value is left out; the facets apply together.
 */
export const facetNames = [
  'category', 'kind', 'origin', 'sources', 'style', 'activity', 'trait', 'tag', 'platform', 'subscribers', 'level', 'maxlevel', 'depicted', 'interactions',
  'explicitness', 'paywall', 'privacy', 'status',
] as const;
export type FacetName = typeof facetNames[number];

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
  /** Lowercased name, categories, comment and links for the search box. */
  search: string;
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

/** «𝕿𝖍𝖊» and other decorative letters are searched as plain ones (NFKC). */
export const normalizeSearch = (text: string) => text.normalize('NFKC').toLocaleLowerCase('uk-UA').replace(/\s+/g, ' ').trim();

/** A name for sorting: by its first letter or digit, not by an emoji or a quote before it. */
export const sortName = (name: string) => normalizeSearch(name).replace(/^[^\p{L}\p{N}]+(?=.*[\p{L}\p{N}])/u, '');

/** Whether an item passes the chosen facets and every word of the search. */
export function matches(item: CatalogItem, selection: Selection, query = '') {
  for (const name of facetNames) {
    const own = item.facets[name];
    const wanted = selection.include[name];
    if (wanted?.length && !wanted.some(value => own.includes(value))) return false;
    if (selection.exclude[name]?.some(value => own.includes(value))) return false;
  }
  const words = normalizeSearch(query).split(' ').filter(Boolean);
  return words.every(word => item.search.includes(word));
}

export function getSort(value: string | null | undefined): SortKey {
  return value && Object.hasOwn(sortOptions, value) ? value as SortKey : defaultSort;
}

/** Comparator of the chosen order; ties go by name, so the order never jumps. */
export function compareItems(sort: SortKey) {
  const byName = (a: CatalogItem, b: CatalogItem) => a.name.localeCompare(b.name, 'uk');
  return (a: CatalogItem, b: CatalogItem) => {
    switch (sort) {
      case 'name': return byName(a, b);
      // Channels without a known size go last in both directions.
      case 'subscribers-desc': return (b.subscribers || -1) - (a.subscribers || -1) || byName(a, b);
      case 'subscribers-asc': return (a.subscribers || Infinity) - (b.subscribers || Infinity) || byName(a, b);
      default: return b.updated.localeCompare(a.updated) || byName(a, b);
    }
  };
}

/**
 * The selection and search in the page address: «name=value» for ✓, «not-name=value» for ✕, e.g.
 * «?category=Арт&not-platform=instagram&q=фурі&sort=name».
 */
export function readQuery(params: URLSearchParams) {
  const selection = emptySelection();
  for (const name of facetNames) {
    const include = params.getAll(name).filter(Boolean);
    const exclude = params.getAll(`not-${name}`).filter(value => value && !include.includes(value));
    if (include.length) selection.include[name] = include;
    if (exclude.length) selection.exclude[name] = exclude;
  }
  return { selection, query: params.get('q') ?? '', sort: getSort(params.get('sort')) };
}

export function writeQuery(selection: Selection, query: string, sort: SortKey) {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  for (const name of facetNames) {
    for (const value of selection.include[name] ?? []) params.append(name, value);
    for (const value of selection.exclude[name] ?? []) params.append(`not-${name}`, value);
  }
  if (sort !== defaultSort) params.set('sort', sort);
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
