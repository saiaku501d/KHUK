// The guide of marks (/guide/): every list of values a project is described with, each value with its explanation. The
// labels and explanations are those the filters, the pages and the panel use, so the guide never says otherwise.
import { inactiveMonths, quietMonths, silentStateLabels } from './activity.ts';
import { facetTitles, type FacetName } from './catalog-filter.ts';
import { categoryDescriptions, categoryOrder } from './categories.ts';
import {
  depictedDescriptions, depictedLabels, explicitnessDescriptions, explicitnessLabels, interactionDescriptions, interactionLabels, levelDescriptions,
  levelLabels, levelNote, maxLevelNote, maxLevelOrder, paywallDescriptions, paywallLabels, privacyDescriptions, privacyLabels,
} from './channels.ts';
import {
  activityDescriptions, activityLabels, kindDescriptions, kindLabels, originDescriptions, originLabels, sourcesDescriptions, sourcesLabels, styleDescriptions,
  styleLabels, traitDescriptions, traitLabels,
} from './classification.ts';

/** A group of the dictionary src/data/tags.json: every tag of `tags` has its line in `descriptions`. */
export type TagGroup = { id: string; label: string; description?: string; tags: string[]; descriptions?: Partial<Record<string, string>> };
export type GuideValue = { value: string; label: string; description: string };
export type GuideList = { id: string; facet: FacetName; title: string; note: string; values: GuideValue[] };
export type GuidePart = { id: string; title: string; note: string; lists: GuideList[] };

const list = (facet: FacetName, note: string, labels: Record<string, string>, descriptions: Partial<Record<string, string>>): GuideList => ({
  id: facet, facet, title: facetTitles[facet], note,
  values: Object.entries(labels).map(([value, label]) => ({ value, label, description: descriptions[value] ?? '' })),
});

export function guideParts(tagGroups: readonly TagGroup[]): GuidePart[] {
  return [
    { id: 'what', title: 'Що це за проєкт', note: 'Категорія — головне про проєкт; їх може бути кілька. З неї випливає частина решти позначок: «Арт» — це вже «Мальоване» й «Власне».', lists: [
      list('category', '', Object.fromEntries(categoryOrder.map(name => [name, name])), categoryDescriptions),
      list('kind', 'Що саме публікує; можна кілька.', kindLabels, kindDescriptions),
      list('style', 'Обидва, якщо є і те, і те.', styleLabels, styleDescriptions),
      list('origin', 'Обидва, якщо є і те, і те.', originLabels, originDescriptions),
      list('sources', 'Лише для чужого вмісту.', sourcesLabels, sourcesDescriptions),
      list('activity', 'Що проєкт робить, крім самого вмісту; можна кілька.', activityLabels, activityDescriptions),
      list('trait', '', traitLabels, traitDescriptions),
    ] },
    { id: 'explicit', title: 'Наскільки відверто й хто в кадрі', note: 'Рівень каже, чого чекати зазвичай, «Найвідвертіше» — на що можна натрапити.', lists: [
      list('level', `${levelNote} Береться те, що видно на сторінках, а не тема: перелік хтивих ігор без зображень — «Без відвертого».`, levelLabels, levelDescriptions),
      list('maxlevel', `${maxLevelNote} Не нижче за рівень відвертості.`, Object.fromEntries(maxLevelOrder.map(level => [level, levelLabels[level]])), levelDescriptions),
      list('explicitness', 'Скільки відвертого поміж усього вмісту. За рівня «Без відвертого» не вказується.', explicitnessLabels, explicitnessDescriptions),
      list('paywall', 'Донати, замовлення й мерч платним доступом не вважаються.', paywallLabels, paywallDescriptions),
      list('privacy', 'Визначається за окремими посиланнями проєкту.', privacyLabels, privacyDescriptions),
      list('depicted', 'На кому зосереджено кадр, а не всі, хто в ньому є: партнер без обличчя, обрізаний кадром чи такий, якого легко замінити будь-ким, не рахується. Лише про еротичні й відверті зображення; можна кілька. Ведучого, який просто розповідає на камеру, позначає «Автор у кадрі».', depictedLabels, depictedDescriptions),
      list('interactions', 'Що відбувається в кадрі, хай на кому він зосереджений. Ч — чоловік чи фембой, Ж — жінка чи фута. Теж лише про еротичні й відверті зображення; можна кілька.', interactionLabels, interactionDescriptions),
    ] },
    { id: 'tags', title: 'Теги', note: 'Тег означає помітну тему проєкту, а не поодинокі дописи. В оглядачів теги, стиль, рівень і «У центрі уваги» описують сам канал, а не окремі ігри чи аніме, про які він розповідає.', lists: tagGroups.map(group => ({
      id: `tag-${group.id}`, facet: 'tag' as const, title: group.label, note: group.description ?? '',
      values: group.tags.map(tag => ({ value: tag, label: tag, description: group.descriptions?.[tag] ?? '' })),
    })) },
    { id: 'state', title: 'Стан проєкту', note: 'Визначається за датою останнього допису або вручну.', lists: [
      list('status', '', silentStateLabels, {
        quiet: `Без нових дописів понад ${quietMonths} місяці.`,
        inactive: `Без нових дописів понад ${inactiveMonths} місяців, або відомо, що проєкт зупинено.`,
      }),
    ] },
  ];
}

/** The explanation of a filter's value, for its hint; empty for the facets the guide does not list. */
export function guideHints(tagGroups: readonly TagGroup[]) {
  const hints = new Map(guideParts(tagGroups).flatMap(part => part.lists).flatMap(({ facet, values }) => values.map(item => [`${facet}=${item.value}`, item.description] as const)));
  return (facet: FacetName, value: string) => hints.get(`${facet}=${value}`) ?? '';
}
