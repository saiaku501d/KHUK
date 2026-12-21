import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  categoryMeanings, categoryOrder, classification, classificationProblems, implied, withoutImplied,
} from '../src/lib/classification.ts';
import { channelFacets } from '../src/lib/channels.ts';
import { matches } from '../src/lib/catalog-filter.ts';
import { fromLegacy } from '../scripts/lib/legacy-classification.mjs';
import { validateChannels } from '../scripts/validate-data.mjs';

const tagGroups = [{ id: 'theme', label: 'Тематика', tags: ['Косплей', 'Аніме-фігурки'] }, { id: 'fandom', label: 'Фандоми', tags: ['Аніме', 'Ігри'] }];
const dictionary = tagGroups.flatMap(group => group.tags);
const none = { kinds: [], origin: null, sources: null, ai: false, style: null, selfDepicted: false, activities: [], tags: [] };
const base = {
  id: 'ch-00000001', slug: 'test', name: 'Тест', authorIds: [], links: [{ platform: 'telegram', url: 'https://t.me/test' }],
  categories: [], ...none, explicitness: null, level: null, depicted: [], interactions: [], comment: null, description: null,
  sourceDescriptions: [], cover: null, coverNsfw: false, verified: true, submittedAt: null, updatedAt: null,
};

test('класифікація: категорія означає значення інших осей, повний набір — збережене разом з ними', () => {
  assert.deepEqual(categoryOrder.slice(0, 3), ['Анімації', '3D моделі та анімації', 'Арт']);
  const art = classification({ ...base, categories: ['Арт'], kinds: ['photo'] });
  assert.deepEqual(art.kinds, ['drawn', 'photo'], 'у порядку осі');
  assert.equal(art.origin, 'own');
  const cosplay = classification({ ...base, categories: ['Косплей'], activities: ['blog'] });
  assert.deepEqual([cosplay.kinds, cosplay.style, cosplay.traits, cosplay.activities, cosplay.tags],
    [['photo'], 'real', ['self'], ['blog'], ['Косплей']]);
  const privat = classification({ ...base, categories: ['Приватне'] });
  assert.deepEqual([privat.kinds, privat.origin, privat.style, privat.traits], [[], 'own', 'real', ['self']], 'фото чи відео — окремо');
  const translation = classification({ ...base, categories: ['Переклад'], sources: 'with' });
  assert.deepEqual([translation.origin, translation.sources, translation.activities], ['others', 'with', ['translations']]);
  assert.equal(classification({ ...base, sources: 'with' }).sources, null, 'джерела — лише для чужого');
  assert.deepEqual(classification({ ...base, ai: true, selfDepicted: true }).traits, ['ai', 'self']);
});

test('класифікація: те, що означають категорії, не зберігається; суперечності й повтори названо', () => {
  const ticked = { ...base, categories: ['Арт'], ...none, kinds: ['drawn', 'gif'], origin: 'own', style: 'anime' };
  assert.deepEqual(withoutImplied(ticked).kinds, ['gif']);
  assert.equal(withoutImplied(ticked).origin, null);
  assert.equal(withoutImplied({ ...ticked, origin: 'others' }).origin, 'others', 'суперечність лишається — її називає перевірка');
  assert.deepEqual(withoutImplied({ ...base, categories: ['Косплей'], selfDepicted: true, tags: ['Косплей', 'Аніме'] }).tags, ['Аніме']);

  assert.deepEqual(classificationProblems({ ...base, categories: ['Арт'] }), []);
  const lines = [
    ...classificationProblems({ ...base, categories: ['Арт'], kinds: ['drawn'], origin: 'others' }),
    ...classificationProblems({ ...base, categories: ['Арт', 'Публікація (чужого) контенту'] }),
    ...classificationProblems({ ...base, categories: ['Косплей'], style: 'anime', selfDepicted: true }),
    ...classificationProblems({ ...base, categories: ['Арт'], sources: 'without' }),
  ].join('\n');
  for (const text of [
    'kinds: «drawn» зайве — випливає з категорії «Арт»',
    'origin: «others» суперечить «Арт»',
    'categories: «Арт» і «Публікація (чужого) контенту» означають різне походження',
    'style: «anime» суперечить «Косплей»',
    'selfDepicted: «true» зайве',
    'sources: лише для чужого',
  ]) assert.ok(lines.includes(text), text);
  assert.equal(implied(['Мерч', 'Спільнота']).activities.size, 2);
});

