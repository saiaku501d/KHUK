import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  activityLabels,
  categoryMeanings, categoryOrder, classification, classificationProblems, implied, originsText, stylesText, withoutImplied,
} from '../src/lib/classification.ts';
import { channelFacets, namedSolo } from '../src/lib/channels.ts';
import { matches } from '../src/lib/catalog-filter.ts';
import { fromLegacy } from '../scripts/lib/legacy-classification.mjs';
import { settled } from '../scripts/lib/channel-editor.mjs';
import { listViews } from '../scripts/lib/editor-pages.mjs';
import { validateChannels } from '../scripts/validate-data.mjs';

const tagGroups = [{ id: 'theme', label: 'Тематика', tags: ['Косплей', 'Аніме-фігурки'] }, { id: 'fandom', label: 'Фандоми', tags: ['Аніме й манґа', 'Ігри'] }];
const dictionary = tagGroups.flatMap(group => group.tags);
const none = { kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [], tags: [] };
const base = {
  id: 'ch-00000001', slug: 'test', name: 'Тест', authorIds: [], links: [{ platform: 'telegram', url: 'https://t.me/test' }],
  categories: [], ...none, explicitness: null, level: null, depicted: [], interactions: [], comment: null, description: null,
  sourceDescriptions: [], cover: null, coverNsfw: false, verified: true, submittedAt: null, updatedAt: null,
};

test('класифікація: категорія означає значення інших осей, повний набір — збережене разом з ними', () => {
  assert.deepEqual(categoryOrder.slice(0, 3), ['Анімації', '3D моделі та анімації', 'Арт']);
  const art = classification({ ...base, categories: ['Арт'], kinds: ['photo'] });
  assert.deepEqual(art.kinds, ['drawn', 'photo'], 'у порядку осі');
  assert.deepEqual(art.origins, ['own']);
  const cosplay = classification({ ...base, categories: ['Косплей'], activities: ['blog'] });
  assert.deepEqual([cosplay.kinds, cosplay.styles, cosplay.traits, cosplay.activities, cosplay.tags],
    [['photo'], ['real'], ['self'], ['blog'], ['Косплей']]);
  const privat = classification({ ...base, categories: ['Приватне'] });
  assert.deepEqual([privat.kinds, privat.origins, privat.styles, privat.traits], [[], ['own'], ['real'], ['self']], 'фото чи відео — окремо');
  const translation = classification({ ...base, categories: ['Переклад'], sources: 'with' });
  assert.deepEqual([translation.origins, translation.sources, translation.activities], [['others'], 'with', ['translations']]);
  assert.equal(classification({ ...base, sources: 'with' }).sources, null, 'джерела — лише для чужого');
  assert.deepEqual(classification({ ...base, ai: true, selfDepicted: true }).traits, ['ai', 'self']);
  // A style is a list: a category adds its own, the project may have the other one too (no «mixed» value).
  const both = classification({ ...base, categories: ['Арт', 'Косплей'], styles: ['anime'] });
  assert.deepEqual(both.styles, ['real', 'anime'], 'у порядку осі');
  assert.equal(stylesText(both.styles), 'Реальне й стилізоване');
  assert.equal(stylesText(['anime']), 'Стилізоване');
  assert.equal(stylesText([]), '');
});

test('класифікація: те, що означають категорії, не зберігається; суперечності й повтори названо', () => {
  const ticked = { ...base, categories: ['Арт'], ...none, kinds: ['drawn', 'gif'], origin: 'own', styles: ['anime'] };
  assert.deepEqual(withoutImplied(ticked).kinds, ['gif']);
  assert.equal(withoutImplied(ticked).origin, null);
  assert.deepEqual(withoutImplied({ ...base, categories: ['Косплей'], styles: ['real', 'anime'] }).styles, ['anime']);
  assert.equal(withoutImplied({ ...ticked, origin: 'both' }).origin, 'others', 'друге походження — поруч із категорією');
  assert.equal(withoutImplied({ ...base, origin: 'both' }).origin, 'both', 'без категорії — обидва');
  assert.deepEqual(withoutImplied({ ...base, categories: ['Косплей'], selfDepicted: true, tags: ['Косплей', 'Аніме й манґа'] }).tags, ['Аніме й манґа']);

  assert.deepEqual(classificationProblems({ ...base, categories: ['Арт'] }), []);
  const lines = [
    ...classificationProblems({ ...base, categories: ['Арт'], kinds: ['drawn'], origin: 'both' }),
    ...classificationProblems({ ...base, categories: ['Косплей'], styles: ['real'], selfDepicted: true }),
    ...classificationProblems({ ...base, categories: ['Арт'], sources: 'without' }),
  ].join('\n');
  for (const text of [
    'kinds: «drawn» зайве — випливає з категорії «Арт»',
    'origin: «own» зайве — випливає з категорії «Арт»',
    'styles: «real» зайве — випливає з категорії «Косплей»',
    'selfDepicted: «true» зайве',
    'sources: лише для чужого',
  ]) assert.ok(lines.includes(text), text);
  assert.equal(implied(['Мерч', 'Новини']).activities.size, 2);
  assert.ok(!classificationProblems({ ...base, categories: ['Косплей'], styles: ['anime'] }).length, 'стилізоване поруч із «Косплеєм» — не суперечність');
});

