// What the filters offer: the values the given projects have, with labels and counts. The catalog shows every facet; a
// corner (src/lib/corners.ts) only those it names, and in them only the values that tell its projects apart.
import { silentStateLabels } from './activity.ts';
import { facetTitles, type CardFacets, type FacetName } from './catalog-filter.ts';
import { sortCategories } from './categories.ts';
import { depictedLabels, explicitnessLabels, interactionLabels, levelLabels, paywallLabels, privacyLabels } from './channels.ts';
import { activityLabels, kindLabels, originLabels, sourcesLabels, styleLabels, traitLabels } from './classification.ts';
import { platformName, sortLinks } from './platforms.ts';

/** Facets of fixed values: their labels, in this order. */
const fixedLabels: Partial<Record<FacetName, Record<string, string>>> = {
  level: levelLabels,
  maxlevel: levelLabels,
  depicted: depictedLabels,
  interactions: interactionLabels,
  explicitness: explicitnessLabels,
  paywall: paywallLabels,
  privacy: privacyLabels,
  kind: kindLabels,
  origin: originLabels,
  sources: sourcesLabels,
  style: styleLabels,
  activity: activityLabels,
  trait: traitLabels,
  status: silentStateLabels,
};

type TagGroup = { label: string; tags: string[] };
export type FacetValue = { value: string; label: string; count: number; group?: string };
export type FacetGroup = { name: FacetName; title: string; values: FacetValue[] };

/** Values of a facet that occur among the projects, in a stable order. */
export function facetValues(name: FacetName, projects: readonly CardFacets[], tagGroups: readonly TagGroup[]): FacetValue[] {
  const counts = new Map<string, number>();
  for (const facets of projects) for (const value of facets[name]) counts.set(value, (counts.get(value) ?? 0) + 1);
  const fixed = fixedLabels[name];
  const label = (value: string) => {
    if (fixed) return fixed[value] ?? value;
    if (name === 'platform') return platformName(value);
    if (name === 'subscribers') return value.endsWith('+')
      ? `від ${parseInt(value, 10).toLocaleString('uk-UA')}` : `до ${Number(value).toLocaleString('uk-UA')}`;
    return value;
  };
  let values = [...counts.keys()];
  // An author of a single project is no choice: the filter is for those who have several.
  if (name === 'author') values = values.filter(value => counts.get(value)! > 1);
  if (fixed) values = Object.keys(fixed).filter(value => counts.has(value));
  else if (name === 'tag') values = tagGroups.flatMap(group => group.tags).filter(value => counts.has(value));
  else if (name === 'subscribers') values.sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || a.length - b.length);
  else if (name === 'category') values = sortCategories(values);
  else if (name === 'platform') values = sortLinks(values.map(value => ({ platform: value, url: value }))).map(link => link.platform);
  else values.sort((a, b) => (counts.get(b)! - counts.get(a)!) || a.localeCompare(b, 'uk'));
  // Tags keep their groups of the dictionary: the filter shows each group under its own heading.
  const groupOf = (value: string) => name === 'tag' ? tagGroups.find(group => group.tags.includes(value))?.label : undefined;
  return values.map(value => ({ value, label: label(value), count: counts.get(value)!, group: groupOf(value) }));
}

/**
 * The facets of a list, without those that have nothing to choose from. `telling`: a value every project of the list
 * has changes nothing there and is left out (the tag a corner is gathered by).
 */
export function facetGroups(names: readonly FacetName[], projects: readonly CardFacets[], tagGroups: readonly TagGroup[], { telling = false } = {}): FacetGroup[] {
  return names.map(name => ({
    name, title: facetTitles[name],
    values: facetValues(name, projects, tagGroups).filter(item => !telling || item.count < projects.length),
  })).filter(group => group.values.length > 0);
}
