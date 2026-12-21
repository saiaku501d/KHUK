// One-time: the classification of docs/classification.md. In channels.json `subcategory` and `format` give way to the
// axes of src/lib/classification.ts (kinds, origin, sources, ai, style, selfDepicted, activities), tags of origin and
// activity become values of those axes, «Авторське» and «Ігрова тематика» stop being categories; values the categories
// already mean are not stored. In tags.json the groups «Походження контенту» and «Діяльність каналу» go, «Новини»,
// «Блог», «Стріми» leave «Не лише відверте» (activities now), «Аніме-фігурки» and the new «Косплей» join «Тематика».
// `updatedAt` stays. Run: node scripts/migrations/2026-12-21-classification.mjs. It refuses to run twice.
import { readFile, writeFile } from 'node:fs/promises';
import { fromLegacy, tagMoves } from '../lib/legacy-classification.mjs';

const channelsFile = new URL('../../src/data/channels.json', import.meta.url);
const tagsFile = new URL('../../src/data/tags.json', import.meta.url);
const channels = JSON.parse(await readFile(channelsFile, 'utf8'));
const tagGroups = JSON.parse(await readFile(tagsFile, 'utf8'));
if (channels.some(channel => 'kinds' in channel)) throw new Error('Нова класифікація вже є.');

/**
 * Decisions about single projects, as the owner made them (21.12.2026): the mixed «Авторське» project is marked by
 * its content; a costume rental is merch with the theme, not a cosplayer.
 */
const byName = {
  'Тереза': { categories: ['Арт', 'Косплей'] },
  'Kirik rent and sale': { categories: ['Мерч'] },
};

const moved = new Set(Object.keys(tagMoves));
const nextGroups = tagGroups
  .filter(group => !['origin', 'activity'].includes(group.id))
  .map(group => {
    if (group.id === 'theme') return { ...group, tags: [...group.tags, 'Аніме-фігурки', 'Косплей'] };
    return { ...group, tags: group.tags.filter(tag => !moved.has(tag)) };
  });
const dictionary = nextGroups.flatMap(group => group.tags);

// The style was one value then; it became a list later (2026-12-21-styles.mjs), «mixed» — both.
const oneStyle = list => list.length > 1 ? 'mixed' : list[0] ?? null;

const problems = [];
const migrated = channels.map(channel => {
  const old = { ...channel, ...byName[channel.name] };
  const { unmapped, ...next } = fromLegacy(old, dictionary);
  if (unmapped.length) problems.push(`${channel.name}: ${unmapped.join(', ')}`);
  const entries = Object.entries(channel).filter(([key]) => !['subcategory', 'format', 'tags'].includes(key));
  // The axes go after the categories, the tags where they were.
  return Object.fromEntries(entries.flatMap(([key, value]) => {
    if (key === 'categories') return [['categories', next.categories], ['kinds', next.kinds], ['origin', next.origin], ['sources', next.sources],
      ['ai', next.ai], ['style', oneStyle(next.styles)], ['selfDepicted', next.selfDepicted], ['activities', next.activities]];
    if (key === 'interactions') return [[key, value], ['tags', next.tags]];
    return [[key, value]];
  }));
});
if (problems.length) {
  console.error(`Не перенесено:\n${problems.join('\n')}`);
  process.exit(1);
}
await writeFile(tagsFile, `${JSON.stringify(nextGroups, null, 2)}\n`);
await writeFile(channelsFile, `${JSON.stringify(migrated, null, 2)}\n`);
console.log(`Класифікацію перенесено: ${migrated.length} проєктів.`);