test('класифікація: фільтри працюють за повним набором — «Власне» знаходить художників', () => {
  const art = { facets: channelFacets({ ...base, categories: ['Арт'] }), search: '', name: '', updated: '', subscribers: 0 };
  const repost = { facets: channelFacets({ ...base, categories: ['Добірки'], kinds: ['drawn'], sources: 'without' }),
    search: '', name: '', updated: '', subscribers: 0 };
  const only = (include, exclude = {}) => [art, repost].filter(item => matches(item, { include, exclude })).length;
  assert.equal(only({ origin: ['own'] }), 1);
  assert.equal(only({ kind: ['drawn'] }), 2, 'мальоване — і в художника, і в чужому арті');
  assert.equal(only({ kind: ['drawn'] }, { category: ['Арт'] }), 1);
  assert.equal(only({ sources: ['without'] }), 1);
  assert.deepEqual(art.facets.kind, ['drawn']);

  // Styles: a mixed project is found by either; «real and not stylized» leaves it out.
  const item = styles => ({ facets: channelFacets({ ...base, categories: ['Добірки'], styles }), search: '', name: '', updated: '', subscribers: 0 });
  const mixed = item(['real', 'anime']);
  const real = item(['real']);
  const styled = (include, exclude = {}) => [mixed, real].filter(entry => matches(entry, { include, exclude })).length;
  assert.equal(styled({ style: ['real'] }), 2, 'суміш — і серед реального');
  assert.equal(styled({ style: ['real'] }, { style: ['anime'] }), 1, 'лише реальне');
  assert.equal(styled({ style: ['anime'] }), 1);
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
  assert.deepEqual([art.categories, art.kinds, art.styles], [['Арт'], ['gif'], ['anime']], '«Арт» уже означає мальоване');
  const style = subcategory => fromLegacy({ categories: ['Арт'], subcategory }, dictionary).styles;
  assert.deepEqual([style('Стилізоване'), style('Реальне'), style('Справжнє життя')], [['anime'], ['real'], ['real']], 'нові й старі назви');
  assert.deepEqual(style('Суміш'), ['real', 'anime'], '«Суміш» — обидва стилі');
  assert.deepEqual(fromLegacy({ categories: ['Відео'], format: ['Фотографії'] }, dictionary).kinds, ['photo'], 'нова назва виду');
  assert.deepEqual(fromLegacy({ categories: ['Косплей'], subcategory: 'Суміш' }, dictionary).styles, ['anime'], 'реальне вже з «Косплею»');
  assert.deepEqual(fromLegacy({ categories: ['Публікація (чужого) контенту'] }, dictionary).categories, ['Добірки'], 'форма ще має стару назву');
  const author = fromLegacy({ categories: ['Авторське'], format: ['Відео'], tags: ['Офіційний канал проєкту', 'Огляди аніме'] }, dictionary);
  assert.deepEqual([author.categories, author.kinds, author.origin, author.activities, author.tags], [[], ['video'], 'own', ['reviews', 'official'], ['Аніме й манґа']]);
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
  assert.ok(classification(channels.find(channel => channel.name === 'Boberma Games')).activities.includes('reviews'));
});

test('«Комікси й манґа» — вид для перекладачів, художників і добірок; панель показує перекладачів без виду', () => {
  const comics = { ...base, categories: ['Арт'], kinds: ['comics'] };
  assert.deepEqual(classification(comics).kinds, ['drawn', 'comics'], 'разом із «Мальоване» від категорії');
  const missing = changes => listViews.transnokind.test({ ...base, categories: ['Переклад'], kinds: [], tags: [], ...changes });
  assert.equal(missing({}), true);
  assert.equal(missing({ kinds: ['comics'] }), false);
  assert.equal(missing({ tags: ['Ігри'] }), false, 'ігри каже тег');
  assert.equal(missing({ categories: ['Добірки'] }), false, 'не перекладач');
});

