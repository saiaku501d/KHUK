// Filters and sorting of the catalog page. The same functions run in the browser (the page's script) and in tests.

/** Facets of the catalog: within one facet the chosen values widen (OR), between facets they narrow (AND). */
export const facetNames = ['category', 'subcategory', 'platform', 'subscribers', 'explicitness', 'format', 'level'] as const;
export type FacetName = typeof facetNames[number];

export type CardFacets = Record<FacetName, string[]>;
export type Selection = Partial<Record<FacetName, string[]>>;

export type CatalogItem = {
  facets: CardFacets;
  /** Lowercased name, category, comment and links for the search box. */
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

export const normalizeSearch = (text: string) => text.toLocaleLowerCase('uk-UA').replace(/\s+/g, ' ').trim();

/** Whether an item passes the chosen facets and every word of the search. */
export function matches(item: CatalogItem, selection: Selection, query = '') {
  for (const name of facetNames) {
    const chosen = selection[name];
    if (chosen?.length && !chosen.some(value => item.facets[name].includes(value))) return false;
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

/** The selection and search in the page address: «?category=Арт&category=Косплей&q=фурі&sort=name». */
export function readQuery(params: URLSearchParams) {
  const selection: Selection = {};
  for (const name of facetNames) {
    const values = params.getAll(name).filter(Boolean);
    if (values.length) selection[name] = values;
  }
  return { selection, query: params.get('q') ?? '', sort: getSort(params.get('sort')) };
}

export function writeQuery(selection: Selection, query: string, sort: SortKey) {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  for (const name of facetNames) for (const value of selection[name] ?? []) params.append(name, value);
  if (sort !== defaultSort) params.set('sort', sort);
  return params;
}
