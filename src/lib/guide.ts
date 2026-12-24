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
    { id: 'what', title: 'Що це за проєкт', note: 'Категорія — головне про проєкт; їх може бути кілька. Чимало решти позначок випливає з неї: «Арт» — це вже «Мальоване» й «Власне».', lists: [
      list('category', 'Проєкт показується в кожній своїй категорії.', Object.fromEntries(categoryOrder.map(name => [name, name])), categoryDescriptions),
      list('kind', 'Що саме публікує; можна кілька.', kindLabels, kindDescriptions),
      list('style', 'Обидва, якщо є і те, і те.', styleLabels, styleDescriptions),
      list('origin', 'Обидва, якщо є і те, і те.', originLabels, originDescriptions),
      list('sources', 'Лише для чужого вмісту.', sourcesLabels, sourcesDescriptions),
      list('activity', 'Що проєкт робить, крім самого вмісту; можна кілька.', activityLabels, activityDescriptions),
      list('trait', 'Додаткові позначки.', traitLabels, traitDescriptions),
    ] },
    { id: 'explicit', title: 'Наскільки відверто й хто зображений', note: 'Рівень каже, чого чекати зазвичай, «Найвідвертіше» — на що можна натрапити.', lists: [
      list('level', levelNote, levelLabels, levelDescriptions),
      list('maxlevel', `${maxLevelNote} Не нижче за рівень відвертості.`, Object.fromEntries(maxLevelOrder.map(level => [level, levelLabels[level]])), levelDescriptions),
      list('explicitness', 'Скільки відвертого поміж усього вмісту.', explicitnessLabels, explicitnessDescriptions),
      list('paywall', 'Донати, замовлення й мерч платним доступом не вважаються.', paywallLabels, paywallDescriptions),
      list('privacy', 'Рахується з позначок окремих посилань.', privacyLabels, privacyDescriptions),
      list('depicted', 'Можна кілька. Лише про еротичні й відверті зображення: коли людина просто розповідає на камеру (просвіта, огляди), поле порожнє, а про ведучого каже «Автор у кадрі».', depictedLabels, depictedDescriptions),
      list('interactions', 'Можна кілька. Ч — чоловік, Ж — жінка. Як і «Хто зображений», лише про еротичні й відверті зображення.', interactionLabels, interactionDescriptions),
    ] },
    { id: 'tags', title: 'Теги', note: 'Тег ставлять, коли тема помітна в проєкті, а не через поодинокі дописи. В оглядачів теги, стиль, рівень і «Хто зображений» — про те, що регулярно показує сам канал, а не про окрему гру чи аніме, про які він розповідає; коли цього не видно, поле лишають порожнім.', lists: tagGroups.map(group => ({
      id: `tag-${group.id}`, facet: 'tag' as const, title: group.label, note: group.description ?? '',
      values: group.tags.map(tag => ({ value: tag, label: tag, description: group.descriptions?.[tag] ?? '' })),
    })) },
    { id: 'state', title: 'Стан проєкту', note: 'Рахується сам за останнім дописом; часом його ставить редактор.', lists: [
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