test('походження: художник, який ще й перекладає, має обидва — і знаходиться за кожним', () => {
  const both = { ...base, categories: ['Арт', 'Переклад'], sources: 'with' };
  assert.deepEqual(classificationProblems(both), []);
  assert.deepEqual(validateChannels([both], tagGroups, []), []);
  const full = classification(both);
  assert.deepEqual([full.origins, full.sources, full.activities], [['own', 'others'], 'with', ['translations']]);
  assert.equal(originsText(full.origins), 'Власне й чуже');
  assert.deepEqual(channelFacets(both).origin, ['own', 'others']);
  assert.deepEqual(classification({ ...base, categories: ['Арт'], origin: 'others' }).origins, ['own', 'others'], 'чуже — без другої категорії');
  assert.deepEqual(classification({ ...base, origin: 'both' }).origins, ['own', 'others']);
});

test('«Ініціативи» нічого не означають самі: вид, походження й діяльність стоять окремо', () => {
  const wiki = { ...base, categories: ['Ініціативи'], kinds: ['text'], origin: 'both' };
  assert.deepEqual([classification(wiki).kinds, classification(wiki).origins, classification(wiki).activities], [['text'], ['own', 'others'], []]);
  assert.deepEqual(validateChannels([wiki], tagGroups, []), []);
});

test('«Просвіта» означає власне й просвітництво; поруч з іншим головним — лише діяльність', () => {
  const of = more => classification({ ...base, ...more });
  const main = of({ categories: ['Просвіта'], kinds: ['video'] });
  assert.deepEqual([main.origins, main.activities, main.kinds], [['own'], ['education'], ['video']]);
  assert.match(validateChannels([{ ...base, categories: ['Просвіта'], activities: ['education'] }], tagGroups, []).join(), /зайве/);
  assert.deepEqual(validateChannels([{ ...base, categories: ['Ініціативи'], activities: ['education', 'events'] }], tagGroups, []), []);
});

test('Добірка «Без «У центрі уваги»»: за рівня «Без відвертого» поле порожнє навмисно', () => {
  const missing = changes => listViews.nodepicted.test({ ...base, ...changes });
  assert.deepEqual([missing({ level: 'none' }), missing({ level: 'light' }), missing({ level: null }), missing({ level: 'light', depicted: ['women'] })], [false, true, true, false]);
});

test('«Огляди» — власне слово, «Новини» — чуже: ігри й аніме каже тег, а не категорія', () => {
  const of = changes => classification({ ...base, ...changes });
  const review = of({ categories: ['Огляди'], kinds: ['video'], tags: ['Аніме й манґа'] });
  assert.deepEqual([review.origins, review.activities, review.kinds, review.tags], [['own'], ['reviews'], ['video'], ['Аніме й манґа']]);
  const news = of({ categories: ['Новини'], sources: 'with' });
  assert.deepEqual([news.origins, news.activities, news.sources], [['others'], ['news'], 'with'], 'для новин мають сенс джерела');
  assert.deepEqual(validateChannels([{ ...base, categories: ['Огляди', 'Новини'] }], tagGroups, []), [], 'і огляди, і новини');
  assert.deepEqual(of({ categories: ['Новини'], origin: 'own', activities: ['streams'] }).origins, ['own', 'others'], 'новини й власні стріми');
});

test('категорії «Спільнота» немає: у давніх записах вона означає діяльність «Чат»', () => {
  assert.ok(!categoryOrder.includes('Спільнота'));
  assert.equal(activityLabels.community, 'Чат');
  const { categories, activities } = fromLegacy({ categories: ['Спільнота', 'Переклад'] }, []);
  assert.deepEqual([categories, activities], [['Переклад'], ['community']]);
});

test('соло: чиє — за тим, хто в центрі уваги; решта чекає на модератора', () => {
  assert.deepEqual(namedSolo(['solo', 'mf'], ['women']), ['fsolo', 'mf']);
  assert.deepEqual(namedSolo(['solo', 'ff'], ['women', 'futa']), ['fsolo', 'ff']);
  assert.deepEqual(namedSolo(['solo', 'mm'], ['men', 'femboys']), ['msolo', 'mm']);
  assert.deepEqual(namedSolo(['solo', 'mf'], ['women', 'men']), ['mf', 'solo'], 'невідомо, чиє');
  assert.deepEqual(namedSolo(['solo'], []), ['solo']);
  assert.deepEqual(namedSolo(['solo', 'msolo'], ['women', 'men']), ['msolo'], 'уже назване');
  assert.deepEqual(namedSolo(['mf'], ['women']), ['mf']);
  // The panel and accepted suggestions keep records through settled(): taking the men away names the rest.
  const { interactions } = settled({ ...base, depicted: ['women'], interactions: ['mf', 'solo'] });
  assert.deepEqual(interactions, ['fsolo', 'mf']);
  assert.deepEqual([listViews.oldsolo.test({ ...base, interactions: ['solo'] }), listViews.oldsolo.test({ ...base, interactions: ['fsolo'] })], [true, false]);
});