test('класифікація: фільтри працюють за повним набором — «Власне» знаходить художників', () => {
  const art = { facets: channelFacets({ ...base, categories: ['Арт'] }), search: '', name: '', updated: '', subscribers: 0 };
  const repost = { facets: channelFacets({ ...base, categories: ['Публікація (чужого) контенту'], kinds: ['drawn'], sources: 'without' }),
    search: '', name: '', updated: '', subscribers: 0 };
  const only = (include, exclude = {}) => [art, repost].filter(item => matches(item, { include, exclude })).length;
  assert.equal(only({ origin: ['own'] }), 1);
  assert.equal(only({ kind: ['drawn'] }), 2, 'мальоване — і в художника, і в чужому арті');
  assert.equal(only({ kind: ['drawn'] }, { category: ['Арт'] }), 1);
  assert.equal(only({ sources: ['without'] }), 1);
  assert.deepEqual(art.facets.kind, ['drawn']);
});

test('класифікація: перевірка даних — нові поля, закритий список категорій, старі поля заборонено', () => {
  assert.deepEqual(validateChannels([{ ...base, categories: ['Арт'] }], tagGroups, []), []);
  const broken = validateChannels([{ ...base, kinds: ['gif', 'photo'], origin: 'mine', ai: 'так', activities: ['party'], format: [] }], tagGroups, []).join('\n');
  for (const text of ['kinds:', 'origin «mine»', 'ai: true або false', 'activities:', 'format: замінено']) assert.ok(broken.includes(text), text);
  assert.match(validateChannels([{ ...base, categories: ['Арт'], kinds: ['drawn'] }], tagGroups, []).join('\n'), /зайве — випливає з категорії «Арт»/);
});

test('класифікація: стара відповідність — формати, підкатегорії, категорії й теги, що зникли', () => {
  const { unmapped, ...art } = fromLegacy({ categories: ['Арт'], subcategory: 'Аніме та подібне', format: ['Арт', 'Ґіф'] }, dictionary);
  assert.deepEqual(unmapped, []);
  assert.deepEqual([art.categories, art.kinds, art.style], [['Арт'], ['gif'], 'anime'], '«Арт» уже означає мальоване');
  assert.equal(fromLegacy({ categories: ['Арт'], subcategory: 'Стилізоване' }, dictionary).style, 'anime', 'нова назва стилю');
  assert.equal(fromLegacy({ categories: ['Арт'], subcategory: 'Реальне' }, dictionary).style, 'real', 'нова назва стилю');
  const author = fromLegacy({ categories: ['Авторське'], format: ['Відео'], tags: ['Офіційний канал проєкту', 'Огляди аніме'] }, dictionary);
  assert.deepEqual([author.categories, author.kinds, author.origin, author.activities, author.tags], [[], ['video'], 'own', ['reviews', 'official'], ['Аніме']]);
  const games = fromLegacy({ categories: ['Ігрова тематика'], tags: ['Новини', 'Із джерелами'] }, dictionary);
  assert.deepEqual([games.tags, games.activities, games.sources], [['Ігри'], ['news'], 'with']);
  assert.deepEqual(fromLegacy({ format: ['Косплей'] }, dictionary).tags, ['Косплей'], 'косплей — тема, вид — фото');
  assert.deepEqual(fromLegacy({ categories: ['Нова'], subcategory: 'Інше', format: ['Аудіо'] }, dictionary).unmapped,
    ['категорія «Нова»', 'формат «Аудіо»', 'підкатегорія «Інше»']);
});

test('класифікація: дані каталогу — у новій моделі, кожна категорія має визначення', async () => {
  const channels = JSON.parse(await readFile(new URL('../src/data/channels.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(categoryMeanings), categoryOrder);
  for (const channel of channels) {
    assert.equal('format' in channel || 'subcategory' in channel, false, channel.name);
    for (const category of channel.categories) assert.ok(categoryMeanings[category], `${channel.name}: ${category}`);
  }
  const terezа = channels.find(channel => channel.name === 'Тереза');
  assert.deepEqual(terezа.categories, ['Арт', 'Косплей']);
  assert.deepEqual(classification(channels.find(channel => channel.name === 'Boberma Games')).activities, ['reviews']);
});
