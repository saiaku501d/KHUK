// What of a project the catalog's search looks through (catalog-search.ts); all of it is shown on the project's page.
import { depictedLabels, levelLabels, maxLevelOf, type Channel } from './channels.ts';
import { activityLabels, classification, kindLabels, originLabels, styleLabels, traitLabels } from './classification.ts';
import { materialsOf, materialTitle, type Material } from './materials.ts';
import { danbooruTag } from './addresses.ts';
import { platformName } from './platforms.ts';
import type { SearchTexts } from './catalog-search.ts';

/** What Ukrainians call a platform when its name does not sound as it is written. */
const spoken: Record<string, string> = { youtube: 'Ютуб', facebook: 'Фейсбук', twitter: 'X (Твіттер)' };

/** Parts of addresses that name no one. */
const service = new Set(['en', 'uk', 'user', 'users', 'profile', 'group', 'channel', 'company', 'people', 'share', 'artist', 'artists', 'shop']);
/** «https://bsky.app/profile/name.bsky.social» → «name»: the names in an address, without invitation codes and numbers. */
export function handlesOf(address: string): string[] {
  const url = URL.parse(address);
  if (!url || url.hostname === 'discord.gg' || /^\/(\+|joinchat\/|invite\/)/.test(url.pathname)) return [];
  const tag = danbooruTag(address);
  if (tag) return [tag.replace(/_\(.*\)$/, '')];
  const own = /^(?!www\.)([^.]+)\.[^.]+\.[^.]+$/.exec(url.hostname)?.[1];
  const parts = url.pathname.split('/').map(part => part.replace(/^[@~]/, '').replace(/\.bsky\.social$/, ''));
  return [...(own ? [own] : []), ...parts].filter(part => /^[a-z][\w.-]{2,31}$/i.test(part) && !service.has(part.toLowerCase()));
}

/** `materials`: of all the projects; the ones picked for corners are found by their titles and games («Lona RPG»). `authors`: their names. */
export function searchTexts(channel: Channel, materials: readonly Material[] = [], authors: readonly string[] = []): SearchTexts {
  const full = classification(channel);
  const boldest = maxLevelOf(channel);
  return {
    names: [channel.name, ...(channel.aliases ?? []), ...authors, ...new Set(channel.links.flatMap(link => handlesOf(link.url)))].join(' '),
    about: [
      ...channel.categories, ...full.kinds.map(kind => kindLabels[kind]), ...full.origins.map(origin => originLabels[origin]),
      ...full.styles.map(style => styleLabels[style]), ...full.activities.map(activity => activityLabels[activity]), ...(full.activities.includes('commissions') ? ['комішки commissions'] : []),
      ...full.traits.map(trait => traitLabels[trait]), ...full.tags,
      // «Без відвертого» would answer to «відверте».
      ...(channel.level && channel.level !== 'none' ? [levelLabels[channel.level]] : []), ...(boldest ? [levelLabels[boldest]] : []),
      ...channel.depicted.map(value => depictedLabels[value]),
      ...channel.links.flatMap(link => [platformName(link.platform), spoken[link.platform] ?? '', link.label ?? '']),
      channel.comment ?? '', channel.description ?? '', ...channel.sourceDescriptions.map(item => item.text),
      ...materialsOf([channel], materials.filter(item => item.show === 'corners' && item.project === channel.id)).flatMap(item => [materialTitle(item.title), item.game ?? '']),
    ].filter(Boolean).join(' ').replace(/\s+/g, ' '),
    links: [...new Set([...channel.links.map(link => link.url), channel.commissionsUrl ?? ''].filter(Boolean).map(url => url.replace(/^https?:\/\/(www\.)?/, '').replace(/[/#]+$/, '')))].join(' '),
  };
}
